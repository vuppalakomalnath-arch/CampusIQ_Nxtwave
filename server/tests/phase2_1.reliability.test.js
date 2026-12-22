const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_phase2_1_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';
process.env.GEMINI_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';
process.env.EMBEDDING_PROVIDER = 'mock';

const aiConfig = require('../src/config/ai');
const vectorStoreService = require('../src/rag/vectorStoreService');
const keywordSearchService = require('../src/rag/keywordSearchService');
const { IngestionService } = require('../src/rag/ingestionService');
const parserService = require('../src/rag/parserService');
const embeddingService = require('../src/rag/embeddingService');
const citationValidator = require('../src/rag/citationValidator');
const { AnswerGenerator } = require('../src/ai/answerGenerator');
const providerFactory = require('../src/ai/providerFactory');
const { classifyChunkEmbedding } = require('../src/scripts/reindexEmbeddings');

const Document = require('../src/models/Document');
const DocumentVersion = require('../src/models/DocumentVersion');
const DocumentChunk = require('../src/models/DocumentChunk');
const KnowledgeBase = require('../src/models/KnowledgeBase');
const ProcessingJob = require('../src/models/ProcessingJob');

function isLocalMongoAvailable() {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: '127.0.0.1', port: 27017, timeout: 1000 });
    sock.on('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.on('error', () => resolve(false));
    sock.on('timeout', () => {
      sock.destroy();
      resolve(false);
    });
  });
}

describe('Phase 2.1 RAG Reliability Corrections Suite', () => {
  describe('1. Unit Tests — Atlas Filter, Reindex Classification & Streaming Citation Buffer', () => {
    it('keeps $vectorSearch.filter strictly limited to Atlas-indexed fields (status, knowledgeBase)', () => {
      const atlasFilter = vectorStoreService.buildAtlasFilter({
        knowledgeBaseIds: ['kb1'],
        department: 'Hostel',
      });
      assert.deepEqual(Object.keys(atlasFilter).sort(), ['knowledgeBase', 'status']);
      assert.equal(atlasFilter.isSemanticEmbedding, undefined);
      assert.equal(atlasFilter.department, undefined);
    });

    it('filters out stale generation chunks and inactive/archived docs via isChunkAuthorizedAndCurrent', () => {
      assert.equal(
        vectorStoreService.isChunkAuthorizedAndCurrent({
          isSemanticEmbedding: true,
          ingestionRunId: 'run-old',
          document: { status: 'READY', activeIngestionRunId: 'run-new' },
          knowledgeBase: { status: 'active' },
        }),
        false
      );
      assert.equal(
        vectorStoreService.isChunkAuthorizedAndCurrent({
          isSemanticEmbedding: true,
          ingestionRunId: 'run-new',
          document: { status: 'READY', activeIngestionRunId: 'run-new' },
          knowledgeBase: { status: 'active' },
        }),
        true
      );
    });

    it('distinguishes legacy valid 768-d semantic vectors from deterministic pseudo-vectors in reindexEmbeddings', () => {
      const text = 'Students must maintain 75 percent attendance in all theory and lab courses.';

      // Dense legacy semantic 768-d vector (no metadata)
      const denseLegacy = Array.from({ length: 768 }, (_, i) => Math.sin(i + 1) * 0.05);
      const resDense = classifyChunkEmbedding({ text, embedding: denseLegacy }, 768);
      assert.equal(resDense.needsReindex, false);
      assert.equal(resDense.reason, 'legacy_valid_semantic');

      // Legacy deterministic hash 768-d vector (no metadata)
      const pseudoVec = embeddingService.generateDeterministicVector(text, 768);
      const resPseudo = classifyChunkEmbedding({ text, embedding: pseudoVec }, 768);
      assert.equal(resPseudo.needsReindex, true);
      assert.equal(resPseudo.reason, 'legacy_deterministic_fallback');

      // Explicit mock/non-semantic or wrong dimension
      assert.equal(
        classifyChunkEmbedding({ text, embedding: denseLegacy, isSemanticEmbedding: false }, 768).needsReindex,
        true
      );
      assert.equal(
        classifyChunkEmbedding({ text, embedding: new Array(1536).fill(0.02) }, 768).needsReindex,
        true
      );
    });

    it('buffers incomplete citation markers, suppresses invalid citations, and preserves ordinary text & links', () => {
      const emitted = [];
      const filter = citationValidator.createStreamFilter(
        [{ sourceNumber: 1, documentTitle: 'Hostel Rules', pageNumber: 2 }],
        (chunk) => emitted.push(chunk)
      );

      // Stream ordinary text, a valid split citation, a page-mismatched citation, a fabricated citation, and a markdown link
      filter.push('Curfew is 10 PM [Sou');
      assert.equal(emitted.join(''), 'Curfew is 10 PM ');

      filter.push('rce 1]. See [Campus Portal](https://campusiq.edu) ');
      filter.push('and [Source 99] ');
      filter.push('plus [Source 1, Page 9].');
      filter.flush();

      const full = emitted.join('');
      assert.match(full, /\[Source 1\]/);
      assert.match(full, /\[Campus Portal\]\(https:\/\/campusiq\.edu\)/);
      assert.doesNotMatch(full, /Source 99/);
      assert.match(full, /\[Source 1, Page 2\]/);
      assert.equal(filter.getSuppressedCitations().length, 1);
    });

    it('integrates citation stream filter inside AnswerGenerator.generateGroundedAnswer', async () => {
      const origGet = providerFactory.getProvider;
      const chunks = [];
      try {
        providerFactory.getProvider = () => ({
          generateStream: async (_s, _u, onChunk) => {
            onChunk('Curfew is 10 PM [Source ');
            onChunk('99] and [Source 1].');
            return { content: 'Curfew is 10 PM [Source 99] and [Source 1].', provider: 'mock', model: 'mock' };
          },
        });

        const gen = new AnswerGenerator();
        await gen.generateGroundedAnswer({
          systemPrompt: 'sys',
          userPrompt: 'usr',
          sourceReferences: [{ sourceNumber: 1, documentTitle: 'Hostel', pageNumber: 1, snippet: 'Curfew 10 PM' }],
          isSufficient: true,
          onChunk: (d) => chunks.push(d),
        });

        const streamedText = chunks.join('');
        assert.doesNotMatch(streamedText, /Source 99/);
        assert.match(streamedText, /\[Source 1\]/);
      } finally {
        providerFactory.getProvider = origGet;
      }
    });
  });

  describe('2. Real Local MongoDB Tests — Worker Recovery & Crash-Safe Chunk Activation', () => {
    let mongoReady = false;
    let kb;

    before(async () => {
      mongoReady = await isLocalMongoAvailable();
      if (!mongoReady) return;
      await mongoose.connect(process.env.MONGODB_URI);
      await mongoose.connection.dropDatabase();
      kb = await KnowledgeBase.create({
        name: 'Phase 2.1 Test KB',
        slug: 'phase-2-1-kb',
        department: 'Hostel',
        allowedRoles: ['student', 'admin'],
        status: 'active',
      });
    });

    after(async () => {
      if (mongoReady && mongoose.connection.readyState === 1) {
        await mongoose.connection.dropDatabase();
        await mongoose.disconnect();
      }
    });

    it('recovers from extraction crash, embedding crash, expired lock, and BullMQ retry without losing active chunks', async (t) => {
      if (!mongoReady) return t.skip('Local MongoDB not running on 127.0.0.1:27017');

      const doc = await Document.create({
        title: 'Recovery Doc',
        originalFilename: 'recovery.txt',
        storageLocation: 'recovery.txt',
        mimeType: 'text/plain',
        knowledgeBase: kb._id,
        department: 'Hostel',
        status: 'UPLOADED',
        currentVersion: 1,
      });
      await DocumentVersion.create({
        document: doc._id,
        versionNumber: 1,
        storageLocation: 'recovery.txt',
        processingStatus: 'UPLOADED',
      });

      const origParse = parserService.parseFile;
      const origEmbed = embeddingService.embedText;
      const origProvider = aiConfig.embeddings.provider;
      const svc = new IngestionService();

      try {
        aiConfig.embeddings.provider = 'mock';

        // 1. Seed initial working v1
        parserService.parseFile = async () => ({
          text: 'Initial v1 hostel gate curfew is 10:00 PM on weekdays.',
          pages: [{ pageNumber: 1, text: 'Initial v1 hostel gate curfew is 10:00 PM on weekdays.' }],
          pageCount: 1,
          charCount: 54,
          wordCount: 10,
          isSufficient: true,
        });
        const v1Res = await svc.processDocument(doc._id, 1, { lockOwner: 'worker-v1' });
        assert.equal(v1Res.success, true);

        // 2. Worker crash during extraction on v2 -> v1 active chunks stay intact, lease released
        await DocumentVersion.create({
          document: doc._id,
          versionNumber: 2,
          storageLocation: 'v2.txt',
          processingStatus: 'UPLOADED',
        });
        parserService.parseFile = async () => {
          throw new Error('Extraction crash');
        };
        await assert.rejects(() => svc.processDocument(doc._id, 2, { lockOwner: 'worker-crash-extract' }), /Extraction crash/);
        assert.equal(await DocumentChunk.countDocuments({ document: doc._id, versionNumber: 1, status: 'ACTIVE' }), 1);

        // 3. Worker crash during embedding on v2 -> STAGED cleaned, v1 still ACTIVE
        parserService.parseFile = async () => ({
          text: 'Updated v2 hostel gate curfew is 10:30 PM on weekdays.',
          pages: [{ pageNumber: 1, text: 'Updated v2 hostel gate curfew is 10:30 PM on weekdays.' }],
          pageCount: 1,
          charCount: 54,
          wordCount: 10,
          isSufficient: true,
        });
        embeddingService.embedText = async () => {
          throw new Error('Embedding worker crash');
        };
        await assert.rejects(() => svc.processDocument(doc._id, 2, { lockOwner: 'worker-crash-embed' }), /Embedding worker crash/);
        assert.equal(await DocumentChunk.countDocuments({ document: doc._id, status: 'STAGED' }), 0);
        assert.equal(await DocumentChunk.countDocuments({ document: doc._id, versionNumber: 1, status: 'ACTIVE' }), 1);

        // 4. Simulate expired lock (SIGKILL left stale lockOwner & expired lease + old active ProcessingJob)
        embeddingService.embedText = origEmbed;
        await DocumentVersion.updateOne(
          { document: doc._id, versionNumber: 2 },
          {
            $set: {
              processingLockOwner: 'dead-worker-pid-999',
              processingLeaseExpiresAt: new Date(Date.now() - 5000),
            },
          }
        );
        await ProcessingJob.create({
          document: doc._id,
          versionNumber: 2,
          stage: 'EMBEDDING',
          progressPercent: 70,
          lockOwner: 'dead-worker-pid-999',
          leaseExpiresAt: new Date(Date.now() - 5000),
        });

        // BullMQ retry acquires expired lease and completes v2 (does NOT skip!)
        const retryRes = await svc.processDocument(doc._id, 2, { lockOwner: 'bullmq:retry-2' });
        assert.equal(retryRes.success, true);
        assert.equal(retryRes.versionNumber, 2);
        assert.equal(await DocumentChunk.countDocuments({ document: doc._id, versionNumber: 2, status: 'ACTIVE' }), 1);
        assert.equal(await DocumentChunk.countDocuments({ document: doc._id, versionNumber: 1, status: 'ACTIVE' }), 0);

        // 5. Active live lock blocks concurrent duplicate worker with PROCESSING_LOCKED (not silent success!)
        await DocumentVersion.updateOne(
          { document: doc._id, versionNumber: 2 },
          {
            $set: {
              processingLockOwner: 'active-worker-A',
              processingLeaseExpiresAt: new Date(Date.now() + 60000),
            },
          }
        );
        await assert.rejects(
          () => svc.processDocument(doc._id, 2, { lockOwner: 'concurrent-worker-B' }),
          (err) => err.code === 'PROCESSING_LOCKED'
        );
      } finally {
        parserService.parseFile = origParse;
        embeddingService.embedText = origEmbed;
        aiConfig.embeddings.provider = origProvider;
      }
    });

    it('prevents dual active generations on interruption between activation steps and recovers cleanly', async (t) => {
      if (!mongoReady) return t.skip('Local MongoDB not running on 127.0.0.1:27017');

      const doc = await Document.create({
        title: 'Activation Interruption Doc',
        originalFilename: 'act.txt',
        storageLocation: 'act.txt',
        mimeType: 'text/plain',
        knowledgeBase: kb._id,
        department: 'Hostel',
        status: 'UPLOADED',
        currentVersion: 1,
      });
      await DocumentVersion.create({
        document: doc._id,
        versionNumber: 1,
        storageLocation: 'act.txt',
        processingStatus: 'UPLOADED',
      });

      const origParse = parserService.parseFile;
      const origProvider = aiConfig.embeddings.provider;
      const svc = new IngestionService();

      try {
        aiConfig.embeddings.provider = 'mock';
        parserService.parseFile = async () => ({
          text: 'Generation one hostel dining hours are 7:30 AM to 9:30 AM.',
          pages: [{ pageNumber: 1, text: 'Generation one hostel dining hours are 7:30 AM to 9:30 AM.' }],
          pageCount: 1,
          charCount: 58,
          wordCount: 11,
          isSufficient: true,
        });
        const r1 = await svc.processDocument(doc._id, 1);

        // Prepare v2 and simulate interruption right after STAGED->ACTIVE, before archival
        await DocumentVersion.create({
          document: doc._id,
          versionNumber: 2,
          storageLocation: 'act2.txt',
          processingStatus: 'UPLOADED',
        });
        parserService.parseFile = async () => ({
          text: 'Generation two hostel dining hours are 7:00 AM to 9:00 AM.',
          pages: [{ pageNumber: 1, text: 'Generation two hostel dining hours are 7:00 AM to 9:00 AM.' }],
          pageCount: 1,
          charCount: 58,
          wordCount: 11,
          isSufficient: true,
        });

        let observedDuringWindow = false;
        const r2 = await svc.processDocument(doc._id, 2, {
          beforeArchiveHook: async () => {
            // At this exact point on standalone MongoDB, both v1 and v2 chunks have status='ACTIVE'
            // Verify Document.activeIngestionRunId still points to r1, so keyword/vector filters return ONLY 1 generation!
            const kwDuringWindow = await keywordSearchService.searchKeyword(
              'hostel dining hours',
              { knowledgeBaseIds: [kb._id], department: 'Hostel' },
              10
            );
            const matchingDocChunks = kwDuringWindow.filter((c) => c.document?._id?.toString() === doc._id.toString());
            assert.equal(matchingDocChunks.length, 1);
            assert.equal(matchingDocChunks[0].versionNumber, 1);
            observedDuringWindow = true;
          },
        });

        assert.equal(observedDuringWindow, true);
        assert.equal(r2.success, true);
        const finalActive = await DocumentChunk.find({ document: doc._id, status: 'ACTIVE' }).lean();
        assert.equal(finalActive.length, 1);
        assert.equal(finalActive[0].versionNumber, 2);
        assert.notEqual(r1.ingestionRunId, r2.ingestionRunId);
      } finally {
        parserService.parseFile = origParse;
        aiConfig.embeddings.provider = origProvider;
      }
    });
  });
});
