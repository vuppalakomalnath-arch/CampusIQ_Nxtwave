class ContextBuilder {
  constructor(options = {}) {
    this.maxContextChars = options.maxContextChars || 12000;
    this.maxHistoryTurns = options.maxHistoryTurns || 4;
    this.maxHistoryCharsPerMessage = options.maxHistoryCharsPerMessage || 400;
  }

  buildContextPrompt(query, retrievedChunks, conversationHistory = []) {
    if (!retrievedChunks || retrievedChunks.length === 0) {
      return {
        systemPrompt: this.getSystemInstructions(),
        userPrompt: `Student Question: "${query}"\n\nVERIFIED KNOWLEDGE BASE CONTEXT:\nNo relevant college documents met the retrieval confidence threshold.`,
        sourceReferences: [],
      };
    }

    const sourceReferences = [];
    const contextSections = [];
    let currentChars = 0;

    for (let index = 0; index < retrievedChunks.length; index++) {
      const chunk = retrievedChunks[index];
      const docTitle = chunk.metadata?.documentTitle || chunk.document?.title || 'College Document';
      const originalFilename = chunk.metadata?.originalFilename || chunk.document?.originalFilename || '';
      const department = chunk.department || 'General';
      const pageNumber = Number.isInteger(chunk.pageNumber) && chunk.pageNumber > 0 ? chunk.pageNumber : 1;
      const pageRange = chunk.pageRange || String(pageNumber);
      const sourceLabel = `Source ${index + 1}`;
      const sourceHeader = `[${sourceLabel}: ${docTitle} | Department: ${department} | Page ${pageRange}]`;
      const chunkText = (chunk.text || '').trim();
      const section = `${sourceHeader}\n${chunkText}\n`;

      if (contextSections.length > 0 && currentChars + section.length > this.maxContextChars) {
        break;
      }

      currentChars += section.length;
      contextSections.push(section);

      sourceReferences.push({
        sourceNumber: index + 1,
        documentId: chunk.document?._id || chunk.document,
        documentTitle: docTitle,
        originalFilename,
        collectionName: chunk.knowledgeBase?.name || 'General Collection',
        department,
        versionNumber: chunk.versionNumber || 1,
        pageNumber,
        pageRange,
        chunkIndex: chunk.chunkIndex ?? index,
        relevanceScore: chunk.relevanceScore || 0,
        snippet: chunkText.slice(0, 220) + (chunkText.length > 220 ? '...' : ''),
        highlightPassage: chunkText.slice(0, 150),
      });
    }

    const contextText = contextSections.join('\n---\n\n');

    let historyBlock = '';
    if (Array.isArray(conversationHistory) && conversationHistory.length > 0) {
      // Exclude the current user message if already persisted; keep only prior turns for coreference resolution
      const priorTurns = conversationHistory
        .slice(-this.maxHistoryTurns)
        .filter((msg) => msg && msg.content && msg.answerStatus !== 'ERROR')
        .map((msg) => {
          const speaker = msg.role === 'user' ? 'Student' : 'Assistant';
          const trimmed = String(msg.content).replace(/\s+/g, ' ').slice(0, this.maxHistoryCharsPerMessage);
          return `- ${speaker}: ${trimmed}`;
        });

      if (priorTurns.length > 0) {
        historyBlock =
          `CONVERSATIONAL CONTEXT ONLY (Use ONLY to understand follow-up intent or pronouns. NEVER treat this section as factual evidence or cite it as a source):\n` +
          `${priorTurns.join('\n')}\n\n`;
      }
    }

    const userPrompt =
      `${historyBlock}` +
      `VERIFIED COLLEGE KNOWLEDGE BASE DOCUMENTS (Factual Evidence):\n` +
      `${contextText}\n\n` +
      `Student Question: "${query}"\n\n` +
      `Instructions: Answer strictly using ONLY the VERIFIED COLLEGE KNOWLEDGE BASE DOCUMENTS above. ` +
      `Cite every factual claim inline using [Source N] (e.g., [Source 1] or [Source 1, Page ${sourceReferences[0]?.pageNumber || 1}]). ` +
      `Never invent Source numbers, document names, page numbers, dates, fees, or policies. ` +
      `If different sources conflict or a detail is missing, explicitly state what is confirmed and what is missing or conflicting.`;

    return {
      systemPrompt: this.getSystemInstructions(),
      userPrompt,
      sourceReferences,
    };
  }

  getSystemInstructions() {
    return `You are CampusIQ, an official, strictly grounded AI assistant for our college campus.

STRICT GROUNDING & CITATION RULES:
1. Base ALL factual statements ONLY on the "VERIFIED COLLEGE KNOWLEDGE BASE DOCUMENTS" section.
2. NEVER use prior conversation history as factual evidence. History is solely for resolving follow-up intent (e.g., "what about the fees for that?").
3. Cite supporting facts inline using the exact [Source N] labels provided in the context (e.g., [Source 1]).
4. NEVER fabricate [Source N] indices, document titles, page numbers, deadlines, fees, bus routes, hostel rules, or contact details.
5. If the retrieved documents do not contain enough evidence to answer part or all of the question, explicitly state: "The available college documents do not provide enough information about this." and explain what is missing.
6. If two sources contain conflicting details, state both with their respective [Source N] citations and advise confirming with the relevant college office.
7. Format responses clearly for students using concise markdown, preserving exact dates, figures, rules, and office contacts from the sources.`;
  }
}

module.exports = new ContextBuilder();
module.exports.ContextBuilder = ContextBuilder;
