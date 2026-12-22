class CitationValidator {
  /**
   * Validates [Source N] and optional Page references in generated text against retrieved sourceReferences.
   * Note: This performs deterministic reference and metadata verification (IDs, bounds, and page numbers),
   * not semantic NLI entailment.
   */
  validateCitations(answerText, sourceReferences = []) {
    if (!answerText || typeof answerText !== 'string') {
      return {
        passed: false,
        sanitizedContent: '',
        citedSourceReferences: [],
        validCitations: [],
        invalidCitations: [],
        pageMismatches: [],
        hasExplicitCitations: false,
      };
    }

    const totalSources = Array.isArray(sourceReferences) ? sourceReferences.length : 0;
    const validIndices = new Set();
    const validCitations = [];
    const invalidCitations = [];
    const pageMismatches = [];

    // Matches [Source 1], [Source 1, Page 2], [Source 1, 2], [Sources 1, 2]
    const citationBlockRegex = /\[Sources?\s+([^\]]+)\]/gi;

    let sanitizedContent = answerText.replace(citationBlockRegex, (fullMatch, inner) => {
      const pageMatch = inner.match(/page\s+(\d+)/i);
      const explicitPage = pageMatch ? parseInt(pageMatch[1], 10) : null;

      const beforePage = pageMatch ? inner.slice(0, pageMatch.index) : inner;
      const numMatches = beforePage.match(/\d+/g) || [];

      if (numMatches.length === 0) {
        invalidCitations.push({ raw: fullMatch, reason: 'missing_source_index' });
        return '';
      }

      const validTags = [];
      for (const rawNum of numMatches) {
        const idx = parseInt(rawNum, 10);
        if (!Number.isInteger(idx) || idx < 1 || idx > totalSources) {
          invalidCitations.push({ raw: fullMatch, sourceNumber: idx, reason: 'out_of_range_source' });
          continue;
        }

        const ref = sourceReferences[idx - 1];
        if (explicitPage !== null && ref.pageNumber && explicitPage !== ref.pageNumber) {
          pageMismatches.push({
            raw: fullMatch,
            sourceNumber: idx,
            claimedPage: explicitPage,
            actualPage: ref.pageNumber,
          });
          validIndices.add(idx);
          validCitations.push({ sourceNumber: idx, pageNumber: ref.pageNumber, correctedFromPage: explicitPage });
          validTags.push(`[Source ${idx}, Page ${ref.pageNumber}]`);
        } else {
          validIndices.add(idx);
          validCitations.push({ sourceNumber: idx, pageNumber: ref.pageNumber });
          validTags.push(
            explicitPage !== null ? `[Source ${idx}, Page ${explicitPage}]` : `[Source ${idx}]`
          );
        }
      }

      return validTags.join(' ');
    });

    sanitizedContent = sanitizedContent.replace(/ {2,}/g, ' ').replace(/ \./g, '.').trim();

    const hasExplicitCitations = validIndices.size > 0;
    const onlyInvalidCitations = invalidCitations.length > 0 && validIndices.size === 0;

    let citedSourceReferences = [];
    if (hasExplicitCitations) {
      citedSourceReferences = Array.from(validIndices)
        .sort((a, b) => a - b)
        .map((idx) => ({
          ...sourceReferences[idx - 1],
          sourceNumber: sourceReferences[idx - 1]?.sourceNumber || idx,
        }));
    } else if (!onlyInvalidCitations && totalSources > 0) {
      citedSourceReferences = sourceReferences.map((ref, i) => ({
        ...ref,
        sourceNumber: ref?.sourceNumber || i + 1,
      }));
    }

    const passed = totalSources === 0 ? true : !onlyInvalidCitations;

    return {
      passed,
      sanitizedContent,
      citedSourceReferences,
      validCitations,
      invalidCitations,
      pageMismatches,
      hasExplicitCitations,
      uncitedWarning: totalSources > 0 && !hasExplicitCitations && passed,
    };
  }

  /**
   * Buffers incomplete [...] citation markers during SSE streaming so invalid/fabricated
   * [Source N] tags are never emitted as trusted citations, while preserving ordinary text streaming.
   */
  stripInlineCitations(text) {
    if (!text || typeof text !== 'string') return '';
    return text
      .replace(/\s*\[\s*Sources?\s+[^\]]+\]/gi, '')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ ([.,;:!?])/g, '$1')
      .trim();
  }

  createStreamFilter(sourceReferences = [], emitFn, options = {}) {
    const stripCitationsForClient = Boolean(options.stripCitationsForClient);
    let pendingBracket = '';
    let pendingSpaceBeforeBracket = '';
    const MAX_BRACKET_BUFFER = 80;
    const suppressedCitations = [];

    const validateBracketSegment = (segment) => {
      if (!/^\[\s*Sources?\b/i.test(segment)) {
        return segment;
      }
      const res = this.validateCitations(segment, sourceReferences);
      if (res.invalidCitations.length > 0) {
        suppressedCitations.push(...res.invalidCitations);
      }
      if (stripCitationsForClient) {
        return '';
      }
      return res.sanitizedContent;
    };

    const push = (chunk) => {
      if (!chunk || typeof chunk !== 'string') return;

      let text = pendingBracket + chunk;
      pendingBracket = '';

      let out = '';
      let i = 0;

      while (i < text.length) {
        const openIdx = text.indexOf('[', i);
        if (openIdx === -1) {
          out += text.slice(i);
          break;
        }

        // Flush ordinary text before '['; hold horizontal space right before '[' in case a citation gets stripped
        out += text.slice(i, openIdx);
        if (stripCitationsForClient) {
          const spMatch = out.match(/[ \t]+$/);
          if (spMatch) {
            pendingSpaceBeforeBracket += spMatch[0];
            out = out.slice(0, -spMatch[0].length);
          }
        }

        const closeIdx = text.indexOf(']', openIdx);

        if (closeIdx === -1) {
          const remainder = text.slice(openIdx);
          // Flush immediately if clearly not a citation marker (newline or oversized)
          if (remainder.includes('\n') || remainder.length > MAX_BRACKET_BUFFER) {
            out += pendingSpaceBeforeBracket + remainder;
            pendingSpaceBeforeBracket = '';
          } else {
            pendingBracket = remainder;
          }
          break;
        }

        const bracketSegment = text.slice(openIdx, closeIdx + 1);
        const isCitationBracket = /^\[\s*Sources?\b/i.test(bracketSegment);
        const validated = validateBracketSegment(bracketSegment);
        if (stripCitationsForClient && isCitationBracket) {
          pendingSpaceBeforeBracket = '';
        } else {
          out += pendingSpaceBeforeBracket + validated;
          pendingSpaceBeforeBracket = '';
        }
        i = closeIdx + 1;
      }

      if (out && emitFn) {
        emitFn(out);
      }
    };

    const flush = () => {
      if (!pendingBracket) {
        if (pendingSpaceBeforeBracket && emitFn) {
          emitFn(pendingSpaceBeforeBracket);
          pendingSpaceBeforeBracket = '';
        }
        return;
      }
      const tail = pendingBracket;
      pendingBracket = '';
      if (/^\[\s*Sources?\b/i.test(tail)) {
        // Incomplete/unclosed citation marker at EOF is suppressed rather than emitted malformed
        suppressedCitations.push({ raw: tail, reason: 'unclosed_citation_marker' });
        pendingSpaceBeforeBracket = '';
        return;
      }
      const lead = pendingSpaceBeforeBracket;
      pendingSpaceBeforeBracket = '';
      if (emitFn) emitFn(lead + tail);
    };

    return {
      push,
      flush,
      getSuppressedCitations: () => suppressedCitations,
    };
  }
}

module.exports = new CitationValidator();
module.exports.CitationValidator = CitationValidator;
