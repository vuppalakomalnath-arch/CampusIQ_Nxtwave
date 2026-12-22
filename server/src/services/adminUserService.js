const User = require('../models/User');
const auditService = require('./auditService');

const ALLOWED_ROLES = ['student', 'faculty', 'admin'];

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeUser(u) {
  if (!u) return null;
  const obj = typeof u.toObject === 'function' ? u.toObject() : { ...u };
  delete obj.password;
  return obj;
}

class AdminUserService {
  async listUsers({ role, status, search, page = 1, limit = 30 } = {}) {
    const filter = {};
    if (role && role !== 'All') filter.role = role;
    if (status === 'active') filter.isActive = { $ne: false };
    if (status === 'inactive') filter.isActive = false;
    if (search && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { department: rx }];
    }

    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
    const safePage = Math.max(parseInt(page, 10) || 1, 1);
    const skip = (safePage - 1) * safeLimit;

    const [items, total] = await Promise.all([
      User.find(filter)
        .select('-password')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit)
        .lean(),
      User.countDocuments(filter),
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

  async provisionUser({ name, email, password, role, department }, actor) {
    if (!ALLOWED_ROLES.includes(role)) {
      const err = new Error(`Invalid role. Allowed roles: ${ALLOWED_ROLES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      const err = new Error('A user with this email already exists');
      err.statusCode = 400;
      throw err;
    }

    const created = await User.create({
      name: String(name).trim(),
      email: normalizedEmail,
      password,
      role,
      department: department || 'General',
      isActive: true,
      createdByAdmin: actor?._id || null,
    });

    await auditService.logAction({
      entityType: 'User',
      entityId: created._id,
      entityTitle: `${created.name} (${created.email})`,
      action: 'USER_PROVISIONED',
      fromStatus: null,
      toStatus: created.role,
      actor,
      details: { role: created.role, department: created.department },
    });

    return sanitizeUser(created);
  }

  async updateUserRole(targetUserId, newRole, actor) {
    if (!ALLOWED_ROLES.includes(newRole)) {
      const err = new Error(`Invalid role. Allowed roles: ${ALLOWED_ROLES.join(', ')}`);
      err.statusCode = 400;
      throw err;
    }

    if (actor?._id && String(actor._id) === String(targetUserId) && newRole !== 'admin') {
      const err = new Error('Administrators cannot demote their own active account');
      err.statusCode = 400;
      throw err;
    }

    const target = await User.findById(targetUserId).select('-password');
    if (!target) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const prevRole = target.role;
    target.role = newRole;
    await target.save();

    await auditService.logAction({
      entityType: 'User',
      entityId: target._id,
      entityTitle: `${target.name} (${target.email})`,
      action: 'ROLE_UPDATED',
      fromStatus: prevRole,
      toStatus: newRole,
      actor,
      details: { email: target.email, fromRole: prevRole, toRole: newRole },
    });

    return sanitizeUser(target);
  }

  async updateUserStatus(targetUserId, isActive, actor) {
    if (typeof isActive !== 'boolean') {
      const err = new Error('isActive boolean value is required');
      err.statusCode = 400;
      throw err;
    }

    if (actor?._id && String(actor._id) === String(targetUserId) && !isActive) {
      const err = new Error('Administrators cannot deactivate their own active account');
      err.statusCode = 400;
      throw err;
    }

    const target = await User.findById(targetUserId).select('-password');
    if (!target) {
      const err = new Error('User not found');
      err.statusCode = 404;
      throw err;
    }

    const prevStatus = target.isActive === false ? 'inactive' : 'active';
    target.isActive = isActive;
    await target.save();

    await auditService.logAction({
      entityType: 'User',
      entityId: target._id,
      entityTitle: `${target.name} (${target.email})`,
      action: 'STATUS_UPDATED',
      fromStatus: prevStatus,
      toStatus: isActive ? 'active' : 'inactive',
      actor,
      details: { email: target.email, isActive },
    });

    return sanitizeUser(target);
  }
}

module.exports = new AdminUserService();
module.exports.AdminUserService = AdminUserService;
