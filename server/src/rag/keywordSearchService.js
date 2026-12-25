const DocumentChunk = require('../models/DocumentChunk');

const STOPWORDS = new Set([
  'am', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'he', 'if', 'in', 'is',
  'me', 'my', 'no', 'of', 'on', 'or', 'so', 'to', 'up', 'us', 'we',
  'the', 'and', 'for', 'are', 'was', 'has', 'had', 'not', 'but', 'you',
  'our', 'can', 'did', 'its', 'who', 'why', 'how',
  'what', 'which', 'when', 'where', 'does', 'that', 'this', 'with', 'from',
  'have', 'will', 'been', 'were', 'they', 'their', 'them', 'about', 'into',
]);

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeQuery(query) {
  if (!query || typeof query !== 'string') return [];

  // Preserve uppercase "IT" before lowercasing, since lowercase "it" is a pronoun
  const rawTokens = query
    .replace(/[^\w\s.-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const tokens = [];
  const seen = new Set();

  for (const raw of rawTokens) {
    const cleaned = raw.replace(/^[.-]+|[.-]+$/g, '');
    if (!cleaned) continue;

    const lower = cleaned.toLowerCase();
    const isUppercaseIT = cleaned === 'IT';
    const isNumeric = /^\d+$/.test(lower);

    if (lower.length === 1 && !isNumeric) continue;
    if (lower.length === 2 && !isUppercaseIT && (lower === 'it' || STOPWORDS.has(lower))) {
      continue;
    }
    if (lower.length >= 3 && STOPWORDS.has(lower)) {
      continue;
    }

    if (!seen.has(lower)) {
      seen.add(lower);
      tokens.push(lower);
    }
  }

  return tokens;
}

class KeywordSearchService {
  async searchKeyword(query, filter = {}, limit = 8) {
    if (!query || typeof query !== 'string') return [];

    const terms = tokenizeQuery(query);
    const queryFilter = { status: 'ACTIVE' };
    if (filter.knowledgeBaseIds && filter.knowledgeBaseIds.length > 0) {
      queryFilter.knowledgeBase = { $in: filter.knowledgeBaseIds };
    }
    if (filter.department && filter.department !== 'All') {
      const allowedDepts = Array.from(new Set([filter.department, 'General', 'All']));
      const globalKBIds = Array.isArray(filter.globalKnowledgeBaseIds) ? filter.globalKnowledgeBaseIds : [];
      if (globalKBIds.length > 0) {
        queryFilter.$or = [
          { department: { $in: allowedDepts } },
          { knowledgeBase: { $in: globalKBIds } },
        ];
      } else {
        queryFilter.department = { $in: allowedDepts };
      }
    }

    const resultMap = new Map();

    // 1. Try MongoDB $text search when terms are longer / indexed
    try {
      const textResults = await DocumentChunk.find(
        { ...queryFilter, $text: { $search: query } },
        { score: { $meta: 'textScore' } }
      )
        .sort({ score: { $meta: 'textScore' } })
        .limit(limit)
        .populate('document', 'title originalFilename status activeIngestionRunId')
        .populate('knowledgeBase', 'name slug status')
        .lean();

      if (textResults && textResults.length > 0) {
        const maxScore = Math.max(...textResults.map((r) => r.score || 1), 1);
        for (const r of textResults) {
          if (r.document && typeof r.document === 'object') {
            if (['UPLOADED', 'PROCESSING', 'ARCHIVED', 'FAILED'].includes(r.document.status)) continue;
            if (Array.isArray(filter.allowedDocumentStatuses) && r.document.status && !filter.allowedDocumentStatuses.includes(r.document.status)) {
              continue;
            }
            if ((filter.requirePublished || filter.userRole === 'student') && r.document.status !== 'PUBLISHED') {
              continue;
            }
            if (r.document.activeIngestionRunId && r.ingestionRunId && r.ingestionRunId !== r.document.activeIngestionRunId) continue;
          }
          if (r.knowledgeBase && typeof r.knowledgeBase === 'object' && r.knowledgeBase.status && r.knowledgeBase.status !== 'active') {
            continue;
          }
          resultMap.set(r._id.toString(), {
            ...r,
            pageRange: r.pageRange || String(r.pageNumber || 1),
            score: Math.min(Math.max((r.score || 0) / maxScore, 0), 1),
          });
        }
      }
    } catch (err) {
      // Fall through to safe regex fallback (e.g., if text index unavailable)
    }

    // 2. Safe escaped regex scoring (ensures exact tokens/short acronyms & phrases combine with $text relevance)
    if (terms.length > 0) {
      const regexList = terms.map((t) => {
        const stem = t.length > 4 && t.endsWith('s') ? t.slice(0, -1) : t;
        return new RegExp(`\\b${escapeRegex(stem)}s?\\b`, 'i');
      });
      const regexQueryFilter = { ...queryFilter };
      const textOrClause = [{ text: { $in: regexList } }, { heading: { $in: regexList } }];
      if (regexQueryFilter.$or) {
        regexQueryFilter.$and = [{ $or: regexQueryFilter.$or }, { $or: textOrClause }];
        delete regexQueryFilter.$or;
      } else {
        regexQueryFilter.$or = textOrClause;
      }

      const chunks = await DocumentChunk.find(regexQueryFilter)
        .limit(limit * 6)
        .populate('document', 'title originalFilename status activeIngestionRunId')
        .populate('knowledgeBase', 'name slug status')
        .lean();

      for (const chunk of chunks) {
        if (chunk.document && typeof chunk.document === 'object') {
          if (['UPLOADED', 'PROCESSING', 'ARCHIVED', 'FAILED'].includes(chunk.document.status)) continue;
          if (Array.isArray(filter.allowedDocumentStatuses) && chunk.document.status && !filter.allowedDocumentStatuses.includes(chunk.document.status)) {
            continue;
          }
          if ((filter.requirePublished || filter.userRole === 'student') && chunk.document.status !== 'PUBLISHED') {
            continue;
          }
          if (chunk.document.activeIngestionRunId && chunk.ingestionRunId && chunk.ingestionRunId !== chunk.document.activeIngestionRunId) continue;
        }
        if (chunk.knowledgeBase && typeof chunk.knowledgeBase === 'object' && chunk.knowledgeBase.status && chunk.knowledgeBase.status !== 'active') {
          continue;
        }

        const id = chunk._id.toString();
        const combined = `${chunk.text || ''} ${chunk.heading || ''}`.toLowerCase();
        const combinedClean = combined.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ');

        let matchedTerms = 0;
        let totalHits = 0;
        for (const term of terms) {
          const stem = term.length > 4 && term.endsWith('s') ? term.slice(0, -1) : term;
          const regex = new RegExp(`\\b${escapeRegex(stem)}s?\\b`, 'gi');
          const matches = combined.match(regex);
          if (matches && matches.length > 0) {
            matchedTerms += 1;
            totalHits += Math.min(matches.length, 3);
          }
        }

        if (matchedTerms === 0) continue;

        let bigramMatches = 0;
        for (let i = 0; i < terms.length - 1; i++) {
          const bigram = `${terms[i]} ${terms[i + 1]}`;
          if (combinedClean.includes(bigram)) {
            bigramMatches += 1;
          }
        }
        const phraseBoost = terms.length > 1 && bigramMatches > 0 ? Math.min((bigramMatches / (terms.length - 1)) * 0.25, 0.25) : 0;

        const coverage = matchedTerms / terms.length;
        const density = totalHits / (terms.length * 2);
        const regexScore = Math.min(0.7 * coverage + 0.3 * Math.min(density, 1) + phraseBoost, 1);

        if (resultMap.has(id)) {
          const existing = resultMap.get(id);
          existing.score = Math.max(existing.score, regexScore);
        } else {
          resultMap.set(id, {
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
            score: regexScore,
          });
        }
      }
    }

    return Array.from(resultMap.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

module.exports = new KeywordSearchService();
module.exports.KeywordSearchService = KeywordSearchService;
module.exports.tokenizeQuery = tokenizeQuery;
module.exports.escapeRegex = escapeRegex;
