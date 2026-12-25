const DocumentChunk = require('../models/DocumentChunk');
const embeddingService = require('./embeddingService');
const aiConfig = require('../config/ai');
const env = require('../config/env');

class VectorStoreService {
  constructor() {
    this.indexName = env.VECTOR_INDEX_NAME;
    this.canonicalDimension = aiConfig.embeddings.dimension || 768;
  }

  cosineSimilarity(vecA, vecB) {
    if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length !== vecB.length || vecA.length === 0) {
      return 0;
    }
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < vecA.length; i++) {
      dotProduct += vecA[i] * vecB[i];
      normA += vecA[i] * vecA[i];
      normB += vecB[i] * vecB[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  buildAtlasFilter(filter = {}) {
    // Only uses fields declared as "type": "filter" in the documented Atlas index
    const atlasFilter = { status: 'ACTIVE' };
    if (filter.knowledgeBaseIds && filter.knowledgeBaseIds.length > 0) {
      atlasFilter.knowledgeBase = { $in: filter.knowledgeBaseIds };
    }
    return atlasFilter;
  }

  buildDepartmentScope(filter = {}) {
    if (!filter.department || filter.department === 'All') {
      return null;
    }
    const allowedDepts = Array.from(new Set([filter.department, 'General', 'All']));
    const globalKBIds = Array.isArray(filter.globalKnowledgeBaseIds) ? filter.globalKnowledgeBaseIds : [];
    if (globalKBIds.length > 0) {
      return {
        $or: [
          { department: { $in: allowedDepts } },
          { knowledgeBase: { $in: globalKBIds } },
        ],
      };
    }
    return { department: { $in: allowedDepts } };
  }

  buildBaseFilter(filter = {}) {
    const queryFilter = {
      status: 'ACTIVE',
      isSemanticEmbedding: { $ne: false },
    };
    if (filter.knowledgeBaseIds && filter.knowledgeBaseIds.length > 0) {
      queryFilter.knowledgeBase = { $in: filter.knowledgeBaseIds };
    }
    const deptScope = this.buildDepartmentScope(filter);
    if (deptScope) {
      Object.assign(queryFilter, deptScope);
    }
    return queryFilter;
  }

  isChunkAuthorizedAndCurrent(chunk, filter = {}) {
    if (chunk.isSemanticEmbedding === false) {
      return false;
    }
    if (chunk.document && typeof chunk.document === 'object') {
      if (['UPLOADED', 'PROCESSING', 'ARCHIVED', 'FAILED'].includes(chunk.document.status)) {
        return false;
      }
      if (
        Array.isArray(filter.allowedDocumentStatuses) &&
        chunk.document.status &&
        !filter.allowedDocumentStatuses.includes(chunk.document.status)
      ) {
        return false;
      }
      if (
        (filter.requirePublished || filter.userRole === 'student') &&
        chunk.document.status !== 'PUBLISHED'
      ) {
        return false;
      }
      if (
        chunk.document.activeIngestionRunId &&
        chunk.ingestionRunId &&
        chunk.ingestionRunId !== chunk.document.activeIngestionRunId
      ) {
        return false;
      }
    }
    if (chunk.knowledgeBase && typeof chunk.knowledgeBase === 'object') {
      if (chunk.knowledgeBase.status && chunk.knowledgeBase.status !== 'active') {
        return false;
      }
    }
    return true;
  }

  async searchVector(queryEmbedding, filter = {}, limit = 8) {
    const startTime = Date.now();
    const validation = embeddingService.validateVector(queryEmbedding, this.canonicalDimension);
    if (!validation.valid) {
      throw new Error(`Invalid query embedding vector: ${validation.reason}`);
    }

    const atlasFilter = this.buildAtlasFilter(filter);
    const matchFilter = this.buildBaseFilter(filter);

    // 1. Try MongoDB Atlas $vectorSearch aggregation
    try {
      const postMatch = { isSemanticEmbedding: { $ne: false } };
      const deptScope = this.buildDepartmentScope(filter);
      if (deptScope) {
        Object.assign(postMatch, deptScope);
      }

      const pipeline = [
        {
          $vectorSearch: {
            index: this.indexName,
            path: 'embedding',
            queryVector: queryEmbedding,
            numCandidates: limit * 10,
            limit: limit * 2,
            filter: atlasFilter,
          },
        },
        { $match: postMatch },
        {
          $project: {
            _id: 1,
            document: 1,
            knowledgeBase: 1,
            versionNumber: 1,
            department: 1,
            text: 1,
            pageNumber: 1,
            pageRange: 1,
            chunkIndex: 1,
            heading: 1,
            metadata: 1,
            embeddingDimension: 1,
            isSemanticEmbedding: 1,
            ingestionRunId: 1,
            score: { $meta: 'vectorSearchScore' },
          },
        },
      ];

      const rawResults = await DocumentChunk.aggregate(pipeline);
      if (rawResults && rawResults.length > 0) {
        const populated = await DocumentChunk.populate(rawResults, [
          { path: 'document', select: 'title originalFilename status activeIngestionRunId' },
          { path: 'knowledgeBase', select: 'name slug status' },
        ]);

        return populated
          .filter((r) => this.isChunkAuthorizedAndCurrent(r, filter))
          .slice(0, limit)
          .map((r) => ({
            ...r,
            score: Math.min(Math.max(r.score || 0, 0), 1),
            searchLatencyMs: Date.now() - startTime,
          }));
      }
    } catch (atlasErr) {
      // Atlas Vector Search unavailable on standalone MongoDB or index not yet created; fall through to cosine search
    }

    // 2. Fallback: Exact Cosine Similarity across active semantic chunks with matching dimensions
    const chunks = await DocumentChunk.find(matchFilter)
      .select('+embedding')
      .populate('document', 'title originalFilename status activeIngestionRunId')
      .populate('knowledgeBase', 'name slug status')
      .lean();

    if (!chunks || chunks.length === 0) {
      return [];
    }

    const scoredChunks = [];
    for (const chunk of chunks) {
      if (!this.isChunkAuthorizedAndCurrent(chunk, filter)) {
        continue;
      }

      const chunkVecValid = embeddingService.validateVector(chunk.embedding, this.canonicalDimension);
      if (!chunkVecValid.valid) {
        continue; // Never mix or pad incompatible vectors
      }

      const score = this.cosineSimilarity(queryEmbedding, chunk.embedding);
      scoredChunks.push({
        _id: chunk._id,
        document: chunk.document,
        knowledgeBase: chunk.knowledgeBase,
        versionNumber: chunk.versionNumber,
        department: chunk.department,
        text: chunk.text,
        pageNumber: chunk.pageNumber,
        pageRange: chunk.pageRange || String(chunk.pageNumber || 1),
        chunkIndex: chunk.chunkIndex,
        heading: chunk.heading,
        metadata: chunk.metadata,
        score: Math.min(Math.max(score, 0), 1),
      });
    }

    return scoredChunks.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

module.exports = new VectorStoreService();
module.exports.VectorStoreService = VectorStoreService;
