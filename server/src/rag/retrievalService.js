const hybridSearchService = require('./hybridSearchService');
const rerankerService = require('./rerankerService');
const portalSearchService = require('../services/portalSearchService');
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

    const accessibleKBs = await KnowledgeBase.find(allowedKBQuery).select('_id name department type');
    const accessibleKBIds = accessibleKBs.map((kb) => kb._id);
    const globalKnowledgeBaseIds = accessibleKBs
      .filter((kb) => kb.type === 'global')
      .map((kb) => kb._id);

    const allowedDocumentStatuses =
      user?.role === 'admin' ? ['READY', 'IN_REVIEW', 'PUBLISHED'] : ['PUBLISHED'];

    const filter = {
      knowledgeBaseIds: accessibleKBIds,
      globalKnowledgeBaseIds,
      department: options.department || 'All',
      userRole: user?.role || 'student',
      allowedDocumentStatuses,
    };

    // 2. Search both authorized DocumentChunks (when KBs exist) and PUBLISHED PortalEntry items
    const [searchResult, portalCandidates] = await Promise.all([
      accessibleKBIds.length > 0
        ? hybridSearchService.search(query, filter, options.candidateLimit || 24)
        : Promise.resolve({
            candidates: [],
            retrievedCandidateCount: 0,
            retrievalMethod: 'portal_only',
            semanticSearchAvailable: false,
            embeddingFallbackReason: null,
            timings: {
              embeddingLatencyMs: 0,
              vectorSearchLatencyMs: 0,
              keywordSearchLatencyMs: 0,
            },
          }),
      portalSearchService.searchPublishedEntries(query, user, {
        department: options.department || 'All',
        limit: options.portalLimit || 5,
        forceQuery: Boolean(options._forcePortalSearch),
      }),
    ]);

    const combinedCandidates = [...(searchResult.candidates || []), ...(portalCandidates || [])];

    if (combinedCandidates.length === 0) {
      return {
        query,
        chunks: [],
        confidenceScore: 0,
        confidenceCategory: 'Unavailable',
        topRelevanceScore: 0,
        retrievedCandidateCount: searchResult.retrievedCandidateCount || 0,
        selectedChunkCount: 0,
        searchLatencyMs: Date.now() - startTime,
        retrievalMethod: accessibleKBIds.length === 0 ? 'none' : searchResult.retrievalMethod,
        semanticSearchAvailable: Boolean(searchResult.semanticSearchAvailable),
        embeddingFallbackReason: searchResult.embeddingFallbackReason || null,
        timings: {
          embeddingLatencyMs: searchResult.timings?.embeddingLatencyMs || 0,
          vectorSearchLatencyMs: searchResult.timings?.vectorSearchLatencyMs || 0,
          keywordSearchLatencyMs: searchResult.timings?.keywordSearchLatencyMs || 0,
          rerankLatencyMs: 0,
        },
        isSufficient: false,
      };
    }

    // 3. Reranking & deduplication across published documents + published portal entries
    const rerankStart = Date.now();
    const selectedChunks = rerankerService.rerank(
      query,
      combinedCandidates,
      options.topK || env.MAX_RETRIEVED_CHUNKS,
      { preferredDepartment: options.department || 'All' }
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
      retrievedCandidateCount: (searchResult.retrievedCandidateCount || 0) + (portalCandidates?.length || 0),
      selectedChunkCount: isSufficient ? finalChunks.length : 0,
      searchLatencyMs: Date.now() - startTime,
      retrievalMethod:
        portalCandidates?.length > 0 && (searchResult.candidates?.length || 0) === 0
          ? 'portal_published'
          : searchResult.retrievalMethod,
      semanticSearchAvailable: Boolean(searchResult.semanticSearchAvailable),
      embeddingFallbackReason: searchResult.embeddingFallbackReason || null,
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
