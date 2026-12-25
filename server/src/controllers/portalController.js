const { validationResult } = require('express-validator');
const portalService = require('../services/portalService');

const handleValidation = (req, res) => {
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
};

const getDashboardSummary = async (req, res, next) => {
  try {
    const data = await portalService.getDashboardSummary(req.user);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getSection = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const data = await portalService.getSectionData(req.user, req.params.section, req.query);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const listPortalDocuments = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const data = await portalService.getAuthorizedDocuments(req.user, req.query);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

const getPortalDocument = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const doc = await portalService.getAuthorizedDocumentDetail(req.params.id, req.user);
    res.status(200).json({ success: true, data: doc });
  } catch (error) {
    next(error);
  }
};

const searchPortal = async (req, res, next) => {
  try {
    if (!handleValidation(req, res)) return;
    const data = await portalService.searchPublishedPortal(req.user, req.query);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getDashboardSummary,
  getSection,
  searchPortal,
  listPortalDocuments,
  getPortalDocument,
};
