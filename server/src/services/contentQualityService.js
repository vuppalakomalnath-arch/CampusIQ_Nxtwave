const { tokenizeQuery } = require('../rag/keywordSearchService');

function normalizeText(value = '') {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSimilarity(a = '', b = '') {
  const setA = new Set(tokenizeQuery(a));
  const setB = new Set(tokenizeQuery(b));
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

const SECTION_RECOMMENDED_META = {
  overview: ['collegeName', 'address'],
  departments: ['courses'],
  circulars: ['circularDate'],
  examinations: ['examName', 'examDate'],
  hostel: ['rules', 'timings', 'wardenContact'],
  transport: ['routeNumber', 'stops'],
  library: ['hours', 'rules'],
  facilities: ['location', 'availableFacilities'],
  contacts: ['office', 'phone', 'email'],
};

class ContentQualityService {
  detectDuplicate(candidate = {}, existingEntries = []) {
    const normTitle = normalizeText(candidate.title);
    const normRoute = normalizeText(candidate.metadata?.routeNumber);

    for (const existing of existingEntries) {
      if (candidate._id && String(existing._id) === String(candidate._id)) continue;
      if (existing.status === 'ARCHIVED') continue;

      if (existing.section === candidate.section) {
        if (normRoute && normalizeText(existing.metadata?.routeNumber) === normRoute) {
          return {
            isDuplicate: true,
            matchedEntry: existing,
            reason: `Duplicate transport route number "${candidate.metadata.routeNumber}"`,
          };
        }

        if (normTitle && normalizeText(existing.title) === normTitle) {
          return {
            isDuplicate: true,
            matchedEntry: existing,
            reason: `Exact title match in section "${candidate.section}"`,
          };
        }

        const titleSim = tokenSimilarity(candidate.title, existing.title);
        const bodySim = tokenSimilarity(
          `${candidate.summary || ''} ${candidate.content || ''}`,
          `${existing.summary || ''} ${existing.content || ''}`
        );

        if (titleSim >= 0.8 || (titleSim >= 0.5 && bodySim >= 0.78)) {
          return {
            isDuplicate: true,
            matchedEntry: existing,
            reason: `High content similarity (${Math.round(Math.max(titleSim, bodySim) * 100)}%) in section "${candidate.section}"`,
          };
        }
      }
    }

    return { isDuplicate: false, matchedEntry: null, reason: null };
  }

  assessSectionQuality(entry = {}) {
    const warnings = [];
    const section = entry.section;
    const meta = entry.metadata || {};

    if (!entry.title || String(entry.title).trim().length < 3) {
      warnings.push('Title is too short or missing.');
    }
    if (!entry.summary && !entry.content) {
      warnings.push('Missing both summary and detailed description.');
    }

    if (section === 'transport') {
      const isOverview = /overview|general|fee|policy/i.test(`${entry.category || ''} ${entry.title || ''}`);
      if (!isOverview && !meta.routeNumber) {
        warnings.push('Route number missing for transport route entry.');
      }
      if (!isOverview && (!Array.isArray(meta.stops) || meta.stops.length === 0)) {
        warnings.push('Stops list missing for transport route entry.');
      }
      if (!meta.contact) {
        warnings.push('Dedicated transport office contact number not provided in source documents.');
      }
    } else if (section === 'hostel') {
      if (!meta.rules) warnings.push('Hostel rules and curfew timings not documented yet.');
      if (!meta.wardenContact) warnings.push('Hostel warden / office contact not documented yet.');
    } else if (section === 'contacts') {
      if (!meta.email && !meta.phone) {
        warnings.push('Both official email and phone are missing.');
      }
    } else if (section === 'departments') {
      if (!Array.isArray(meta.courses) || meta.courses.length === 0) {
        warnings.push('Academic courses list not populated.');
      }
    } else if (section === 'circulars') {
      if (!meta.circularDate) {
        warnings.push('Publication/circular date missing from source document.');
      }
    }

    const recommendedKeys = SECTION_RECOMMENDED_META[section] || [];
    const missingRecommended = recommendedKeys.filter((k) => {
      const v = meta[k];
      return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    });

    return {
      warnings,
      missingRecommended,
      hasWarnings: warnings.length > 0,
    };
  }
}

module.exports = new ContentQualityService();
module.exports.ContentQualityService = ContentQualityService;
module.exports.normalizeText = normalizeText;
module.exports.tokenSimilarity = tokenSimilarity;
