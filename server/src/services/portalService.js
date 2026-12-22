const PortalEntry = require('../models/PortalEntry');
const { PORTAL_SECTIONS } = PortalEntry;
const Document = require('../models/Document');
const KnowledgeBase = require('../models/KnowledgeBase');

const SECTION_KEYWORDS = {
  overview: ['overview', 'general', 'college', 'about', 'campus', 'admissions', 'policy'],
  departments: ['department', 'computer science', 'ece', 'eee', 'mechanical', 'civil', 'academic', 'curriculum', 'cse'],
  circulars: ['circular', 'announcement', 'notice', 'update', 'event', 'scholarship'],
  examinations: ['examination', 'exam', 'grading', 'attendance', 'timetable', 'hall ticket', 'result', 'academics'],
  hostel: ['hostel', 'curfew', 'dining', 'mess', 'residence', 'accommodation'],
  transport: ['transport', 'bus', 'route', 'shuttle', 'timing'],
  library: ['library', 'reading room', 'book', 'journal', 'digital library'],
  facilities: ['facility', 'facilities', 'lab', 'laboratory', 'sports', 'seminar', 'computer', 'clinic'],
  contacts: ['contact', 'helpline', 'office', 'dean', 'warden', 'placement', 'support'],
};

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class PortalService {
  async getAuthorizedKnowledgeBases(user) {
    const query = { status: 'active' };
    if (user.role !== 'admin') {
      query.allowedRoles = user.role;
    }
    return await KnowledgeBase.find(query)
      .select('name slug description type department documentCount suggestedQuestions updatedAt')
      .sort({ type: 1, name: 1 })
      .lean();
  }

  buildSectionDocumentMatcher(section) {
    const keywords = SECTION_KEYWORDS[section];
    if (!keywords || keywords.length === 0) return null;
    const regexes = keywords.map((kw) => new RegExp(escapeRegex(kw), 'i'));
    return {
      $or: [
        { department: { $in: regexes } },
        { title: { $in: regexes } },
        { summary: { $in: regexes } },
      ],
    };
  }

  sanitizeStudentDocument(doc) {
    if (!doc) return null;
    return {
      _id: doc._id,
      title: doc.title,
      originalFilename: doc.originalFilename,
      mimeType: doc.mimeType,
      fileSizeBytes: doc.fileSizeBytes,
      department: doc.department,
      status: doc.status,
      currentVersion: doc.currentVersion,
      summary: doc.summary || '',
      faqList: Array.isArray(doc.faqList) ? doc.faqList : [],
      extractedTextMetadata: doc.extractedTextMetadata || {},
      knowledgeBase: doc.knowledgeBase
        ? {
            _id: doc.knowledgeBase._id,
            name: doc.knowledgeBase.name,
            slug: doc.knowledgeBase.slug,
            department: doc.knowledgeBase.department,
          }
        : null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  async getPublishedEntries(user, { section, category, search, page = 1, limit = 20 } = {}) {
    const filter = { status: 'PUBLISHED' };
    if (user.role !== 'admin') {
      filter.allowedRoles = user.role;
    }
    if (section) {
      filter.section = section;
    }
    if (category && category !== 'All') {
      filter.category = category;
    }
    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ title: rx }, { summary: rx }, { content: rx }, { department: rx }];
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [items, total] = await Promise.all([
      PortalEntry.find(filter)
        .select('section category title summary content department priority metadata document knowledgeBase publishedAt updatedAt')
        .populate('document', 'title originalFilename mimeType status currentVersion')
        .populate('knowledgeBase', 'name slug department status allowedRoles')
        .sort({ priority: -1, publishedAt: -1, updatedAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      PortalEntry.countDocuments(filter),
    ]);

    // Never expose internal or original document links to students on portal entries
    const includeStaffRefs = user.role !== 'student';
    const sanitizedItems = items.map((item) => {
      const linkedDoc = item.document;
      const linkedKb = item.knowledgeBase;
      const docAccessible =
        includeStaffRefs &&
        linkedDoc &&
        linkedDoc.status === 'PUBLISHED' &&
        (!linkedKb || (linkedKb.status === 'active' && (user.role === 'admin' || linkedKb.allowedRoles?.includes(user.role))));

      return {
        ...item,
        document: docAccessible
          ? {
              _id: linkedDoc._id,
              title: linkedDoc.title,
              originalFilename: linkedDoc.originalFilename,
              mimeType: linkedDoc.mimeType,
              currentVersion: linkedDoc.currentVersion,
            }
          : null,
        knowledgeBase:
          includeStaffRefs && linkedKb
            ? {
                _id: linkedKb._id,
                name: linkedKb.name,
                slug: linkedKb.slug,
                department: linkedKb.department,
              }
            : null,
      };
    });

    return {
      items: sanitizedItems,
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(Math.ceil(total / safeLimit), 1),
      },
    };
  }

  async getAuthorizedDocuments(user, { section, department, search, page = 1, limit = 20 } = {}) {
    if (user.role === 'student') {
      const err = new Error('Original source documents are restricted to authorized administrators and faculty');
      err.statusCode = 403;
      throw err;
    }

    const accessibleKBs = await this.getAuthorizedKnowledgeBases(user);
    const kbIds = accessibleKBs.map((kb) => kb._id);

    if (kbIds.length === 0) {
      return {
        items: [],
        pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
      };
    }

    const allowedStatuses = user.role === 'admin' ? ['READY', 'IN_REVIEW', 'PUBLISHED'] : ['PUBLISHED'];
    const andConditions = [
      { status: { $in: allowedStatuses } },
      { knowledgeBase: { $in: kbIds } },
    ];

    if (department && department !== 'All') {
      andConditions.push({ department });
    }

    if (section) {
      const sectionMatcher = this.buildSectionDocumentMatcher(section);
      if (sectionMatcher) {
        andConditions.push(sectionMatcher);
      }
    }

    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      andConditions.push({
        $or: [{ title: rx }, { originalFilename: rx }, { summary: rx }, { department: rx }],
      });
    }

    const filter = { $and: andConditions };
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [docs, total] = await Promise.all([
      Document.find(filter)
        .select('title originalFilename mimeType fileSizeBytes department status currentVersion summary faqList extractedTextMetadata knowledgeBase createdAt updatedAt')
        .populate('knowledgeBase', 'name slug department')
        .sort({ updatedAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      Document.countDocuments(filter),
    ]);

    return {
      items: docs.map((d) => this.sanitizeStudentDocument(d)),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(Math.ceil(total / safeLimit), 1),
      },
    };
  }

  async getAuthorizedDocumentDetail(documentId, user) {
    if (user.role === 'student') {
      const err = new Error('Original source documents are restricted to authorized administrators and faculty');
      err.statusCode = 403;
      throw err;
    }

    const doc = await Document.findById(documentId)
      .select('title originalFilename mimeType fileSizeBytes department status currentVersion summary faqList extractedTextMetadata knowledgeBase createdAt updatedAt')
      .populate('knowledgeBase', 'name slug department status allowedRoles')
      .lean();

    if (!doc) {
      const err = new Error('Document not found');
      err.statusCode = 404;
      throw err;
    }

    if (user.role !== 'admin') {
      const kb = doc.knowledgeBase;
      if (!kb || kb.status !== 'active') {
        const err = new Error('Document is not available');
        err.statusCode = 403;
        throw err;
      }
      if (!Array.isArray(kb.allowedRoles) || !kb.allowedRoles.includes(user.role)) {
        const err = new Error('You are not authorized to access this document');
        err.statusCode = 403;
        throw err;
      }
      if (!['READY', 'IN_REVIEW', 'PUBLISHED'].includes(doc.status)) {
        const err = new Error('Document is not published for access');
        err.statusCode = 403;
        throw err;
      }
    }

    return this.sanitizeStudentDocument(doc);
  }

  async getSectionData(user, section, query = {}) {
    if (user.role === 'student') {
      const entriesResult = await this.getPublishedEntries(user, {
        section,
        category: query.category,
        search: query.search,
        page: query.page,
        limit: query.limit,
      });

      return {
        section,
        entries: entriesResult.items,
        pagination: entriesResult.pagination,
        documents: [],
        knowledgeBases: [],
      };
    }

    const [entriesResult, documentsResult, knowledgeBases] = await Promise.all([
      this.getPublishedEntries(user, {
        section,
        category: query.category,
        search: query.search,
        page: query.page,
        limit: query.limit,
      }),
      this.getAuthorizedDocuments(user, {
        section,
        department: query.department,
        search: query.search,
        page: 1,
        limit: 12,
      }),
      this.getAuthorizedKnowledgeBases(user),
    ]);

    return {
      section,
      entries: entriesResult.items,
      pagination: entriesResult.pagination,
      documents: documentsResult.items,
      knowledgeBases,
    };
  }

  async getDashboardSummary(user) {
    if (user.role === 'student') {
      const [knowledgeBases, recentCirculars, recentAnnouncements, examNotifications] = await Promise.all([
        this.getAuthorizedKnowledgeBases(user),
        this.getPublishedEntries(user, { section: 'circulars', limit: 5 }),
        this.getPublishedEntries(user, { section: 'overview', limit: 3 }),
        this.getPublishedEntries(user, { section: 'examinations', limit: 4 }),
      ]);

      const departments = Array.from(
        new Set(
          knowledgeBases
            .map((kb) => kb.department)
            .filter((d) => d && d !== 'All')
        )
      );

      return {
        stats: {
          portalSectionCount: PORTAL_SECTIONS.length,
          departmentCount: departments.length,
          activeCircularCount: recentCirculars.pagination.total,
          examNotificationCount: examNotifications.pagination.total,
        },
        knowledgeBases: [],
        recentDocuments: [],
        recentCirculars: recentCirculars.items,
        recentAnnouncements: recentAnnouncements.items,
        examNotifications: examNotifications.items,
      };
    }

    const [
      knowledgeBases,
      recentDocuments,
      recentCirculars,
      recentAnnouncements,
      examNotifications,
    ] = await Promise.all([
      this.getAuthorizedKnowledgeBases(user),
      this.getAuthorizedDocuments(user, { limit: 6 }),
      this.getPublishedEntries(user, { section: 'circulars', limit: 5 }),
      this.getPublishedEntries(user, { section: 'overview', limit: 3 }),
      this.getPublishedEntries(user, { section: 'examinations', limit: 4 }),
    ]);

    const departments = Array.from(
      new Set(
        knowledgeBases
          .map((kb) => kb.department)
          .filter((d) => d && d !== 'All')
      )
    );

    return {
      stats: {
        knowledgeBaseCount: knowledgeBases.length,
        publishedDocumentCount: recentDocuments.pagination.total,
        departmentCount: departments.length,
        activeCircularCount: recentCirculars.pagination.total,
      },
      knowledgeBases: knowledgeBases.slice(0, 6),
      recentDocuments: recentDocuments.items,
      recentCirculars: recentCirculars.items,
      recentAnnouncements: recentAnnouncements.items,
      examNotifications: examNotifications.items,
    };
  }
}

module.exports = new PortalService();
module.exports.PortalService = PortalService;
