const Document = require('../models/Document');
const DocumentVersion = require('../models/DocumentVersion');
const DocumentChunk = require('../models/DocumentChunk');
const KnowledgeBase = require('../models/KnowledgeBase');
const storageService = require('./storageService');
const { addDocumentProcessingJob } = require('../queues/documentProcessingQueue');

const EDITABLE_DOCUMENT_FIELDS = ['title', 'department', 'summary', 'faqList'];

class DocumentService {
  async syncKnowledgeBaseDocumentCount(kbId) {
    if (!kbId) return;
    const count = await Document.countDocuments({ knowledgeBase: kbId, status: 'PUBLISHED' });
    await KnowledgeBase.findByIdAndUpdate(kbId, { documentCount: count });
  }

  ensureAuthorizedKB(kb, user) {
    if (!user || user.role === 'admin') {
      return;
    }
    if (!kb || kb.status !== 'active' || !Array.isArray(kb.allowedRoles) || !kb.allowedRoles.includes(user.role)) {
      const error = new Error('You are not authorized to access or manage documents in this knowledge base');
      error.statusCode = 403;
      throw error;
    }
  }

  async getDocuments(query = {}, user = null) {
    const filter = {};
    if (user && user.role !== 'admin') {
      const authorizedKBs = await KnowledgeBase.find({
        status: 'active',
        allowedRoles: user.role,
      })
        .select('_id')
        .lean();
      const authorizedKbIds = authorizedKBs.map((k) => k._id);
      if (authorizedKbIds.length === 0) {
        return [];
      }
      if (query.knowledgeBase) {
        const isAllowed = authorizedKbIds.some((id) => String(id) === String(query.knowledgeBase));
        if (!isAllowed) {
          const error = new Error('You are not authorized to access documents in this knowledge base');
          error.statusCode = 403;
          throw error;
        }
        filter.knowledgeBase = query.knowledgeBase;
      } else {
        filter.knowledgeBase = { $in: authorizedKbIds };
      }
    } else if (query.knowledgeBase) {
      filter.knowledgeBase = query.knowledgeBase;
    }

    if (query.department && query.department !== 'All') filter.department = query.department;
    if (query.status && query.status !== 'All') filter.status = query.status;
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { originalFilename: { $regex: escaped, $options: 'i' } },
      ];
    }

    return await Document.find(filter)
      .populate('knowledgeBase', 'name slug department')
      .populate('createdBy', 'name email')
      .sort({ updatedAt: -1 });
  }

  async getDocumentById(id, user = null) {
    const doc = await Document.findById(id)
      .populate('knowledgeBase', 'name slug department status allowedRoles')
      .populate('createdBy', 'name email');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(doc.knowledgeBase, user);
    return doc;
  }

  async uploadDocument({ file, title, knowledgeBaseId, department, userId, user = null }) {
    if (!file) {
      const error = new Error('No document file uploaded');
      error.statusCode = 400;
      throw error;
    }

    const kb = await KnowledgeBase.findById(knowledgeBaseId);
    if (!kb) {
      await storageService.deleteFile(file.path);
      const error = new Error('Knowledge base not found');
      error.statusCode = 404;
      throw error;
    }

    try {
      this.ensureAuthorizedKB(kb, user);
    } catch (err) {
      await storageService.deleteFile(file.path);
      throw err;
    }

    const stored = await storageService.saveFile(file);

    let doc;
    try {
      doc = await Document.create({
        title: title || file.originalname,
        originalFilename: file.originalname,
        storageLocation: stored.storageLocation,
        mimeType: file.mimetype,
        fileSizeBytes: stored.size || file.size,
        knowledgeBase: kb._id,
        department: department || kb.department || 'General',
        status: 'UPLOADED',
        currentVersion: 1,
        createdBy: userId,
      });

      // Create DocumentVersion record
      await DocumentVersion.create({
        document: doc._id,
        versionNumber: 1,
        storageLocation: stored.storageLocation,
        originalFilename: file.originalname,
        mimeType: file.mimetype,
        fileSizeBytes: stored.size || file.size,
        changeNotes: 'Initial document upload',
        processingStatus: 'UPLOADED',
      });
    } catch (dbErr) {
      await storageService.deleteFile(stored.storageLocation);
      throw dbErr;
    }

    // Enqueue async document ingestion pipeline
    await addDocumentProcessingJob(doc._id, 1);

    return doc;
  }

  async uploadNewVersion(documentId, file, changeNotes = 'Updated version', user = null) {
    if (!file) {
      const error = new Error('No document file uploaded');
      error.statusCode = 400;
      throw error;
    }

    const doc = await Document.findById(documentId).populate('knowledgeBase', 'status allowedRoles');
    if (!doc) {
      await storageService.deleteFile(file.path);
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }

    try {
      this.ensureAuthorizedKB(doc.knowledgeBase, user);
    } catch (err) {
      await storageService.deleteFile(file.path);
      throw err;
    }

    const stored = await storageService.saveFile(file);

    const latestVersion = await DocumentVersion.findOne({ document: doc._id })
      .sort({ versionNumber: -1 })
      .select('versionNumber');
    const nextVersion = Math.max(doc.currentVersion || 1, latestVersion?.versionNumber || 0) + 1;

    try {
      await DocumentVersion.create({
        document: doc._id,
        versionNumber: nextVersion,
        storageLocation: stored.storageLocation,
        originalFilename: file.originalname,
        mimeType: file.mimetype,
        fileSizeBytes: stored.size || file.size,
        changeNotes,
        processingStatus: 'UPLOADED',
      });
    } catch (dbErr) {
      await storageService.deleteFile(stored.storageLocation);
      throw dbErr;
    }

    // Enqueue processing; active version/chunks remain live until nextVersion succeeds
    await addDocumentProcessingJob(doc._id, nextVersion);

    return doc;
  }

  async reprocessDocument(documentId, user = null) {
    const doc = await Document.findById(documentId).populate('knowledgeBase', 'status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(doc.knowledgeBase, user);

    // Preserve active READY state and chunks until replacement chunks are verified
    doc.processingError = null;
    await doc.save();

    await addDocumentProcessingJob(doc._id, doc.currentVersion);
    return doc;
  }

  async getVersions(documentId, user = null) {
    await this.getDocumentById(documentId, user);
    return await DocumentVersion.find({ document: documentId }).sort({ versionNumber: -1 });
  }

  async restoreVersion(documentId, versionNumber, user = null) {
    await this.getDocumentById(documentId, user);
    const version = await DocumentVersion.findOne({ document: documentId, versionNumber });
    if (!version) {
      const error = new Error('Document version not found');
      error.statusCode = 404;
      throw error;
    }

    const targetChunkCount = await DocumentChunk.countDocuments({
      document: documentId,
      versionNumber: version.versionNumber,
      status: { $in: ['ACTIVE', 'ARCHIVED'] },
    });

    if (version.processingStatus !== 'READY' || targetChunkCount === 0) {
      const error = new Error(`Cannot restore version ${versionNumber}: no indexed chunks are available`);
      error.statusCode = 400;
      throw error;
    }

    // Activate target version chunks first, then archive other versions
    await DocumentChunk.updateMany(
      { document: documentId, versionNumber: version.versionNumber, status: { $in: ['ACTIVE', 'ARCHIVED'] } },
      { $set: { status: 'ACTIVE' } }
    );
    await DocumentChunk.updateMany(
      { document: documentId, versionNumber: { $ne: version.versionNumber }, status: 'ACTIVE' },
      { $set: { status: 'ARCHIVED' } }
    );

    const sampleRestoredChunk = await DocumentChunk.findOne({
      document: documentId,
      versionNumber: version.versionNumber,
      status: 'ACTIVE',
    })
      .select('ingestionRunId')
      .lean();

    const doc = await Document.findById(documentId);
    doc.currentVersion = version.versionNumber;
    doc.activeIngestionRunId = sampleRestoredChunk?.ingestionRunId || '';
    doc.storageLocation = version.storageLocation;
    if (version.originalFilename) doc.originalFilename = version.originalFilename;
    if (version.mimeType) doc.mimeType = version.mimeType;
    if (version.fileSizeBytes) doc.fileSizeBytes = version.fileSizeBytes;
    doc.extractedTextMetadata = version.extractedTextMetadata;
    doc.chunkCount = version.chunkCount || targetChunkCount;
    doc.status = version.processingStatus;
    doc.publishedBy = null;
    doc.publishedAt = null;
    doc.processingError = null;
    await doc.save();
    await this.syncKnowledgeBaseDocumentCount(doc.knowledgeBase);

    return doc;
  }

  async submitForReview(id, user = null) {
    const doc = await Document.findById(id).populate('knowledgeBase', 'status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(doc.knowledgeBase, user);

    if (!['READY', 'IN_REVIEW'].includes(doc.status)) {
      const error = new Error(`Document in status ${doc.status} cannot be submitted for review`);
      error.statusCode = 400;
      throw error;
    }

    doc.status = 'IN_REVIEW';
    doc.reviewedBy = user?._id || null;
    doc.reviewedAt = new Date();
    await doc.save();
    await this.syncKnowledgeBaseDocumentCount(doc.knowledgeBase?._id || doc.knowledgeBase);
    return doc;
  }

  async publishDocument(id, user = null) {
    const doc = await Document.findById(id).populate('knowledgeBase', 'status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(doc.knowledgeBase, user);

    if (!['READY', 'IN_REVIEW', 'PUBLISHED'].includes(doc.status)) {
      const error = new Error(`Document in status ${doc.status} must finish processing before publishing`);
      error.statusCode = 400;
      throw error;
    }

    const activeChunks = await DocumentChunk.countDocuments({ document: doc._id, status: 'ACTIVE' });
    if ((doc.chunkCount || 0) <= 0 && activeChunks <= 0) {
      const error = new Error('Document cannot be published without active indexed chunks');
      error.statusCode = 400;
      throw error;
    }

    doc.status = 'PUBLISHED';
    if (!doc.reviewedAt) {
      doc.reviewedBy = user?._id || null;
      doc.reviewedAt = new Date();
    }
    doc.publishedBy = user?._id || null;
    doc.publishedAt = new Date();
    await doc.save();
    await this.syncKnowledgeBaseDocumentCount(doc.knowledgeBase?._id || doc.knowledgeBase);
    return doc;
  }

  async unpublishDocument(id, user = null) {
    const doc = await Document.findById(id).populate('knowledgeBase', 'status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(doc.knowledgeBase, user);

    if (!['PUBLISHED', 'IN_REVIEW'].includes(doc.status)) {
      const error = new Error(`Document in status ${doc.status} is not currently published or in review`);
      error.statusCode = 400;
      throw error;
    }

    doc.status = 'READY';
    doc.publishedBy = null;
    doc.publishedAt = null;
    await doc.save();
    await this.syncKnowledgeBaseDocumentCount(doc.knowledgeBase?._id || doc.knowledgeBase);
    return doc;
  }

  async updateDocument(id, data = {}, user = null) {
    const existing = await Document.findById(id).populate('knowledgeBase', 'status allowedRoles');
    if (!existing) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(existing.knowledgeBase, user);

    const sanitizedUpdate = {};
    for (const field of EDITABLE_DOCUMENT_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(data, field) && data[field] !== undefined) {
        sanitizedUpdate[field] = data[field];
      }
    }

    if (Object.keys(sanitizedUpdate).length === 0) {
      const error = new Error(
        `No valid editable fields provided. Allowed fields: ${EDITABLE_DOCUMENT_FIELDS.join(', ')}`
      );
      error.statusCode = 400;
      throw error;
    }

    const doc = await Document.findByIdAndUpdate(id, { $set: sanitizedUpdate }, { new: true, runValidators: true });
    return doc;
  }

  async getAuthorizedDocumentFile(documentId, user) {
    const doc = await Document.findById(documentId).populate('knowledgeBase', 'name slug status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }

    if (user?.role === 'student') {
      const error = new Error('Original source documents are restricted to authorized administrators and faculty');
      error.statusCode = 403;
      throw error;
    }

    if (user.role !== 'admin') {
      const kb = doc.knowledgeBase;
      if (!kb || kb.status !== 'active') {
        const error = new Error('Document is not available');
        error.statusCode = 403;
        throw error;
      }

      if (!Array.isArray(kb.allowedRoles) || !kb.allowedRoles.includes(user.role)) {
        const error = new Error('You are not authorized to access this document');
        error.statusCode = 403;
        throw error;
      }

      if (!['READY', 'IN_REVIEW', 'PUBLISHED'].includes(doc.status)) {
        const error = new Error('Document is not available for access');
        error.statusCode = 403;
        throw error;
      }
    }

    const fileStream = await storageService.getFileStream(doc.storageLocation);
    const safeFilename = (doc.originalFilename || 'document')
      .replace(/[/\\?%*:|"<>]/g, '_')
      .replace(/[\r\n]/g, '');

    return {
      doc,
      fileStream,
      safeFilename,
    };
  }

  async deleteDocument(id, user = null) {
    const doc = await Document.findById(id).populate('knowledgeBase', 'status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    this.ensureAuthorizedKB(doc.knowledgeBase, user);

    doc.status = 'ARCHIVED';
    await doc.save();

    // Deactivate chunks
    await DocumentChunk.updateMany({ document: doc._id }, { $set: { status: 'ARCHIVED' } });

    // Update KB count (published documents only)
    const kbId = doc.knowledgeBase?._id || doc.knowledgeBase;
    await this.syncKnowledgeBaseDocumentCount(kbId);

    return { message: 'Document archived successfully' };
  }
}

module.exports = new DocumentService();
