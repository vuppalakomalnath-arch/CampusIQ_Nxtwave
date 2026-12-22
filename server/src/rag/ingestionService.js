const crypto = require('crypto');
const mongoose = require('mongoose');
const parserService = require('./parserService');
const ocrService = require('./ocrService');
const chunkingService = require('./chunkingService');
const embeddingService = require('./embeddingService');
const summaryGenerator = require('../ai/summaryGenerator');
const faqGenerator = require('../ai/faqGenerator');
const aiConfig = require('../config/ai');
const Document = require('../models/Document');
const DocumentVersion = require('../models/DocumentVersion');
const DocumentChunk = require('../models/DocumentChunk');
const KnowledgeBase = require('../models/KnowledgeBase');
const ProcessingJob = require('../models/ProcessingJob');
const { emitDocUpdate } = require('../config/socket');

const DEFAULT_LEASE_MS = 30 * 1000;

class IngestionService {
  constructor() {
    this.activeLocalRuns = new Set();
  }

  async acquireLease({ documentId, versionNumber, lockOwner, leaseDurationMs = DEFAULT_LEASE_MS }) {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

    // Ensure a DocumentVersion row exists before attempting atomic lease acquisition
    let version = await DocumentVersion.findOne({ document: documentId, versionNumber });
    if (!version) {
      return { acquired: true, hasVersionRecord: false, leaseExpiresAt };
    }

    const acquiredVersion = await DocumentVersion.findOneAndUpdate(
      {
        document: documentId,
        versionNumber,
        $or: [
          { processingLockOwner: null },
          { processingLockOwner: '' },
          { processingLockOwner: { $exists: false } },
          { processingLockOwner: lockOwner },
          { processingLeaseExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: {
          processingLockOwner: lockOwner,
          processingLeaseExpiresAt: leaseExpiresAt,
        },
      },
      { new: true }
    );

    if (!acquiredVersion) {
      return { acquired: false, hasVersionRecord: true, leaseExpiresAt: version.processingLeaseExpiresAt };
    }

    return { acquired: true, hasVersionRecord: true, versionRecord: acquiredVersion, leaseExpiresAt };
  }

  async renewLease({ documentId, versionNumber, lockOwner, leaseDurationMs = DEFAULT_LEASE_MS, job = null }) {
    const leaseExpiresAt = new Date(Date.now() + leaseDurationMs);
    await DocumentVersion.updateOne(
      { document: documentId, versionNumber, processingLockOwner: lockOwner },
      { $set: { processingLeaseExpiresAt: leaseExpiresAt } }
    ).catch(() => {});
    if (job && job._id) {
      await ProcessingJob.updateOne(
        { _id: job._id, lockOwner },
        { $set: { leaseExpiresAt } }
      ).catch(() => {});
    }
    return leaseExpiresAt;
  }

  async releaseLease({ documentId, versionNumber, lockOwner }) {
    await DocumentVersion.updateOne(
      { document: documentId, versionNumber, processingLockOwner: lockOwner },
      { $set: { processingLockOwner: null, processingLeaseExpiresAt: null } }
    ).catch(() => {});
  }

  async reconcileInterruptedGenerations(document) {
    // Clean up orphaned STAGED chunks left by crashed prior runs
    await DocumentChunk.deleteMany({
      document: document._id,
      status: 'STAGED',
    }).catch(() => {});

    // If an activeIngestionRunId is recorded on Document, ensure any leftover stale ACTIVE chunks are archived
    if (document.activeIngestionRunId) {
      await DocumentChunk.updateMany(
        {
          document: document._id,
          status: 'ACTIVE',
          ingestionRunId: { $nin: ['', null, document.activeIngestionRunId] },
        },
        { $set: { status: 'ARCHIVED' } }
      ).catch(() => {});
    }
  }

  async activateStagedChunks({
    document,
    versionNumber,
    ingestionRunId,
    targetStorageLocation,
    targetOriginalFilename,
    targetMimeType,
    targetFileSize,
    rawChunks,
    parsed,
    summary,
    faqs,
    contentHash,
    beforeArchiveHook = null,
  }) {
    const canTryTransaction =
      mongoose.connection?.readyState === 1 && typeof mongoose.startSession === 'function';

    if (canTryTransaction) {
      let session;
      try {
        session = await mongoose.startSession();
        let usedTransaction = false;

        await session.withTransaction(async () => {
          usedTransaction = true;
          await DocumentChunk.updateMany(
            { document: document._id, versionNumber, ingestionRunId, status: 'STAGED' },
            { $set: { status: 'ACTIVE' } },
            { session }
          );

          if (beforeArchiveHook) {
            await beforeArchiveHook({ mode: 'mongodb_transaction', session });
          }

          await DocumentChunk.updateMany(
            {
              document: document._id,
              $or: [{ versionNumber: { $ne: versionNumber } }, { ingestionRunId: { $ne: ingestionRunId } }],
              status: { $in: ['ACTIVE', 'STAGED'] },
            },
            { $set: { status: 'ARCHIVED' } },
            { session }
          );

          await Document.updateOne(
            { _id: document._id },
            {
              $set: {
                status: 'READY',
                publishedBy: null,
                publishedAt: null,
                currentVersion: versionNumber,
                activeIngestionRunId: ingestionRunId,
                storageLocation: targetStorageLocation,
                originalFilename: targetOriginalFilename,
                mimeType: targetMimeType,
                fileSizeBytes: targetFileSize,
                chunkCount: rawChunks.length,
                summary,
                faqList: faqs,
                processingError: null,
                ocrStatus: document.ocrStatus,
                extractedTextMetadata: {
                  charCount: parsed.charCount,
                  wordCount: parsed.wordCount,
                  pageCount: parsed.pageCount,
                  language: 'en',
                },
              },
            },
            { session }
          );

          await DocumentVersion.findOneAndUpdate(
            { document: document._id, versionNumber },
            {
              storageLocation: targetStorageLocation,
              originalFilename: targetOriginalFilename,
              mimeType: targetMimeType,
              fileSizeBytes: targetFileSize,
              contentHash,
              extractedTextMetadata: {
                charCount: parsed.charCount,
                wordCount: parsed.wordCount,
                pageCount: parsed.pageCount,
                language: 'en',
              },
              processingStatus: 'READY',
              chunkCount: rawChunks.length,
              processingError: null,
              processingLockOwner: null,
              processingLeaseExpiresAt: null,
            },
            { upsert: true, new: true, session }
          );
        });

        if (usedTransaction) {
          return { activationMode: 'mongodb_transaction' };
        }
      } catch (txErr) {
        const isUnsupportedTx =
          txErr?.code === 20 ||
          txErr?.codeName === 'IllegalOperation' ||
          /replica set|Transaction numbers/i.test(txErr?.message || '');

        if (!isUnsupportedTx) {
          throw txErr;
        }
      } finally {
        if (session) {
          await session.endSession().catch(() => {});
        }
      }
    }

    // Standalone MongoDB fallback (transactions unavailable): generation-pointer + ordered archival
    await DocumentChunk.updateMany(
      { document: document._id, versionNumber, ingestionRunId, status: 'STAGED' },
      { $set: { status: 'ACTIVE' } }
    );

    if (beforeArchiveHook) {
      await beforeArchiveHook({ mode: 'generation_pointer_fallback' });
    }

    // Promote activeIngestionRunId on Document so retrieval immediately ignores prior generations
    document.status = 'READY';
    document.publishedBy = null;
    document.publishedAt = null;
    document.currentVersion = versionNumber;
    document.activeIngestionRunId = ingestionRunId;
    document.storageLocation = targetStorageLocation;
    document.originalFilename = targetOriginalFilename;
    document.mimeType = targetMimeType;
    document.fileSizeBytes = targetFileSize;
    document.chunkCount = rawChunks.length;
    document.summary = summary;
    document.faqList = faqs;
    document.processingError = null;
    document.extractedTextMetadata = {
      charCount: parsed.charCount,
      wordCount: parsed.wordCount,
      pageCount: parsed.pageCount,
      language: 'en',
    };
    await document.save();

    await DocumentChunk.updateMany(
      {
        document: document._id,
        $or: [{ versionNumber: { $ne: versionNumber } }, { ingestionRunId: { $ne: ingestionRunId } }],
        status: { $in: ['ACTIVE', 'STAGED'] },
      },
      { $set: { status: 'ARCHIVED' } }
    );

    await DocumentVersion.findOneAndUpdate(
      { document: document._id, versionNumber },
      {
        storageLocation: targetStorageLocation,
        originalFilename: targetOriginalFilename,
        mimeType: targetMimeType,
        fileSizeBytes: targetFileSize,
        contentHash,
        extractedTextMetadata: document.extractedTextMetadata,
        processingStatus: 'READY',
        chunkCount: rawChunks.length,
        processingError: null,
        processingLockOwner: null,
        processingLeaseExpiresAt: null,
      },
      { upsert: true, new: true }
    );

    return { activationMode: 'generation_pointer_fallback' };
  }

  async processDocument(documentId, versionNumber = 1, options = {}) {
    const runKey = `${documentId}:v${versionNumber}`;
    if (this.activeLocalRuns.has(runKey)) {
      const err = new Error(`Concurrent processing already active in-process for ${runKey}`);
      err.code = 'PROCESSING_LOCKED';
      err.statusCode = 409;
      if (options.throwOnLock) throw err;
      return { success: false, skipped: true, reason: 'already_in_progress', documentId, versionNumber };
    }

    this.activeLocalRuns.add(runKey);
    const ingestionRunId = crypto.randomUUID();
    const lockOwner = options.lockOwner || `worker:${process.pid}:${ingestionRunId}`;
    const leaseDurationMs = options.leaseDurationMs || DEFAULT_LEASE_MS;
    let leaseHeartbeat = null;
    let leaseAcquired = false;

    try {
      const document = await Document.findById(documentId).populate('knowledgeBase');
      if (!document) {
        throw new Error(`Document ${documentId} not found`);
      }

      const leaseResult = await this.acquireLease({
        documentId: document._id,
        versionNumber,
        lockOwner,
        leaseDurationMs,
      });

      if (!leaseResult.acquired) {
        const lockErr = new Error(
          `Document ${documentId} v${versionNumber} is currently locked by another active worker`
        );
        lockErr.code = 'PROCESSING_LOCKED';
        lockErr.statusCode = 409;
        throw lockErr;
      }
      leaseAcquired = leaseResult.hasVersionRecord;

      const versionRecord = leaseResult.versionRecord || null;
      await this.reconcileInterruptedGenerations(document);

      const activeExistingCount = await DocumentChunk.countDocuments({
        document: document._id,
        status: 'ACTIVE',
      });

      const job = await ProcessingJob.create({
        document: documentId,
        versionNumber,
        stage: 'QUEUED',
        progressPercent: 5,
        lockOwner,
        leaseExpiresAt: leaseResult.leaseExpiresAt,
        bullmqJobId: options.bullmqJobId || null,
      });

      leaseHeartbeat = setInterval(() => {
        this.renewLease({ documentId: document._id, versionNumber, lockOwner, leaseDurationMs, job });
      }, Math.max(Math.floor(leaseDurationMs / 3), 1000));
      if (typeof leaseHeartbeat.unref === 'function') leaseHeartbeat.unref();

      const updateJob = async (stage, percent, logMsg = '') => {
        const renewedExpiry = new Date(Date.now() + leaseDurationMs);
        job.stage = stage;
        job.progressPercent = percent;
        job.leaseExpiresAt = renewedExpiry;
        if (logMsg) {
          job.logs.push({ message: logMsg, stage, timestamp: new Date() });
        }
        await job.save();
        await this.renewLease({ documentId: document._id, versionNumber, lockOwner, leaseDurationMs });
        emitDocUpdate(documentId, { stage, progressPercent: percent, message: logMsg });
      };

      const targetStorageLocation = versionRecord?.storageLocation || document.storageLocation;
      const targetOriginalFilename = versionRecord?.originalFilename || document.originalFilename;
      const targetMimeType = versionRecord?.mimeType || document.mimeType;
      const targetFileSize = versionRecord?.fileSizeBytes || document.fileSizeBytes;
      const previousStatus = document.status;

      try {
        if (activeExistingCount === 0) {
          document.status = 'PROCESSING';
          await document.save();
        }

        if (versionRecord) {
          await DocumentVersion.updateOne(
            { document: document._id, versionNumber },
            { $set: { processingStatus: 'PROCESSING', processingError: null } }
          );
        }

        await updateJob('PARSING', 15, 'Extracting text and page metadata from document...');

        let parsed = await parserService.parseFile(
          targetStorageLocation,
          targetMimeType,
          targetOriginalFilename
        );

        let ocrUsed = false;
        if (!parsed.isSufficient) {
          await updateJob('OCR', 30, 'Text extraction insufficient. Running OCR fallback...');
          const ocrResult = await ocrService.performOCR(targetStorageLocation);
          if (ocrResult.success && ocrResult.charCount > 10) {
            parsed.text = ocrResult.text;
            parsed.pages = [{ pageNumber: 1, text: ocrResult.text }];
            parsed.charCount = ocrResult.charCount;
            parsed.wordCount = ocrResult.wordCount;
            ocrUsed = true;
            document.ocrStatus = 'SUCCESS';
          } else {
            document.ocrStatus = 'FAILED';
            throw new Error('Document is unreadable. OCR could not extract sufficient text.');
          }
        } else {
          document.ocrStatus = 'NOT_REQUIRED';
        }

        const contentHash = crypto.createHash('sha256').update(parsed.text).digest('hex');

        await updateJob('CHUNKING', 50, 'Splitting text into page-aware chunks...');
        const rawChunks = await chunkingService.splitDocument(parsed.text, {
          title: document.title,
          originalFilename: targetOriginalFilename,
          mimeType: targetMimeType,
          collectionSlug: document.knowledgeBase?.slug || '',
          pages: parsed.pages,
        });

        if (!rawChunks || rawChunks.length === 0) {
          throw new Error('No chunks could be produced from extracted content.');
        }

        await updateJob('EMBEDDING', 70, `Generating validated vector embeddings for ${rawChunks.length} chunks...`);
        const requireSemantic = aiConfig.embeddings.provider !== 'mock';

        const chunkDocs = [];
        for (let i = 0; i < rawChunks.length; i++) {
          const item = rawChunks[i];
          const embResult = await embeddingService.embedText(item.text, {
            provider: aiConfig.embeddings.provider,
            model: aiConfig.embeddings.model,
            requireSemantic,
          });
          const check = embeddingService.validateVector(embResult.vector, aiConfig.embeddings.dimension);
          if (!check.valid) {
            throw new Error(`Chunk ${i} embedding validation failed: ${check.reason}`);
          }

          chunkDocs.push({
            document: document._id,
            versionNumber,
            knowledgeBase: document.knowledgeBase?._id || document.knowledgeBase,
            department: document.department || document.knowledgeBase?.department || 'General',
            text: item.text,
            embedding: embResult.vector,
            embeddingDimension: embResult.dimension,
            embeddingModel: embResult.model,
            embeddingProvider: embResult.provider,
            isSemanticEmbedding: embResult.isSemantic,
            pageNumber: item.pageNumber,
            pageRange: item.pageRange || String(item.pageNumber),
            chunkIndex: item.chunkIndex,
            heading: item.heading,
            metadata: item.metadata,
            ingestionRunId,
            status: 'STAGED',
          });
        }

        await updateJob('INDEXING', 80, `Staging ${chunkDocs.length} validated chunks...`);
        const inserted = await DocumentChunk.insertMany(chunkDocs);
        if (!inserted || inserted.length !== chunkDocs.length) {
          throw new Error('Staged chunk count mismatch during indexing');
        }

        await updateJob('SUMMARIZING', 90, 'Generating AI executive summary and sample FAQs...');
        const [summary, faqs] = await Promise.all([
          summaryGenerator.generateSummary(parsed.text, document.title),
          faqGenerator.generateFAQs(parsed.text, document.title),
        ]);

        const activation = await this.activateStagedChunks({
          document,
          versionNumber,
          ingestionRunId,
          targetStorageLocation,
          targetOriginalFilename,
          targetMimeType,
          targetFileSize,
          rawChunks,
          parsed,
          summary,
          faqs,
          contentHash,
          beforeArchiveHook: options.beforeArchiveHook || null,
        });

        const activeDocCount = await Document.countDocuments({
          knowledgeBase: document.knowledgeBase?._id || document.knowledgeBase,
          status: 'PUBLISHED',
        });
        await KnowledgeBase.findByIdAndUpdate(document.knowledgeBase?._id || document.knowledgeBase, {
          documentCount: activeDocCount,
        });

        await updateJob(
          'COMPLETED',
          100,
          `Document processed successfully (${activation.activationMode}) with ${rawChunks.length} chunks indexed.`
        );

        return {
          success: true,
          documentId,
          versionNumber,
          chunkCount: rawChunks.length,
          ocrUsed,
          activationMode: activation.activationMode,
          ingestionRunId,
        };
      } catch (err) {
        console.error(`[Ingestion] Processing failed for ${documentId} v${versionNumber}:`, err.message);

        await DocumentChunk.deleteMany({
          document: document._id,
          ingestionRunId,
          status: 'STAGED',
        }).catch(() => {});

        const remainingActiveCount = await DocumentChunk.countDocuments({
          document: document._id,
          status: 'ACTIVE',
        });

        if (remainingActiveCount > 0) {
          document.status = previousStatus === 'READY' || remainingActiveCount > 0 ? 'READY' : previousStatus;
          document.processingError = `v${versionNumber} processing failed (previous version preserved): ${err.message}`;
        } else {
          document.status = 'FAILED';
          document.processingError = err.message;
        }
        await document.save();

        await DocumentVersion.findOneAndUpdate(
          { document: document._id, versionNumber },
          { processingStatus: 'FAILED', processingError: err.message }
        );

        await updateJob('FAILED', 100, `Processing failed: ${err.message}`);
        throw err;
      }
    } finally {
      if (leaseHeartbeat) {
        clearInterval(leaseHeartbeat);
      }
      if (leaseAcquired) {
        await this.releaseLease({ documentId, versionNumber, lockOwner });
      }
      this.activeLocalRuns.delete(runKey);
    }
  }
}

module.exports = new IngestionService();
module.exports.IngestionService = IngestionService;
module.exports.DEFAULT_LEASE_MS = DEFAULT_LEASE_MS;
