const express = require('express');
const { body, param } = require('express-validator');
const router = express.Router();
const knowledgeBaseController = require('../controllers/knowledgeBaseController');
const analyticsController = require('../controllers/analyticsController');
const chatController = require('../controllers/chatController');
const adminCmsController = require('../controllers/adminCmsController');
const { PORTAL_SECTIONS } = require('../models/PortalEntry');
const { protect, authorize } = require('../middlewares/authMiddleware');

router.use(protect, authorize('admin'));

const idValidation = [param('id').isMongoId().withMessage('Invalid resource ID')];

const portalCreateValidation = [
  body('section').isIn(PORTAL_SECTIONS).withMessage('Valid portal section is required'),
  body('title').trim().notEmpty().withMessage('Title is required').isLength({ max: 200 }).withMessage('Title too long'),
  body('priority').optional().isIn(['normal', 'important', 'urgent']).withMessage('Invalid priority'),
];

const portalUpdateValidation = [
  param('id').isMongoId().withMessage('Invalid portal entry ID'),
  body('section').optional().isIn(PORTAL_SECTIONS).withMessage('Invalid portal section'),
  body('title').optional().trim().notEmpty().withMessage('Title cannot be empty').isLength({ max: 200 }),
  body('priority').optional().isIn(['normal', 'important', 'urgent']).withMessage('Invalid priority'),
];

const provisionUserValidation = [
  body('name').trim().notEmpty().withMessage('Name is required').isLength({ max: 100 }),
  body('email').isEmail().withMessage('Valid email is required').normalizeEmail(),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('role').isIn(['student', 'faculty', 'admin']).withMessage('Invalid role'),
  body('department').optional().trim().isLength({ max: 100 }),
];

const updateUserRoleValidation = [
  param('id').isMongoId().withMessage('Invalid user ID'),
  body('role').isIn(['student', 'faculty', 'admin']).withMessage('Invalid role'),
];

const updateUserStatusValidation = [
  param('id').isMongoId().withMessage('Invalid user ID'),
  body('isActive').isBoolean().withMessage('isActive must be a boolean'),
];

const verifyPortalValidation = [
  param('id').isMongoId().withMessage('Invalid portal entry ID'),
  body('verificationStatus')
    .isIn(['EXTRACTED', 'VERIFIED', 'INCOMPLETE', 'REJECTED'])
    .withMessage('Invalid verificationStatus'),
  body('verificationNotes').optional().isString().isLength({ max: 1000 }),
];

// Admin CMS Dashboard, Content Completeness, Review Queue & Governance Audit History
router.get('/dashboard', adminCmsController.getAdminDashboard);
router.get('/completeness', adminCmsController.getContentCompleteness);
router.get('/review-queue', adminCmsController.getReviewQueue);
router.get('/audit-logs', adminCmsController.getAuditLogs);
router.post('/documents/:id/extract', idValidation, adminCmsController.extractFromDocument);

// Admin Portal Content Management (All 9 Sections)
router.get('/portal-entries', adminCmsController.listPortalEntries);
router.get('/portal-entries/:id', idValidation, adminCmsController.getPortalEntry);
router.post('/portal-entries', portalCreateValidation, adminCmsController.createPortalEntry);
router.put('/portal-entries/:id', portalUpdateValidation, adminCmsController.updatePortalEntry);
router.post('/portal-entries/:id/verify', verifyPortalValidation, adminCmsController.verifyPortalEntry);
router.post('/portal-entries/:id/review', idValidation, adminCmsController.submitPortalEntryForReview);
router.post('/portal-entries/:id/publish', idValidation, adminCmsController.publishPortalEntry);
router.post('/portal-entries/:id/unpublish', idValidation, adminCmsController.unpublishPortalEntry);
router.post('/portal-entries/:id/archive', idValidation, adminCmsController.archivePortalEntry);
router.post('/portal-entries/:id/restore', idValidation, adminCmsController.restorePortalEntry);

// Admin User & Role Provisioning
router.get('/users', adminCmsController.listUsers);
router.post('/users', provisionUserValidation, adminCmsController.provisionUser);
router.patch('/users/:id/role', updateUserRoleValidation, adminCmsController.updateUserRole);
router.patch('/users/:id/status', updateUserStatusValidation, adminCmsController.updateUserStatus);

// Admin Knowledge Base routes
router.post('/knowledge-bases', knowledgeBaseController.createKnowledgeBase);
router.put('/knowledge-bases/:id', knowledgeBaseController.updateKnowledgeBase);
router.post('/knowledge-bases/:id/activate', knowledgeBaseController.activateKnowledgeBase);
router.post('/knowledge-bases/:id/archive', knowledgeBaseController.archiveKnowledgeBase);

// Admin Diagnostics & RAG Health
router.post('/rag/search', chatController.diagnosticSearch);
router.get('/rag/health', analyticsController.getRAGHealth);

// Admin Analytics
router.get('/analytics', analyticsController.getOverview);
router.get('/analytics/unanswered', analyticsController.getUnanswered);
router.get('/analytics/feedback', analyticsController.getFeedback);

module.exports = router;
