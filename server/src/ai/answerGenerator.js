const providerFactory = require('./providerFactory');
const citationValidator = require('../rag/citationValidator');

class AnswerGenerator {
  async generateGroundedAnswer({
    systemPrompt,
    userPrompt,
    sourceReferences = [],
    isSufficient,
    stripCitationsForClient = false,
    onChunk,
    options = {},
  }) {
    // 1. If retrieval evidence is insufficient, strictly return the standardized unavailable message
    if (!isSufficient) {
      const unavailableMessage =
        "I couldn't find reliable information about that in the available college documents. Please check with the relevant department office or try rephrasing your question with specific college terms.";
      if (onChunk) {
        onChunk(unavailableMessage);
      }
      return {
        content: unavailableMessage,
        answerStatus: 'UNAVAILABLE',
        provider: 'system_grounding_filter',
        model: 'heuristic_rejection',
        tokensUsed: 0,
        providerError: null,
      };
    }

    const provider = providerFactory.getProvider();
    let providerError = null;
    let emittedTokens = 0;

    const trackedOnChunk = onChunk
      ? (chunk) => {
          if (chunk) emittedTokens += 1;
          onChunk(chunk);
        }
      : null;

    const streamFilter = trackedOnChunk
      ? citationValidator.createStreamFilter(sourceReferences, trackedOnChunk, { stripCitationsForClient })
      : null;

    if (provider) {
      try {
        if (streamFilter) {
          const streamResult = await provider.generateStream(
            systemPrompt,
            userPrompt,
            (delta) => streamFilter.push(delta),
            options
          );
          streamFilter.flush();
          if (streamResult && streamResult.content && streamResult.content.trim()) {
            return {
              content: streamResult.content,
              answerStatus: 'GROUNDED',
              provider: streamResult.provider,
              model: streamResult.model,
              tokensUsed: 0,
              providerError: null,
            };
          }
        } else {
          const result = await provider.generateAnswer(systemPrompt, userPrompt, options);
          if (result && result.content && result.content.trim()) {
            return {
              content: result.content,
              answerStatus: 'GROUNDED',
              provider: result.provider,
              model: result.model,
              tokensUsed: result.tokensUsed,
              providerError: null,
            };
          }
        }
      } catch (err) {
        if (err.name === 'AbortError' || options.signal?.aborted) {
          throw err;
        }
        providerError = err.message || 'LLM provider error';
        console.warn(`[AnswerGenerator] Cloud LLM error: ${providerError}`);

        // Never append fallback synthesis onto an already-started partial stream
        if (emittedTokens > 0) {
          const streamInterruptedErr = new Error(`Stream interrupted after partial output: ${providerError}`);
          streamInterruptedErr.statusCode = 502;
          throw streamInterruptedErr;
        }
      }
    }

    // Fallback when no cloud LLM is configured or before any token was streamed
    const fallbackAnswer = this.synthesizeFromContext(userPrompt, sourceReferences, { stripCitationsForClient });
    if (trackedOnChunk) {
      trackedOnChunk(
        stripCitationsForClient ? citationValidator.stripInlineCitations(fallbackAnswer) : fallbackAnswer
      );
    }
    return {
      content: fallbackAnswer,
      answerStatus: 'GROUNDED',
      provider: 'campusiq_grounded_synthesizer',
      model: 'deterministic_rag_extractor',
      tokensUsed: 0,
      providerError,
    };
  }

  synthesizeFromContext(userPrompt, sourceReferences = [], { stripCitationsForClient = false } = {}) {
    if (Array.isArray(sourceReferences) && sourceReferences.length > 0) {
      const topRefs = sourceReferences.slice(0, 3);
      if (stripCitationsForClient) {
        const cleanLines = topRefs
          .map((ref) => (ref.snippet || ref.highlightPassage || '').trim())
          .filter(Boolean)
          .map((excerpt) => `- ${excerpt}`);
        if (cleanLines.length > 0) {
          return `Based on the available college information:\n\n${cleanLines.join('\n\n')}`;
        }
      }
      const lines = topRefs.map((ref, idx) => {
        const sourceNum = ref.sourceNumber || idx + 1;
        const excerpt = ref.snippet || ref.highlightPassage || '';
        return `- **${ref.documentTitle}** (Page ${ref.pageRange || ref.pageNumber || 1}): ${excerpt} [Source ${sourceNum}]`;
      });
      return `### Verified Information from College Knowledge Base\n\n${lines.join('\n\n')}`;
    }

    const lines = userPrompt.split('\n').filter(Boolean);
    const docPassages = [];
    let collecting = false;

    for (const line of lines) {
      if (line.startsWith('VERIFIED COLLEGE KNOWLEDGE BASE DOCUMENTS')) {
        collecting = true;
        continue;
      }
      if (line.startsWith('Student Question:')) {
        break;
      }
      if (collecting && !line.startsWith('---') && line.trim()) {
        docPassages.push(line.trim());
      }
    }

    if (docPassages.length === 0) {
      return "I couldn't find reliable information about that in the available college documents.";
    }

    const bullets = docPassages.filter((p) => !p.startsWith('[Source')).slice(0, 3);
    return `### Verified Information from College Knowledge Base\n\n${bullets.join('\n\n')}`.trim();
  }
}

module.exports = new AnswerGenerator();
module.exports.AnswerGenerator = AnswerGenerator;
