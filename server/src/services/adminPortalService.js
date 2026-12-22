const PortalEntry = require('../models/PortalEntry');
const { PORTAL_SECTIONS } = PortalEntry;
const Document = require('../models/Document');
const KnowledgeBase = require('../models/KnowledgeBase');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const auditService = require('./auditService');

const EDITABLE_PORTAL_FIELDS = [
  'section',
  'category',
  'title',
  'summary',
  'content',
  'department',
  'priority',
  'allowedRoles',
  'metadata',
  'knowledgeBase',
  'document',
];

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizePortalPayload(data = {}, { requireSectionAndTitle = false } = {}) {
  const payload = {};
  for (const field of EDITABLE_PORTAL_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(data, field) && data[field] !== undefined) {
      if ((field === 'knowledgeBase' || field === 'document') && !data[field]) {
        payload[field] = null;
      } else {
        payload[field] = data[field];
      }
    }
  }

  if (requireSectionAndTitle) {
    if (!payload.section || !PORTAL_SECTIONS.includes(payload.section)) {
      const err = new Error('A valid portal section is required');
      err.statusCode = 400;
      throw err;
    }
    if (!payload.title || !String(payload.title).trim()) {
      const err = new Error('Title is required');
      err.statusCode = 400;
      throw err;
    }
  }

  return payload;
}

class AdminPortalService {
  async getAdminDashboard() {
    const [docStats, portalStats, kbCount, userStats, pendingRevisionCount, recentActivity] = await Promise.all([
      Document.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      PortalEntry.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      KnowledgeBase.countDocuments({ status: { $ne: 'archived' } }),
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
      PortalEntry.countDocuments({ status: 'PUBLISHED', 'pendingRevision.status': { $in: ['DRAFT', 'IN_REVIEW'] } }),
      AuditLog.find()
        .populate('actor', 'name email role')
        .sort({ createdAt: -1 })
        .limit(15)
        .lean(),
    ]);

    const docMap = docStats.reduce((acc, row) => {
      acc[row._id] = row.count;
      return acc;
    }, {});
    const portalMap = portalStats.reduce((acc, row) => {
      acc[row._id] = row.count;
      return acc;
    }, {});
    const userMap = userStats.reduce((acc, row) => {
      acc[row._id] = row.count;
      return acc;
    }, {});

    const totalDocs = Object.values(docMap).reduce((s, v) => s + v, 0);
    const totalPortal = Object.values(portalMap).reduce((s, v) => s + v, 0);
    const totalUsers = Object.values(userMap).reduce((s, v) => s + v, 0);

    return {
      documents: {
        total: totalDocs,
        published: docMap.PUBLISHED || 0,
        draft: (docMap.READY || 0) + (docMap.UPLOADED || 0),
        ready: docMap.READY || 0,
        uploaded: docMap.UPLOADED || 0,
        inReview: docMap.IN_REVIEW || 0,
        processing: docMap.PROCESSING || 0,
        failed: docMap.FAILED || 0,
        archived: docMap.ARCHIVED || 0,
      },
      portalEntries: {
        total: totalPortal,
        published: portalMap.PUBLISHED || 0,
        draft: portalMap.DRAFT || 0,
        inReview: portalMap.IN_REVIEW || 0,
        archived: portalMap.ARCHIVED || 0,
        pendingRevisions: pendingRevisionCount,
      },
      knowledgeBases: {
        active: kbCount,
      },
      users: {
        total: totalUsers,
        students: userMap.student || 0,
        faculty: userMap.faculty || 0,
        admins: userMap.admin || 0,
      },
      recentActivity,
    };
  }

  async getReviewQueue() {
    const [documents, portalEntries] = await Promise.all([
      Document.find({ status: 'IN_REVIEW' })
        .populate('knowledgeBase', 'name slug department')
        .populate('createdBy', 'name email')
        .populate('reviewedBy', 'name email')
        .sort({ reviewedAt: -1, updatedAt: -1 })
        .lean(),
      PortalEntry.find({
        $or: [{ status: 'IN_REVIEW' }, { 'pendingRevision.status': 'IN_REVIEW' }],
      })
        .populate('document', 'title status')
        .populate('createdBy', 'name email')
        .populate('updatedBy', 'name email')
        .sort({ updatedAt: -1 })
        .lean(),
    ]);

    return { documents, portalEntries };
  }

  async listPortalEntries({ section, status, search, page = 1, limit = 30 } = {}) {
    const filter = {};
    if (section && section !== 'All') filter.section = section;
    if (status === 'PENDING_REVISION') {
      filter.status = 'PUBLISHED';
      filter.pendingRevision = { $ne: null };
    } else if (status && status !== 'All') {
      filter.status = status;
    }

    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ title: rx }, { summary: rx }, { content: rx }, { department: rx }, { category: rx }];
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [items, total] = await Promise.all([
      PortalEntry.find(filter)
        .populate('knowledgeBase', 'name slug department status')
        .populate('document', 'title status currentVersion originalFilename')
        .populate('createdBy', 'name email')
        .populate('updatedBy', 'name email')
        .populate('reviewedBy', 'name email')
        .populate('publishedBy', 'name email')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      PortalEntry.countDocuments(filter),
    ]);

    return {
      items,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(Math.ceil(total / safeLimit), 1),
      },
    };
  }

  async getPortalEntryById(id) {
    const entry = await PortalEntry.findById(id)
      .populate('knowledgeBase', 'name slug department status')
      .populate('document', 'title status currentVersion originalFilename')
      .populate('createdBy', 'name email')
      .populate('updatedBy', 'name email')
      .populate('reviewedBy', 'name email')
      .populate('publishedBy', 'name email')
      .populate('archivedBy', 'name email');

    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }
    return entry;
  }

  async createPortalEntry(data, actor) {
    const payload = sanitizePortalPayload(data, { requireSectionAndTitle: true });

    const entry = await PortalEntry.create({
      ...payload,
      status: 'DRAFT', // Never trust client-supplied publishing state on creation
      revision: 1,
      pendingRevision: null,
      createdBy: actor?._id || null,
      updatedBy: actor?._id || null,
    });

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'CREATED',
      fromStatus: null,
      toStatus: 'DRAFT',
      actor,
      details: { section: entry.section, category: entry.category },
    });

    return entry;
  }

  async updatePortalEntry(id, data, actor) {
    const entry = await PortalEntry.findById(id);
    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }

    if (entry.status === 'ARCHIVED') {
      const err = new Error('Archived entries must be restored before editing');
      err.statusCode = 400;
      throw err;
    }

    const payload = sanitizePortalPayload(data, { requireSectionAndTitle: false });
    if (Object.keys(payload).length === 0) {
      const err = new Error('No editable portal entry fields provided');
      err.statusCode = 400;
      throw err;
    }

    // Governance: Editing an already PUBLISHED entry stages a pendingRevision without mutating live approved content
    if (entry.status === 'PUBLISHED') {
      const base = entry.pendingRevision || {
        section: entry.section,
        category: entry.category,
        title: entry.title,
        summary: entry.summary,
        content: entry.content,
        department: entry.department,
        priority: entry.priority,
        allowedRoles: entry.allowedRoles,
        metadata: entry.metadata || {},
        knowledgeBase: entry.knowledgeBase || null,
        document: entry.document || null,
      };

      entry.pendingRevision = {
        ...base,
        ...payload,
        status: 'DRAFT',
        updatedBy: actor?._id || null,
        updatedAt: new Date(),
      };
      entry.updatedBy = actor?._id || null;
      await entry.save();

      await auditService.logAction({
        entityType: 'PortalEntry',
        entityId: entry._id,
        entityTitle: entry.title,
        action: 'REVISION_DRAFTED',
        fromStatus: 'PUBLISHED',
        toStatus: 'PUBLISHED',
        actor,
        details: { changedFields: Object.keys(payload) },
      });

      return entry;
    }

    const prevStatus = entry.status;
    Object.assign(entry, payload);
    entry.updatedBy = actor?._id || null;
    if (entry.status === 'IN_REVIEW') {
      entry.status = 'DRAFT';
    }
    await entry.save();

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'UPDATED',
      fromStatus: prevStatus,
      toStatus: entry.status,
      actor,
      details: { changedFields: Object.keys(payload) },
    });

    return entry;
  }

  async submitForReview(id, actor) {
    const entry = await PortalEntry.findById(id);
    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }

    if (entry.status === 'PUBLISHED' && entry.pendingRevision) {
      entry.pendingRevision = {
        ...entry.pendingRevision,
        status: 'IN_REVIEW',
        reviewedBy: actor?._id || null,
        reviewedAt: new Date(),
      };
      entry.reviewedBy = actor?._id || null;
      entry.reviewedAt = new Date();
      await entry.save();

      await auditService.logAction({
        entityType: 'PortalEntry',
        entityId: entry._id,
        entityTitle: entry.title,
        action: 'SUBMITTED_FOR_REVIEW',
        fromStatus: 'PUBLISHED_WITH_DRAFT',
        toStatus: 'IN_REVIEW',
        actor,
        details: { isPendingRevision: true },
      });
      return entry;
    }

    if (!['DRAFT', 'IN_REVIEW'].includes(entry.status)) {
      const err = new Error(`Portal entry in status ${entry.status} cannot be submitted for review`);
      err.statusCode = 400;
      throw err;
    }

    const prevStatus = entry.status;
    entry.status = 'IN_REVIEW';
    entry.reviewedBy = actor?._id || null;
    entry.reviewedAt = new Date();
    await entry.save();

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'SUBMITTED_FOR_REVIEW',
      fromStatus: prevStatus,
      toStatus: 'IN_REVIEW',
      actor,
    });

    return entry;
  }

  async publishPortalEntry(id, actor) {
    const entry = await PortalEntry.findById(id);
    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }

    if (entry.status === 'ARCHIVED') {
      const err = new Error('Archived entries must be restored before publishing');
      err.statusCode = 400;
      throw err;
    }

    if (entry.status === 'PUBLISHED' && entry.pendingRevision) {
      const rev = entry.pendingRevision;
      for (const field of EDITABLE_PORTAL_FIELDS) {
        if (rev[field] !== undefined) {
          entry[field] = rev[field];
        }
      }
      entry.pendingRevision = null;
      entry.revision = (entry.revision || 1) + 1;
      entry.publishedBy = actor?._id || null;
      entry.publishedAt = new Date();
      if (!entry.reviewedAt) {
        entry.reviewedBy = actor?._id || null;
        entry.reviewedAt = new Date();
      }
      await entry.save();

      await auditService.logAction({
        entityType: 'PortalEntry',
        entityId: entry._id,
        entityTitle: entry.title,
        action: 'REVISION_PUBLISHED',
        fromStatus: 'IN_REVIEW',
        toStatus: 'PUBLISHED',
        actor,
        details: { revision: entry.revision },
      });
      return entry;
    }

    const prevStatus = entry.status;
    entry.status = 'PUBLISHED';
    if (!entry.reviewedAt) {
      entry.reviewedBy = actor?._id || null;
      entry.reviewedAt = new Date();
    }
    entry.publishedBy = actor?._id || null;
    entry.publishedAt = new Date();
    await entry.save();

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'PUBLISHED',
      fromStatus: prevStatus,
      toStatus: 'PUBLISHED',
      actor,
      details: { section: entry.section, revision: entry.revision || 1 },
    });

    return entry;
  }

  async unpublishPortalEntry(id, actor) {
    const entry = await PortalEntry.findById(id);
    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }

    if (!['PUBLISHED', 'IN_REVIEW'].includes(entry.status)) {
      const err = new Error(`Portal entry in status ${entry.status} is not published or in review`);
      err.statusCode = 400;
      throw err;
    }

    const prevStatus = entry.status;
    entry.status = 'DRAFT';
    entry.publishedAt = null;
    entry.publishedBy = null;
    await entry.save();

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'UNPUBLISHED',
      fromStatus: prevStatus,
      toStatus: 'DRAFT',
      actor,
    });

    return entry;
  }

  async archivePortalEntry(id, actor) {
    const entry = await PortalEntry.findById(id);
    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }

    const prevStatus = entry.status;
    entry.status = 'ARCHIVED';
    entry.pendingRevision = null;
    entry.archivedBy = actor?._id || null;
    entry.archivedAt = new Date();
    await entry.save();

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'ARCHIVED',
      fromStatus: prevStatus,
      toStatus: 'ARCHIVED',
      actor,
    });

    return entry;
  }

  async restorePortalEntry(id, actor) {
    const entry = await PortalEntry.findById(id);
    if (!entry) {
      const err = new Error('Portal entry not found');
      err.statusCode = 404;
      throw err;
    }

    if (entry.status !== 'ARCHIVED') {
      const err = new Error('Only archived portal entries can be restored');
      err.statusCode = 400;
      throw err;
    }

    entry.status = 'DRAFT';
    entry.publishedAt = null;
    entry.publishedBy = null;
    entry.updatedBy = actor?._id || null;
    await entry.save();

    await auditService.logAction({
      entityType: 'PortalEntry',
      entityId: entry._id,
      entityTitle: entry.title,
      action: 'RESTORED',
      fromStatus: 'ARCHIVED',
      toStatus: 'DRAFT',
      actor,
    });

    return entry;
  }
}

module.exports = new AdminPortalService();
module.exports.AdminPortalService = AdminPortalService;
