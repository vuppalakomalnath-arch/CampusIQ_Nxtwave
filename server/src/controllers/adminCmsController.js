const { validationResult } = require('express-validator');
const adminPortalService = require('../services/adminPortalService');
const adminUserService = require('../services/adminUserService');
const auditService = require('../services/auditService');

function handleValidation(req, res) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({
      success: false,
      message: errors.array()[0].msg,
      errors: errors.array(),
    });
    return false;
  }
  return true;
}

const getAdminDashboard = async (req, res, next) => {
  try {
    const data = await adminPortalService.getAdminDashboard();
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getReviewQueue = async (req, res, next) => {
  try {
    const data = await adminPortalService.getReviewQueue();
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getAuditLogs = async (req, res, next) => {
  try {
    const data = await auditService.getAuditHistory(req.query);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const listPortalEntries = async (req, res, next) => {
  try {
    const data = await adminPortalService.listPortalEntries(req.query);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getPortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.getPortalEntryById(req.params.id);
    res.status(200).json({ success: true, data: entry });
  } catch (error) {
    next(error);
  }
};

const createPortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.createPortalEntry(req.body, req.user);
    res.status(201).json({ success: true, message: 'Draft portal entry created', data: entry });
  } catch (error) {
    next(error);
  }
};

const updatePortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.updatePortalEntry(req.params.id, req.body, req.user);
    res.status(200).json({
      success: true,
      message: entry.pendingRevision ? 'Saved pending revision for review' : 'Portal entry updated',
      data: entry,
    });
  } catch (error) {
    next(error);
  }
};

const submitPortalEntryForReview = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.submitForReview(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Portal entry submitted for review', data: entry });
  } catch (error) {
    next(error);
  }
};

const publishPortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.publishPortalEntry(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Portal entry published successfully', data: entry });
  } catch (error) {
    next(error);
  }
};

const unpublishPortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.unpublishPortalEntry(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Portal entry moved to DRAFT', data: entry });
  } catch (error) {
    next(error);
  }
};

const archivePortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.archivePortalEntry(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Portal entry archived', data: entry });
  } catch (error) {
    next(error);
  }
};

const restorePortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.restorePortalEntry(req.params.id, req.user);
    res.status(200).json({ success: true, message: 'Portal entry restored to DRAFT', data: entry });
  } catch (error) {
    next(error);
  }
};

const listUsers = async (req, res, next) => {
  try {
    const data = await adminUserService.listUsers(req.query);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const provisionUser = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const user = await adminUserService.provisionUser(req.body, req.user);
    res.status(201).json({ success: true, message: 'User account provisioned', data: user });
  } catch (error) {
    next(error);
  }
};

const updateUserRole = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const user = await adminUserService.updateUserRole(req.params.id, req.body.role, req.user);
    res.status(200).json({ success: true, message: 'User role updated', data: user });
  } catch (error) {
    next(error);
  }
};

const updateUserStatus = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const user = await adminUserService.updateUserStatus(req.params.id, req.body.isActive, req.user);
    res.status(200).json({ success: true, message: 'User account status updated', data: user });
  } catch (error) {
    next(error);
  }
};

const verifyPortalEntry = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const entry = await adminPortalService.verifyPortalEntry(req.params.id, req.body, req.user);
    res.status(200).json({ success: true, message: `Entry marked as ${entry.verificationStatus}`, data: entry });
  } catch (error) {
    next(error);
  }
};

const extractFromDocument = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const result = await adminPortalService.extractDraftsFromDocument(req.params.id, req.user, req.body || {});
    res.status(200).json({
      success: true,
      message: `Extracted ${result.createdCount} draft portal entries (${result.skippedDuplicates.length} duplicates skipped).`,
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getContentCompleteness = async (req, res, next) => {
  try {
    const data = await adminPortalService.getContentCompleteness();
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAdminDashboard,
  getReviewQueue,
  getAuditLogs,
  getContentCompleteness,
  listPortalEntries,
  getPortalEntry,
  createPortalEntry,
  updatePortalEntry,
  verifyPortalEntry,
  submitPortalEntryForReview,
  publishPortalEntry,
  unpublishPortalEntry,
  archivePortalEntry,
  restorePortalEntry,
  extractFromDocument,
  listUsers,
  provisionUser,
  updateUserRole,
  updateUserStatus,
};
