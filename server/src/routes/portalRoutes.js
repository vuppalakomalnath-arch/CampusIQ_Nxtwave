const express = require('express');
const { param, query } = require('express-validator');
const router = express.Router();
const portalController = require('../controllers/portalController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { PORTAL_SECTIONS } = require('../models/PortalEntry');

router.use(protect);

const sectionValidation = [
  param('section').isIn(PORTAL_SECTIONS).withMessage('Invalid portal section'),
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('Invalid page number'),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('Invalid limit'),
  query('search').optional().isString().isLength({ max: 150 }).withMessage('Search query too long'),
  query('category').optional().isString().isLength({ max: 60 }).withMessage('Invalid category'),
];

const listDocsValidation = [
  query('page').optional().isInt({ min: 1, max: 1000 }).withMessage('Invalid page number'),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('Invalid limit'),
  query('search').optional().isString().isLength({ max: 150 }).withMessage('Search query too long'),
  query('department').optional().isString().isLength({ max: 100 }).withMessage('Invalid department'),
  query('section').optional().isIn(PORTAL_SECTIONS).withMessage('Invalid portal section'),
];

const docIdValidation = [
  param('id').isMongoId().withMessage('Invalid document ID'),
];

const searchValidation = [
  query('q').optional().isString().isLength({ max: 150 }).withMessage('Search query too long'),
  query('section').optional().isIn(['All', ...PORTAL_SECTIONS]).withMessage('Invalid portal section'),
  query('department').optional().isString().isLength({ max: 100 }),
  query('page').optional().isInt({ min: 1, max: 1000 }),
  query('limit').optional().isInt({ min: 1, max: 50 }),
];

router.get('/dashboard', portalController.getDashboardSummary);
router.get('/search', searchValidation, portalController.searchPortal);
router.get('/documents', authorize('admin', 'faculty'), listDocsValidation, portalController.listPortalDocuments);
router.get('/documents/:id', authorize('admin', 'faculty'), docIdValidation, portalController.getPortalDocument);
router.get('/sections/:section', sectionValidation, portalController.getSection);

module.exports = router;
