const { tokenizeQuery, escapeRegex } = require('./keywordSearchService');

class RerankerService {
  jaccardSimilarity(textA, textB) {
    const setA = new Set(tokenizeQuery(textA));
    const setB = new Set(tokenizeQuery(textB));
    if (setA.size === 0 || setB.size === 0) return 0;

    let intersection = 0;
    for (const token of setA) {
      if (setB.has(token)) intersection += 1;
    }
    const union = setA.size + setB.size - intersection;
    return union > 0 ? intersection / union : 0;
  }

  deduplicateCandidates(candidates) {
    const unique = [];
    const seenKeys = new Set();

    for (const cand of candidates) {
      const docId = cand.document?._id?.toString() || cand.document?.toString() || 'unknown';
      const key = `${docId}:v${cand.versionNumber || 1}:p${cand.pageNumber || 1}:c${cand.chunkIndex ?? 0}`;
      if (seenKeys.has(key)) continue;

      const isNearDuplicate = unique.some(
        (existing) => this.jaccardSimilarity(existing.text || '', cand.text || '') >= 0.85
      );
      if (isNearDuplicate) continue;

      seenKeys.add(key);
      unique.push(cand);
    }

    return unique;
  }

  rerank(query, candidates, topK = 6) {
    if (!candidates || candidates.length === 0) return [];

    const queryTokens = tokenizeQuery(query);
    const normalizedPhrase = (query || '').toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const deduplicated = this.deduplicateCandidates(candidates);

    const scored = deduplicated.map((cand) => {
      const textLower = (cand.text || '').toLowerCase();
      const headingLower = (cand.heading || '').toLowerCase();
      const titleLower = (cand.metadata?.documentTitle || cand.document?.title || '').toLowerCase();

      let bodyHits = 0;
      let headingHits = 0;

      for (const token of queryTokens) {
        const wordRegex = new RegExp(`\\b${escapeRegex(token)}\\b`, 'i');
        if (wordRegex.test(textLower)) bodyHits += 1;
        if (wordRegex.test(headingLower) || wordRegex.test(titleLower)) headingHits += 1;
      }

      const tokenCount = Math.max(queryTokens.length, 1);
      const bodyCoverage = bodyHits / tokenCount;
      const headingCoverage = headingHits / tokenCount;
      const exactPhraseBonus =
        normalizedPhrase.length >= 8 && textLower.includes(normalizedPhrase) ? 0.12 : 0;

      const baseScore = cand.relevanceScore || 0;
      const lexicalBoost = 0.15 * headingCoverage + 0.10 * bodyCoverage + exactPhraseBonus;
      const finalScore = Math.min(Math.max(baseScore * 0.82 + lexicalBoost, 0), 1.0);

      return {
        ...cand,
        relevanceScore: Number(finalScore.toFixed(4)),
      };
    });

    return scored
      .sort((a, b) => b.relevanceScore - a.relevanceScore)
      .slice(0, topK);
  }
}

module.exports = new RerankerService();
module.exports.RerankerService = RerankerService;
