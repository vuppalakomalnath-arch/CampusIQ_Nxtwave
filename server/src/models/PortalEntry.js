const mongoose = require('mongoose');

const PORTAL_SECTIONS = [
  'overview',
  'departments',
  'circulars',
  'examinations',
  'hostel',
  'transport',
  'library',
  'facilities',
  'contacts',
];

const portalEntrySchema = new mongoose.Schema(
  {
    section: {
      type: String,
      enum: PORTAL_SECTIONS,
      required: true,
    },
    category: {
      type: String,
      default: 'General',
      trim: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
    },
    summary: {
      type: String,
      default: '',
      trim: true,
    },
    content: {
      type: String,
      default: '',
    },
    department: {
      type: String,
      default: 'General',
      trim: true,
    },
    status: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
      default: 'DRAFT',
    },
    allowedRoles: {
      type: [String],
      enum: ['student', 'faculty', 'admin'],
      default: ['student', 'faculty', 'admin'],
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    priority: {
      type: String,
      enum: ['normal', 'important', 'urgent'],
      default: 'normal',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    knowledgeBase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'KnowledgeBase',
      required: false,
    },
    document: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
  },
  {
    timestamps: true,
  }
);

portalEntrySchema.index({ section: 1, status: 1, publishedAt: -1 });
portalEntrySchema.index({ department: 1, status: 1 });

module.exports = mongoose.model('PortalEntry', portalEntrySchema);
module.exports.PORTAL_SECTIONS = PORTAL_SECTIONS;
