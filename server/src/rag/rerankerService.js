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
    // Process curated PortalEntry items first so duplicate raw PDF chunks yield to structured portal facts
    const ordered = [...candidates].sort((a, b) => {
      const aIsPortal = a.metadata?.sourceType === 'portal_entry' ? 1 : 0;
      const bIsPortal = b.metadata?.sourceType === 'portal_entry' ? 1 : 0;
      if (aIsPortal !== bIsPortal) return bIsPortal - aIsPortal;
      return (b.relevanceScore || 0) - (a.relevanceScore || 0);
    });

    const unique = [];
    const seenKeys = new Set();

    for (const cand of ordered) {
      const docId = cand.document?._id?.toString() || cand.document?.toString() || 'unknown';
      const key = `${docId}:v${cand.versionNumber || 1}:p${cand.pageNumber || 1}:c${cand.chunkIndex ?? 0}`;
      if (seenKeys.has(key)) continue;

      const candTokens = new Set(tokenizeQuery(cand.text || ''));
      const isNearDuplicate = unique.some((existing) => {
        const jacc = this.jaccardSimilarity(existing.text || '', cand.text || '');
        if (jacc >= 0.85) return true;

        // Cross-source deduplication (PortalEntry vs DocumentChunk) via containment overlap
        if (existing.metadata?.sourceType !== cand.metadata?.sourceType && candTokens.size > 0) {
          const exTokens = new Set(tokenizeQuery(existing.text || ''));
          if (exTokens.size > 0) {
            let overlap = 0;
            for (const t of candTokens) {
              if (exTokens.has(t)) overlap += 1;
            }
            const containment = overlap / Math.min(candTokens.size, exTokens.size);
            if (containment >= 0.72) return true;
          }
        }
        return false;
      });
      if (isNearDuplicate) continue;

      seenKeys.add(key);
      unique.push(cand);
    }

    return unique;
  }

  rerank(query, candidates, topK = 6, options = {}) {
    if (!candidates || candidates.length === 0) return [];

    const queryTokens = tokenizeQuery(query);
    const normalizedPhrase = (query || '').toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const tokenBigrams = [];
    for (let i = 0; i < queryTokens.length - 1; i++) {
      tokenBigrams.push(`${queryTokens[i]} ${queryTokens[i + 1]}`);
    }
    const preferredDepartment = options.preferredDepartment || 'All';
    const deduplicated = this.deduplicateCandidates(candidates);

    const scored = deduplicated.map((cand) => {
      const textLower = (cand.text || '').toLowerCase();
      const textClean = textLower.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ');
      const headingLower = (cand.heading || '').toLowerCase();
      const titleLower = (cand.metadata?.documentTitle || cand.document?.title || '').toLowerCase();

      let bodyHits = 0;
      let headingHits = 0;

      for (const token of queryTokens) {
        const stem = token.length > 4 && token.endsWith('s') ? token.slice(0, -1) : token;
        const wordRegex = new RegExp(`\\b${escapeRegex(stem)}s?\\b`, 'i');
        if (wordRegex.test(textLower)) bodyHits += 1;
        if (wordRegex.test(headingLower) || wordRegex.test(titleLower)) headingHits += 1;
      }

      let bigramHits = 0;
      for (const bigram of tokenBigrams) {
        if (textClean.includes(bigram) || headingLower.includes(bigram) || titleLower.includes(bigram)) {
          bigramHits += 1;
        }
      }

      const tokenCount = Math.max(queryTokens.length, 1);
      const bodyCoverage = bodyHits / tokenCount;
      const headingCoverage = headingHits / tokenCount;
      const bigramBoost = tokenBigrams.length > 0 ? Math.min(bigramHits / tokenBigrams.length, 1) * 0.18 : 0;
      const exactPhraseBonus =
        normalizedPhrase.length >= 8 && textLower.includes(normalizedPhrase) ? 0.12 : bigramBoost;
      const deptBoost =
        preferredDepartment !== 'All' && cand.department === preferredDepartment ? 0.06 : 0;

      const baseScore = cand.relevanceScore || 0;
      const lexicalBoost = 0.15 * headingCoverage + 0.10 * bodyCoverage + exactPhraseBonus + deptBoost;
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
