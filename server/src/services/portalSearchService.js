const mongoose = require('mongoose');
const PortalEntry = require('../models/PortalEntry');
const { tokenizeQuery, escapeRegex } = require('../rag/keywordSearchService');

function formatMetadataLines(metadata = {}) {
  if (!metadata || typeof metadata !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(metadata)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length > 0) parts.push(`${k}: ${v.join(', ')}`);
    } else if (typeof v === 'object') {
      parts.push(`${k}: ${JSON.stringify(v)}`);
    } else {
      parts.push(`${k}: ${v}`);
    }
  }
  return parts.join('\n');
}

class PortalSearchService {
  async searchPublishedEntries(query, user = null, { department = 'All', limit = 6, forceQuery = false } = {}) {
    if (!query || typeof query !== 'string') return [];

    // Guard unit tests where Mongoose is disconnected and no stubbed DB model is active
    if (!forceQuery && mongoose.connection.readyState !== 1) {
      return [];
    }

    const terms = tokenizeQuery(query);
    if (terms.length === 0) return [];

    const role = user?.role || 'student';
    const filter = { status: 'PUBLISHED' };
    if (role !== 'admin') {
      filter.allowedRoles = role;
    }
    if (department && department !== 'All') {
      filter.department = department;
    }

    const entries = await PortalEntry.find(filter)
      .select('section category title summary content department priority metadata publishedAt updatedAt')
      .sort({ priority: -1, publishedAt: -1 })
      .limit(100)
      .lean();

    if (!entries || entries.length === 0) return [];

    const scored = [];
    for (const entry of entries) {
      const metaText = formatMetadataLines(entry.metadata);
      const combinedText = [
        entry.title,
        entry.section,
        entry.category,
        entry.department,
        entry.summary,
        entry.content,
        metaText,
      ]
        .filter(Boolean)
        .join('\n');

      const lower = combinedText.toLowerCase();
      let matchedTerms = 0;
      let totalHits = 0;

      for (const term of terms) {
        const rx = new RegExp(`\\b${escapeRegex(term)}\\b`, 'gi');
        const matches = lower.match(rx);
        if (matches && matches.length > 0) {
          matchedTerms += 1;
          totalHits += Math.min(matches.length, 3);
        }
      }

      if (matchedTerms === 0) continue;

      const coverage = matchedTerms / terms.length;
      const density = totalHits / (terms.length * 2);
      const relevanceScore = Number(Math.min(0.75 * coverage + 0.25 * Math.min(density, 1), 1).toFixed(4));

      scored.push({
        _id: `portal_${entry._id.toString()}`,
        document: {
          _id: entry._id,
          title: entry.title,
          status: 'PUBLISHED',
        },
        knowledgeBase: {
          name: 'Official College Portal',
          slug: entry.section,
        },
        versionNumber: 1,
        department: entry.department || 'General',
        text: `${entry.title}${entry.category ? ` (${entry.category})` : ''}\n${entry.summary ? `${entry.summary}\n` : ''}${entry.content ? `${entry.content}\n` : ''}${metaText}`.trim(),
        pageNumber: 1,
        pageRange: '1',
        chunkIndex: 0,
        heading: entry.title,
        metadata: {
          documentTitle: entry.title,
          sourceType: 'portal_entry',
          section: entry.section,
        },
        relevanceScore,
        keywordScore: relevanceScore,
        vectorScore: 0,
        rrfScore: Number((0.35 / (60 + 1)).toFixed(6)),
        matchedIn: ['portal_entry'],
      });
    }

    return scored.sort((a, b) => b.relevanceScore - a.relevanceScore).slice(0, limit);
  }
}

module.exports = new PortalSearchService();
module.exports.PortalSearchService = PortalSearchService;
