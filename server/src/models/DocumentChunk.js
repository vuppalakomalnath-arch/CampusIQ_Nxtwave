const mongoose = require('mongoose');

const documentChunkSchema = new mongoose.Schema(
  {
    document: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    versionNumber: {
      type: Number,
      required: true,
      default: 1,
    },
    knowledgeBase: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'KnowledgeBase',
      required: true,
    },
    department: {
      type: String,
      default: 'General',
    },
    text: {
      type: String,
      required: true,
    },
    // Dense vector embedding representation (canonical 768-d for text-embedding-004)
    embedding: {
      type: [Number],
      default: undefined,
    },
    embeddingDimension: {
      type: Number,
      default: 768,
    },
    embeddingModel: {
      type: String,
      default: 'text-embedding-004',
    },
    embeddingProvider: {
      type: String,
      default: 'gemini',
    },
    isSemanticEmbedding: {
      type: Boolean,
      default: true,
    },
    pageNumber: {
      type: Number,
      default: 1,
    },
    pageRange: {
      type: String,
      default: '1',
    },
    chunkIndex: {
      type: Number,
      required: true,
    },
    heading: {
      type: String,
      default: '',
    },
    metadata: {
      documentTitle: { type: String, default: '' },
      originalFilename: { type: String, default: '' },
      mimeType: { type: String, default: '' },
      sourceUrl: { type: String, default: '' },
      collectionSlug: { type: String, default: '' },
    },
    ingestionRunId: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['STAGED', 'ACTIVE', 'ARCHIVED'],
      default: 'ACTIVE',
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for fast keyword search, collection filtering and version scoping
documentChunkSchema.index({ knowledgeBase: 1, status: 1 });
documentChunkSchema.index({ document: 1, versionNumber: 1 });
documentChunkSchema.index({ text: 'text' });

module.exports = mongoose.model('DocumentChunk', documentChunkSchema);
