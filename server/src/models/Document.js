const mongoose = require('mongoose');
const { PORTAL_SECTIONS } = require('./PortalEntry');

const documentSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Document title is required'],
      trim: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    originalFilename: {
      type: String,
      required: true,
    },
    storageLocation: {
      type: String,
      required: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    fileSizeBytes: {
      type: Number,
      default: 0,
    },
    knowledgeBase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'KnowledgeBase',
      required: [true, 'Knowledge base reference is required'],
    },
    department: {
      type: String,
      default: 'General',
      trim: true,
    },
    section: {
      type: String,
      enum: ['', ...PORTAL_SECTIONS],
      default: '',
    },
    status: {
      type: String,
      enum: ['UPLOADED', 'PROCESSING', 'READY', 'IN_REVIEW', 'PUBLISHED', 'FAILED', 'ARCHIVED'],
      default: 'UPLOADED',
    },
    currentVersion: {
      type: Number,
      default: 1,
    },
    activeIngestionRunId: {
      type: String,
      default: '',
    },
    ocrStatus: {
      type: String,
      enum: ['NOT_REQUIRED', 'PENDING', 'SUCCESS', 'FAILED'],
      default: 'NOT_REQUIRED',
    },
    extractedTextMetadata: {
      charCount: { type: Number, default: 0 },
      wordCount: { type: Number, default: 0 },
      pageCount: { type: Number, default: 1 },
      language: { type: String, default: 'en' },
    },
    chunkCount: {
      type: Number,
      default: 0,
    },
    summary: {
      type: String,
      default: '',
    },
    faqList: [
      {
        question: String,
        answer: String,
      },
    ],
    processingError: {
      type: String,
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    archivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    restoredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    restoredAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

documentSchema.index({ knowledgeBase: 1, status: 1 });
documentSchema.index({ department: 1 });

module.exports = mongoose.model('Document', documentSchema);
