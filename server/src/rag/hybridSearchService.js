const vectorStoreService = require('./vectorStoreService');
const keywordSearchService = require('./keywordSearchService');
const embeddingService = require('./embeddingService');

class HybridSearchService {
  constructor(options = {}) {
    this.vectorWeight = options.vectorWeight ?? 0.65;
    this.keywordWeight = options.keywordWeight ?? 0.35;
    this.rrfK = options.rrfK ?? 60;
  }

  fuseResults(vectorResults = [], keywordResults = [], options = {}) {
    const k = options.rrfK ?? this.rrfK;
    const vectorWeight = options.vectorWeight ?? this.vectorWeight;
    const keywordWeight = options.keywordWeight ?? this.keywordWeight;
    const semanticActive = options.semanticActive ?? vectorResults.length > 0;
    const limit = options.limit ?? 10;

    const candidateMap = new Map();

    vectorResults.forEach((item, rank) => {
      const id = item._id.toString();
      const rrfContribution = vectorWeight / (k + rank + 1);
      candidateMap.set(id, {
        chunk: item,
        vectorScore: item.score || 0,
        keywordScore: 0,
        rrfScore: rrfContribution,
        matchedIn: ['vector'],
      });
    });

    keywordResults.forEach((item, rank) => {
      const id = item._id.toString();
      const rrfContribution = keywordWeight / (k + rank + 1);
      if (candidateMap.has(id)) {
        const existing = candidateMap.get(id);
        existing.keywordScore = item.score || 0;
        existing.rrfScore += rrfContribution;
        existing.matchedIn.push('keyword');
      } else {
        candidateMap.set(id, {
          chunk: item,
          vectorScore: 0,
          keywordScore: item.score || 0,
          rrfScore: rrfContribution,
          matchedIn: ['keyword'],
        });
      }
    });

    const maxPossibleRrf = semanticActive
      ? (vectorWeight + keywordWeight) / (k + 1)
      : keywordWeight / (k + 1);

    const candidates = Array.from(candidateMap.values())
      .map((entry) => {
        const rrfNormalized = maxPossibleRrf > 0 ? Math.min(entry.rrfScore / maxPossibleRrf, 1) : 0;
        const bestSignal = Math.max(entry.vectorScore, entry.keywordScore);
        // Scale relevance by best underlying match strength so low-signal noise cannot pass thresholds
        const relevanceScore = Number((bestSignal * (0.6 + 0.4 * rrfNormalized)).toFixed(4));

        return {
          ...entry.chunk,
          relevanceScore: Math.min(Math.max(relevanceScore, 0), 1),
          rrfScore: Number(entry.rrfScore.toFixed(6)),
          rrfNormalized: Number(rrfNormalized.toFixed(4)),
          vectorScore: Number((entry.vectorScore || 0).toFixed(4)),
          keywordScore: Number((entry.keywordScore || 0).toFixed(4)),
          matchedIn: entry.matchedIn,
        };
      })
      .sort((a, b) => {
        if (b.rrfScore !== a.rrfScore) {
          return b.rrfScore - a.rrfScore;
        }
        return b.relevanceScore - a.relevanceScore;
      })
      .slice(0, limit);

    return {
      candidates,
      retrievedCandidateCount: candidateMap.size,
    };
  }

  async search(query, filter = {}, limit = 10) {
    // 1. Generate query embedding with metadata
    const embStart = Date.now();
    const embResult = await embeddingService.embedText(query);
    const embeddingLatencyMs = Date.now() - embStart;

    let vectorResults = [];
    let keywordResults = [];
    let vectorSearchLatencyMs = 0;
    let keywordSearchLatencyMs = 0;
    let retrievalMethod = 'hybrid_rrf';
    let semanticSearchAvailable = Boolean(embResult.isSemantic && embResult.vector);
    let embeddingFallbackReason = embResult.fallbackReason || null;

    if (semanticSearchAvailable) {
      const vecStart = Date.now();
      const kwStart = Date.now();

      const [vecRes, kwRes] = await Promise.all([
        vectorStoreService
          .searchVector(embResult.vector, filter, limit * 2)
          .then((res) => {
            vectorSearchLatencyMs = Date.now() - vecStart;
            return res;
          })
          .catch((err) => {
            vectorSearchLatencyMs = Date.now() - vecStart;
            semanticSearchAvailable = false;
            embeddingFallbackReason = err.message;
            return [];
          }),
        keywordSearchService.searchKeyword(query, filter, limit * 2).then((res) => {
          keywordSearchLatencyMs = Date.now() - kwStart;
          return res;
        }),
      ]);

      vectorResults = vecRes;
      keywordResults = kwRes;
      if (!semanticSearchAvailable) {
        retrievalMethod = 'keyword_fallback';
      }
    } else {
      // Safe keyword-only fallback when real semantic embeddings are unavailable
      retrievalMethod = 'keyword_fallback';
      const kwStart = Date.now();
      keywordResults = await keywordSearchService.searchKeyword(query, filter, limit * 2);
      keywordSearchLatencyMs = Date.now() - kwStart;
    }

    const fused = this.fuseResults(vectorResults, keywordResults, {
      limit,
      semanticActive: semanticSearchAvailable,
    });

    return {
      ...fused,
      retrievalMethod,
      semanticSearchAvailable,
      embeddingFallbackReason,
      timings: {
        embeddingLatencyMs,
        vectorSearchLatencyMs,
        keywordSearchLatencyMs,
      },
    };
  }
}

module.exports = new HybridSearchService();
module.exports.HybridSearchService = HybridSearchService;
