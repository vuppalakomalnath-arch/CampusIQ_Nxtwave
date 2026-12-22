const hybridSearchService = require('./hybridSearchService');
const rerankerService = require('./rerankerService');
const KnowledgeBase = require('../models/KnowledgeBase');
const env = require('../config/env');

class RetrievalService {
  async retrieveContext(query, user, options = {}) {
    const startTime = Date.now();

    // 1. Determine authorized active knowledge bases
    const allowedKBQuery = { status: 'active' };
    if (user.role !== 'admin') {
      allowedKBQuery.allowedRoles = user.role;
    }

    if (options.knowledgeBaseIds && options.knowledgeBaseIds.length > 0) {
      allowedKBQuery._id = { $in: options.knowledgeBaseIds };
    }

    const accessibleKBs = await KnowledgeBase.find(allowedKBQuery).select('_id name department');
    const accessibleKBIds = accessibleKBs.map((kb) => kb._id);

    if (accessibleKBIds.length === 0) {
      return {
        query,
        chunks: [],
        confidenceScore: 0,
        confidenceCategory: 'Unavailable',
        topRelevanceScore: 0,
        retrievedCandidateCount: 0,
        selectedChunkCount: 0,
        searchLatencyMs: Date.now() - startTime,
        retrievalMethod: 'none',
        semanticSearchAvailable: false,
        timings: {
          embeddingLatencyMs: 0,
          vectorSearchLatencyMs: 0,
          keywordSearchLatencyMs: 0,
          rerankLatencyMs: 0,
        },
        isSufficient: false,
      };
    }

    const allowedDocumentStatuses =
      user?.role === 'admin' ? ['READY', 'IN_REVIEW', 'PUBLISHED'] : ['PUBLISHED'];

    const filter = {
      knowledgeBaseIds: accessibleKBIds,
      department: options.department || 'All',
      userRole: user?.role || 'student',
      allowedDocumentStatuses,
    };

    // 2. Hybrid search (vector + keyword, or safe keyword fallback)
    const searchResult = await hybridSearchService.search(
      query,
      filter,
      options.candidateLimit || 12
    );

    // 3. Reranking & deduplication
    const rerankStart = Date.now();
    const selectedChunks = rerankerService.rerank(
      query,
      searchResult.candidates,
      options.topK || env.MAX_RETRIEVED_CHUNKS
    );
    const rerankLatencyMs = Date.now() - rerankStart;

    // 4. Filter out clearly irrelevant tail chunks when stronger evidence exists
    const relevantChunks = selectedChunks.filter((c) => c.relevanceScore >= env.SIMILARITY_THRESHOLD_LOW * 0.75);
    const finalChunks = relevantChunks.length > 0 ? relevantChunks : selectedChunks.slice(0, 1);

    const topScore = finalChunks.length > 0 ? finalChunks[0].relevanceScore : 0;
    let confidenceCategory = 'Unavailable';
    let isSufficient = false;

    if (topScore >= env.SIMILARITY_THRESHOLD_HIGH && finalChunks.length >= 1) {
      confidenceCategory = 'High';
      isSufficient = true;
    } else if (topScore >= env.SIMILARITY_THRESHOLD_MED) {
      confidenceCategory = 'Medium';
      isSufficient = true;
    } else if (topScore >= env.SIMILARITY_THRESHOLD_LOW) {
      confidenceCategory = 'Low';
      isSufficient = true;
    } else {
      confidenceCategory = 'Unavailable';
      isSufficient = false;
    }

    return {
      query,
      chunks: isSufficient ? finalChunks : [],
      confidenceScore: topScore,
      confidenceCategory,
      topRelevanceScore: topScore,
      retrievedCandidateCount: searchResult.retrievedCandidateCount,
      selectedChunkCount: isSufficient ? finalChunks.length : 0,
      searchLatencyMs: Date.now() - startTime,
      retrievalMethod: searchResult.retrievalMethod,
      semanticSearchAvailable: searchResult.semanticSearchAvailable,
      embeddingFallbackReason: searchResult.embeddingFallbackReason,
      timings: {
        ...searchResult.timings,
        rerankLatencyMs,
      },
      isSufficient,
    };
  }
}

module.exports = new RetrievalService();
module.exports.RetrievalService = RetrievalService;
