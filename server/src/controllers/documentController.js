const documentService = require('../services/documentService');

const listDocuments = async (req, res, next) => {
  try {
    const docs = await documentService.getDocuments(req.query, req.user);
    res.status(200).json({ success: true, count: docs.length, data: docs });
  } catch (error) {
    next(error);
  }
};

const getDocument = async (req, res, next) => {
  try {
    const doc = await documentService.getDocumentById(req.params.id, req.user);
    res.status(200).json({ success: true, data: doc });
  } catch (error) {
    next(error);
  }
};

const uploadDocument = async (req, res, next) => {
  try {
    const { title, description, knowledgeBaseId, department, section } = req.body;
    const doc = await documentService.uploadDocument({
      file: req.file,
      title,
      description,
      knowledgeBaseId,
      department,
      section,
      userId: req.user._id,
      user: req.user,
    });
    res.status(201).json({
      success: true,
      message: 'Document uploaded and enqueued for indexing',
      data: doc,
    });
  } catch (error) {
    next(error);
  }
};

const uploadNewVersion = async (req, res, next) => {
  try {
    const { changeNotes } = req.body;
    const doc = await documentService.uploadNewVersion(req.params.id, req.file, changeNotes, req.user);
    res.status(200).json({
      success: true,
      message: 'New document version uploaded and enqueued for processing',
      data: doc,
    });
  } catch (error) {
    next(error);
  }
};

const reprocessDocument = async (req, res, next) => {
  try {
    const doc = await documentService.reprocessDocument(req.params.id, req.user);
    res.status(200).json({
      success: true,
      message: 'Document re-processing started',
      data: doc,
    });
  } catch (error) {
    next(error);
  }
};

const getVersions = async (req, res, next) => {
  try {
    const versions = await documentService.getVersions(req.params.id, req.user);
    res.status(200).json({ success: true, data: versions });
  } catch (error) {
    next(error);
  }
};

const restoreVersion = async (req, res, next) => {
  try {
    const doc = await documentService.restoreVersion(req.params.id, parseInt(req.params.versionId, 10), req.user);
    res.status(200).json({
      success: true,
      message: `Restored to version ${req.params.versionId}`,
      data: doc,
    });
  } catch (error) {
    next(error);
  }
};

const updateDocument = async (req, res, next) => {
  try {
    const doc = await documentService.updateDocument(req.params.id, req.body, req.user);
    res.status(200).json({ success: true, message: 'Document updated', data: doc });
  } catch (error) {
    next(error);
  }
};

const submitForReview = async (req, res, next) => {
  try {
    const doc = await documentService.submitForReview(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Document marked as IN_REVIEW', data: doc });
  } catch (error) {
    next(error);
  }
};

const publishDocument = async (req, res, next) => {
  try {
    const doc = await documentService.publishDocument(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Document published successfully', data: doc });
  } catch (error) {
    next(error);
  }
};

const unpublishDocument = async (req, res, next) => {
  try {
    const doc = await documentService.unpublishDocument(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Document unpublished and moved to READY', data: doc });
  } catch (error) {
    next(error);
  }
};

const restoreArchivedDocument = async (req, res, next) => {
  try {
    const doc = await documentService.restoreArchivedDocument(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Document restored to reviewable state', data: doc });
  } catch (error) {
    next(error);
  }
};

const deleteDocument = async (req, res, next) => {
  try {
    const result = await documentService.deleteDocument(req.params.id, req.user);
    res.status(200).json({ success: true, message: result.message });
  } catch (error) {
    next(error);
  }
};

const getDocumentFile = async (req, res, next) => {
  try {
    const { doc, fileStream, safeFilename } = await documentService.getAuthorizedDocumentFile(
      req.params.id,
      req.user
    );

    const disposition = req.query.download === '1' || req.query.download === 'true' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    const cleanupStream = () => {
      if (!fileStream.destroyed) {
        fileStream.destroy();
      }
    };

    res.on('close', () => {
      if (!res.writableEnded) {
        cleanupStream();
      }
    });

    fileStream.on('error', (err) => {
      cleanupStream();
      if (res.headersSent) {
        if (!res.writableEnded) res.end();
        return;
      }
      next(err);
    });

    fileStream.pipe(res);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listDocuments,
  getDocument,
  getDocumentFile,
  uploadDocument,
  uploadNewVersion,
  reprocessDocument,
  getVersions,
  restoreVersion,
  updateDocument,
  submitForReview,
  publishDocument,
  unpublishDocument,
  restoreArchivedDocument,
  deleteDocument,
};
