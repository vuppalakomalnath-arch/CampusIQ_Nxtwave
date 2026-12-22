const retrievalService = require('./retrievalService');
const contextBuilder = require('./contextBuilder');
const citationValidator = require('./citationValidator');
const answerGenerator = require('../ai/answerGenerator');
const QueryAnalytics = require('../models/QueryAnalytics');

class RAGPipeline {
  sanitizeProviderError(errMsg) {
    if (!errMsg) return null;
    // Strip any accidental bearer/key substrings before logging/persisting
    return String(errMsg)
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED_KEY]')
      .replace(/sk-[0-9A-Za-z\-_]{16,}/g, '[REDACTED_KEY]')
      .slice(0, 200);
  }

  async executePipeline({ query, user, conversationHistory = [], options = {}, onChunk = null }) {
    const totalStartTime = Date.now();

    // 1. Retrieve relevant context with role-based knowledge-base scoping
    const retrievalResult = await retrievalService.retrieveContext(query, user, options);

    // 2. Build structured grounded prompt (history separated from factual evidence)
    const { systemPrompt, userPrompt, sourceReferences } = contextBuilder.buildContextPrompt(
      query,
      retrievalResult.chunks,
      conversationHistory
    );

    // 3. Generate grounded answer
    const generationStartTime = Date.now();
    const generationResult = await answerGenerator.generateGroundedAnswer({
      systemPrompt,
      userPrompt,
      sourceReferences,
      isSufficient: retrievalResult.isSufficient,
      onChunk,
      options,
    });
    const generationLatencyMs = Date.now() - generationStartTime;

    // 4. Validate citations & source references
    let finalContent = generationResult.content;
    let finalAnswerStatus = generationResult.answerStatus;
    let finalSources = [];
    let citationValidation = {
      passed: true,
      invalidCitations: [],
      pageMismatches: [],
      validCitations: [],
      hasExplicitCitations: false,
    };

    if (generationResult.answerStatus === 'GROUNDED') {
      citationValidation = citationValidator.validateCitations(generationResult.content, sourceReferences);
      if (!citationValidation.passed) {
        finalAnswerStatus = 'UNAVAILABLE';
        finalContent =
          "I couldn't verify the source citations for this response against the available college documents. Please check with the relevant department office.";
        finalSources = [];
      } else {
        finalContent = citationValidation.sanitizedContent;
        finalSources = citationValidation.citedSourceReferences;
      }
    }

    // 5. Build follow-up suggestions
    const suggestedFollowUps = this.buildSuggestedQuestions(
      query,
      retrievalResult.chunks,
      finalAnswerStatus === 'GROUNDED'
    );

    const safeProviderError = this.sanitizeProviderError(generationResult.providerError);

    // 6. Asynchronously record non-sensitive query analytics & retrieval diagnostics
    this.recordAnalytics({
      user: user?._id,
      query,
      knowledgeBasesSearched: options.knowledgeBaseIds || [],
      department: options.department || 'General',
      retrievalLatencyMs: retrievalResult.searchLatencyMs,
      embeddingLatencyMs: retrievalResult.timings?.embeddingLatencyMs || 0,
      vectorSearchLatencyMs: retrievalResult.timings?.vectorSearchLatencyMs || 0,
      keywordSearchLatencyMs: retrievalResult.timings?.keywordSearchLatencyMs || 0,
      rerankLatencyMs: retrievalResult.timings?.rerankLatencyMs || 0,
      generationLatencyMs,
      retrievalMethod: retrievalResult.retrievalMethod || 'hybrid_rrf',
      semanticSearchAvailable: Boolean(retrievalResult.semanticSearchAvailable),
      candidateCount: retrievalResult.retrievedCandidateCount,
      selectedChunkCount: retrievalResult.selectedChunkCount,
      citationValidationFailed: !citationValidation.passed,
      invalidCitationCount:
        (citationValidation.invalidCitations?.length || 0) +
        (citationValidation.pageMismatches?.length || 0),
      providerError: safeProviderError,
      topRelevanceScore: retrievalResult.topRelevanceScore,
      confidenceCategory: retrievalResult.confidenceCategory,
      answerStatus: finalAnswerStatus,
    });

    return {
      answer: finalContent,
      answerStatus: finalAnswerStatus,
      sourceReferences: finalSources,
      retrievalMetadata: {
        retrievalMethod: retrievalResult.retrievalMethod || 'hybrid_rrf',
        semanticSearchAvailable: Boolean(retrievalResult.semanticSearchAvailable),
        retrievedCandidateCount: retrievalResult.retrievedCandidateCount,
        selectedChunkCount: retrievalResult.selectedChunkCount,
        topRelevanceScore: retrievalResult.topRelevanceScore,
        confidenceScore: retrievalResult.confidenceScore,
        confidenceCategory: retrievalResult.confidenceCategory,
        searchLatencyMs: retrievalResult.searchLatencyMs,
        embeddingLatencyMs: retrievalResult.timings?.embeddingLatencyMs || 0,
        vectorSearchLatencyMs: retrievalResult.timings?.vectorSearchLatencyMs || 0,
        keywordSearchLatencyMs: retrievalResult.timings?.keywordSearchLatencyMs || 0,
        rerankLatencyMs: retrievalResult.timings?.rerankLatencyMs || 0,
        generationLatencyMs,
        totalLatencyMs: Date.now() - totalStartTime,
        citationValidationPassed: citationValidation.passed,
      },
      citationDiagnostics: {
        passed: citationValidation.passed,
        validCount: citationValidation.validCitations?.length || 0,
        invalidCount: citationValidation.invalidCitations?.length || 0,
        pageMismatchCount: citationValidation.pageMismatches?.length || 0,
      },
      providerMetadata: {
        provider: generationResult.provider,
        model: generationResult.model,
        tokensUsed: generationResult.tokensUsed,
      },
      suggestedFollowUps,
    };
  }

  buildSuggestedQuestions(query, chunks, isSufficient) {
    if (!isSufficient || !chunks || chunks.length === 0) {
      return [
        'What documents are currently in the knowledge base?',
        'How do I contact the college academic office?',
        'Where can I find the latest examination schedule?',
      ];
    }

    const suggestions = [];
    chunks.slice(0, 3).forEach((chunk) => {
      if (chunk.heading && chunk.heading.length > 5) {
        suggestions.push(`Tell me more about ${chunk.heading}`);
      }
      if (chunk.metadata?.documentTitle) {
        suggestions.push(`What else is covered in ${chunk.metadata.documentTitle}?`);
      }
    });

    return Array.from(new Set(suggestions)).slice(0, 3);
  }

  async recordAnalytics(data) {
    try {
      await QueryAnalytics.create({
        ...data,
        normalizedQuery: data.query ? data.query.toLowerCase().trim() : '',
      });
    } catch (err) {
      console.warn(`[Analytics] Failed to record query event: ${err.message}`);
    }
  }
}

module.exports = new RAGPipeline();
module.exports.RAGPipeline = RAGPipeline;
