const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');

class AuditService {
  async logAction({
    entityType,
    entityId = null,
    entityTitle = '',
    action,
    fromStatus = null,
    toStatus = null,
    actor = null,
    details = {},
    _allowDisconnected = false,
  }) {
    try {
      if (!_allowDisconnected && mongoose.connection.readyState !== 1) {
        return null;
      }
      return await AuditLog.create({
        entityType,
        entityId,
        entityTitle: String(entityTitle || '').slice(0, 200),
        action,
        fromStatus,
        toStatus,
        actor: actor?._id || null,
        actorName: actor?.name || 'System',
        actorRole: actor?.role || 'system',
        details,
      });
    } catch (err) {
      // Governance audit failures must not silently crash reads/test mocks, but should be logged safely
      console.warn(`[AuditLog] Skipped logging ${action}: ${err.message}`);
      return null;
    }
  }

  async getAuditHistory({ entityType, entityId, action, page = 1, limit = 30 } = {}) {
    const filter = {};
    if (entityType && entityType !== 'All') filter.entityType = entityType;
    if (entityId) filter.entityId = entityId;
    if (action && action !== 'All') filter.action = action;

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [items, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actor', 'name email role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      AuditLog.countDocuments(filter),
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
}

module.exports = new AuditService();
module.exports.AuditService = AuditService;
