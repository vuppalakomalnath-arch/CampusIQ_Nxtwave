const Document = require('../models/Document');
const DocumentVersion = require('../models/DocumentVersion');
const DocumentChunk = require('../models/DocumentChunk');
const KnowledgeBase = require('../models/KnowledgeBase');
const storageService = require('./storageService');
const { addDocumentProcessingJob } = require('../queues/documentProcessingQueue');

class DocumentService {
  async getDocuments(query = {}) {
    const filter = {};
    if (query.knowledgeBase) filter.knowledgeBase = query.knowledgeBase;
    if (query.department && query.department !== 'All') filter.department = query.department;
    if (query.status && query.status !== 'All') filter.status = query.status;
    if (query.search) {
      filter.$or = [
        { title: { $regex: query.search, $options: 'i' } },
        { originalFilename: { $regex: query.search, $options: 'i' } },
      ];
    }

    return await Document.find(filter)
      .populate('knowledgeBase', 'name slug department')
      .populate('createdBy', 'name email')
      .sort({ updatedAt: -1 });
  }

  async getDocumentById(id) {
    const doc = await Document.findById(id)
      .populate('knowledgeBase', 'name slug department allowedRoles')
      .populate('createdBy', 'name email');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    return doc;
  }

  async uploadDocument({ file, title, knowledgeBaseId, department, userId }) {
    if (!file) {
      const error = new Error('No document file uploaded');
      error.statusCode = 400;
      throw error;
    }

    const kb = await KnowledgeBase.findById(knowledgeBaseId);
    if (!kb) {
      const error = new Error('Knowledge base not found');
      error.statusCode = 404;
      throw error;
    }

    const doc = await Document.create({
      title: title || file.originalname,
      originalFilename: file.originalname,
      storageLocation: file.path,
      mimeType: file.mimetype,
      fileSizeBytes: file.size,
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
      storageLocation: file.path,
      originalFilename: file.originalname,
      mimeType: file.mimetype,
      fileSizeBytes: file.size,
      changeNotes: 'Initial document upload',
      processingStatus: 'UPLOADED',
    });

    // Enqueue async document ingestion pipeline
    await addDocumentProcessingJob(doc._id, 1);

    return doc;
  }

  async uploadNewVersion(documentId, file, changeNotes = 'Updated version') {
    if (!file) {
      const error = new Error('No document file uploaded');
      error.statusCode = 400;
      throw error;
    }

    const doc = await Document.findById(documentId);
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }

    const latestVersion = await DocumentVersion.findOne({ document: doc._id })
      .sort({ versionNumber: -1 })
      .select('versionNumber');
    const nextVersion = Math.max(doc.currentVersion || 1, latestVersion?.versionNumber || 0) + 1;

    await DocumentVersion.create({
      document: doc._id,
      versionNumber: nextVersion,
      storageLocation: file.path,
      originalFilename: file.originalname,
      mimeType: file.mimetype,
      fileSizeBytes: file.size,
      changeNotes,
      processingStatus: 'UPLOADED',
    });

    // Enqueue processing; active version/chunks remain live until nextVersion succeeds
    await addDocumentProcessingJob(doc._id, nextVersion);

    return doc;
  }

  async reprocessDocument(documentId) {
    const doc = await Document.findById(documentId);
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }

    // Preserve active READY state and chunks until replacement chunks are verified
    doc.processingError = null;
    await doc.save();

    await addDocumentProcessingJob(doc._id, doc.currentVersion);
    return doc;
  }

  async getVersions(documentId) {
    return await DocumentVersion.find({ document: documentId }).sort({ versionNumber: -1 });
  }

  async restoreVersion(documentId, versionNumber) {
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
    doc.processingError = null;
    await doc.save();

    return doc;
  }

  async updateDocument(id, data) {
    const doc = await Document.findByIdAndUpdate(id, data, { new: true, runValidators: true });
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }
    return doc;
  }

  async getAuthorizedDocumentFile(documentId, user) {
    const doc = await Document.findById(documentId).populate('knowledgeBase', 'name slug status allowedRoles');
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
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

      if (user.role === 'student' && doc.status !== 'READY') {
        const error = new Error('Document is not published for student access');
        error.statusCode = 403;
        throw error;
      }
    }

    const fileStream = storageService.getFileStream(doc.storageLocation);
    const safeFilename = (doc.originalFilename || 'document')
      .replace(/[/\\?%*:|"<>]/g, '_')
      .replace(/[\r\n]/g, '');

    return {
      doc,
      fileStream,
      safeFilename,
    };
  }

  async deleteDocument(id) {
    const doc = await Document.findById(id);
    if (!doc) {
      const error = new Error('Document not found');
      error.statusCode = 404;
      throw error;
    }

    doc.status = 'ARCHIVED';
    await doc.save();

    // Deactivate chunks
    await DocumentChunk.updateMany({ document: doc._id }, { $set: { status: 'ARCHIVED' } });

    // Update KB count
    const count = await Document.countDocuments({ knowledgeBase: doc.knowledgeBase, status: 'READY' });
    await KnowledgeBase.findByIdAndUpdate(doc.knowledgeBase, { documentCount: count });

    return { message: 'Document archived successfully' };
  }
}

module.exports = new DocumentService();
