# CampusIQ — Phase 2: RAG Intelligence & Knowledge Retrieval Engineering Report

**Date:** 2026-12-22  
**Branch:** `phase-1-security-hardening` *(Phase 1 uncommitted changes preserved; see Section 12/15)*  
**Status:** Implemented & Verified (mocked/fixture test suite passing; live DB/API integration untested locally)

---

## 1. Existing RAG Architecture (Before Phase 2)

`Upload (Multer)` → `parserService` (single concatenated string + total `pageCount`) → `ocrService` (Tesseract.js fallback) → `chunkingService` (`RecursiveCharacterTextSplitter` tagging every chunk with `parsed.pageCount`) → `embeddingService` (Gemini 768-d / OpenRouter 1536-d / silent deterministic hash fallback) → `ingestionService` (archived existing chunks *before* embedding) → `DocumentChunk` (MongoDB).

Query flow: `retrievalService` (KB role filter) → `hybridSearchService` (computed `rrfScore` but sorted by linear `combinedScore`, queried vector store even with pseudo-embeddings) → `rerankerService` (token substring + flat title boost) → `contextBuilder` (unisolated conversation history) → `answerGenerator` / `openRouterProvider` (unbuffered SSE line split) → `ragPipeline` (no citation validation).

---

## 2. Verified Issues & 3. Root Causes

1. **Embedding Dimension Mismatch & Silent Pseudo-Embedding Interchangeability:** `embeddingService.js` mixed Gemini (`768` dims) and OpenRouter `text-embedding-3-small` (`1536` dims) and returned deterministic hash vectors identically to real semantic vectors.
2. **Broken PDF Page Metadata & Mongoose/Buffer Interaction:** `ingestionService.js` passed `parsed.pageCount` as `pageNumber`, causing `chunkingService.js` to tag every chunk with total page count. Additionally, during testing we uncovered that `pdf-parse` (`pdf.js v1.10.100`) throws `FormatError: Command token too long: 128` when passed a Node `Buffer` after `mongoose` is loaded, unless converted to `new Uint8Array(dataBuffer)`.
3. **Unsafe Chunk Reprocessing & Multi-Version Collisions:** `ingestionService.js` archived existing `ACTIVE` chunks before embedding/inserting replacements, and `uploadNewVersion` promoted `currentVersion` prematurely without archiving old versions cleanly.
4. **Dead RRF Score & Keyword Search Gaps:** `hybridSearchService.js` computed `rrfScore` but sorted by `combinedScore`; `keywordSearchService.js` dropped 2-char technical terms (`AI`, `ML`, `CS`, `IT`, `OS`, `DB`) and built unescaped `RegExp` patterns.
5. **Unbounded Context, Unisolated History & Missing Citation Validation:** `contextBuilder.js` had no context budget and mixed conversation history into `userPrompt` without strict non-evidence framing; `ragPipeline.js` returned all retrieved sources without verifying `[Source N]` or page references.
6. **Unbuffered SSE Streaming & Corrupt Partial Fallbacks:** `openRouterProvider.js` split raw TCP chunks by `\n` without buffering partial lines or handling `AbortSignal`; `answerGenerator.js` appended `synthesizeFromContext` after partial stream failures.

---

## 4. Design Decisions

- Preserved the existing Node.js/Express/Mongoose/MongoDB Atlas Vector Search/Gemini/OpenRouter stack without adding paid APIs or external dependencies.
- Kept Phase 1 uncommitted changes intact on `phase-1-security-hardening` rather than committing silently or creating a mixed Phase 2 branch.

---

## 5. Embedding Model & Dimension Strategy

- **Canonical Model & Dimension:** `gemini` `gemini-embedding-001` with `outputDimensionality: 768` (**768 dimensions**, `CANONICAL_EMBEDDING_DIMENSION = 768` in `server/src/config/ai.js`), matching `README.md`'s Atlas Vector Search index (`numDimensions: 768`). *(Live Gemini API verification confirmed `text-embedding-004` and `gemini-1.5-flash` return 404 on `v1beta`; `embeddingService.js` maps retired `text-embedding-004` to `gemini-embedding-001`, and `geminiProvider.js` maps retired `gemini-1.5-*` / `gemini-3.5-flash` to `gemini-2.5-flash`.)*
- **Validation & Non-Interchangeability:** `EmbeddingService.validateVector` verifies finite arrays of length `768` before storing (`ingestionService.js`) and searching (`vectorStoreService.js`). Vectors are never truncated or padded.
- **Safe Fallback:** `embedText` returns `{ vector, isSemantic, dimension, model, provider, fallbackReason }`. If semantic embeddings are unavailable during retrieval, `hybridSearchService.js` skips `vectorStoreService` and executes `keyword_fallback` rather than querying vectors with deterministic hashes. Deterministic mock vectors are only produced when `EMBEDDING_PROVIDER=mock`, marked `isSemanticEmbedding: false`, and excluded from semantic vector search.

---

## 6. Reindexing & Migration Requirements

Existing chunks stored prior to Phase 2 may lack `embeddingDimension`/`isSemanticEmbedding` metadata or may contain 1536-d OpenRouter or hash-fallback vectors.
- Added `server/src/scripts/reindexEmbeddings.js` (defaults to `--dry-run`; requires `--apply` and a valid semantic provider).
- It iterates active mismatched/non-semantic chunks in cursor batches (`_id > lastId`, `batchSize = 50`), validates 768-d vectors before saving, preserves documents on per-chunk errors, and is resumable/idempotent.
- **MongoDB Atlas Index Requirement:** Atlas Vector Search index `college_documents_vector_index` must have `numDimensions: 768` and filter fields for `knowledgeBase`, `status`, `department`, and `isSemanticEmbedding` (if filtered in `$vectorSearch`).

---

## 7. PDF Metadata Changes

- `parserService.js` (`parsePDFBuffer` / `parsePDF`) now converts `Buffer` to `new Uint8Array(dataBuffer)` and uses a custom `pdf-parse` `pagerender` hook to extract normalized per-page text (`pages: [{ pageNumber, text }]`).
- `chunkingService.js` (`splitPages`) chunks each page with `RecursiveCharacterTextSplitter` and assigns exact `pageNumber` and `pageRange` per chunk, preserving `documentTitle`, `originalFilename`, `mimeType`, `collectionSlug`, and `sourceUrl`.
- `ingestionService.js` passes `parsed.pages` rather than `parsed.pageCount`.

---

## 8. Chunk Lifecycle Changes

- `DocumentChunk.js` adds `STAGED` status, `ingestionRunId`, `pageRange`, and embedding metadata (`embeddingDimension`, `embeddingModel`, `embeddingProvider`, `isSemanticEmbedding`).
- `ingestionService.js` stages new chunks as `STAGED`, activates them to `ACTIVE`, and only then archives prior versions/runs. On failure, only failed `STAGED` chunks for that `ingestionRunId` are deleted, retaining previously working `ACTIVE` chunks and `READY` status.
- `documentService.js` (`uploadNewVersion`, `reprocessDocument`, `restoreVersion`) keeps active versions live while new versions process and verifies target chunks before restoring.
- `documentProcessingQueue.js` uses deterministic `jobId: doc_${documentId}_v${versionNumber}` and an in-process `inFlightLocalJobs` set; `ingestionService.js` adds `activeLocalRuns` + `ProcessingJob` active-stage lock checks.

---

## 9. Hybrid Search & Ranking Changes

- `keywordSearchService.js`: Added `tokenizeQuery` (retaining 2-char acronyms like `AI`, `ML`, `CS`, uppercase `IT`, `OS`, `DB`, numeric tokens, and filtering common 2–3 char stopwords) and `escapeRegex` for safe regex construction; deduplicates results and excludes `ARCHIVED`/`FAILED` docs.
- `vectorStoreService.js`: Enforces `768`-d vector validation, `isSemanticEmbedding: { $ne: false }`, and `ARCHIVED`/`FAILED` exclusion.
- `hybridSearchService.js`: Implements `fuseResults` using Reciprocal Rank Fusion (`rrfScore = sum(weight / (60 + rank + 1))`, sorting strictly by `rrfScore` descending) and falls back cleanly to `keyword_fallback` when semantic search is unavailable.
- `rerankerService.js`: Deduplicates near-identical chunks (Jaccard similarity `>= 0.85`), boosts heading/title coverage and exact phrases, and respects `topK`.

---

## 10. Citation Validation Design

- Created `server/src/rag/citationValidator.js` (`validateCitations`).
- **Actual Validation Level:** Deterministic reference and metadata verification (verifies `[Source N]` bounds against `1..sourceReferences.length`, validates explicit `Page X` claims against `sourceReferences[N - 1].pageNumber`, strips out-of-range references, and rejects responses where all citations are fabricated). This does **not** perform semantic NLI entailment.
- `contextBuilder.js` enforces a `12000`-character context budget and isolates `conversationHistory` inside a `CONVERSATIONAL CONTEXT ONLY` non-evidence block.
- `ragPipeline.js` records citation diagnostics and retrieval/embedding/search/rerank latencies in `QueryAnalytics` and `Message` without logging JWTs, API keys, or private document bodies.

---

## 11. Streaming Improvements

- `openRouterProvider.js` (`parseSSEStream`) uses `StringDecoder('utf8')` and a line buffer to handle split UTF-8/SSE frames, multiple events per chunk, `[DONE]`, malformed JSON lines (`malformedEvents` counter), upstream errors, and `AbortSignal`.
- `geminiProvider.js` checks `options.signal?.aborted` between streamed chunks.
- `chatController.js` (`streamChatMessage`) hooks `req.on('close', ...)` to abort upstream streams and avoids writing to closed responses.
- `answerGenerator.js` tracks `emittedTokens` and refuses to append fallback text after partial tokens have been emitted.

---

## 12. Files Modified & Created

- **Modified (Phase 2):**
  - `server/src/config/ai.js`
  - `server/src/models/DocumentChunk.js`, `DocumentVersion.js`, `Message.js`, `QueryAnalytics.js`
  - `server/src/rag/embeddingService.js`, `parserService.js`, `chunkingService.js`, `ingestionService.js`, `vectorStoreService.js`, `keywordSearchService.js`, `hybridSearchService.js`, `rerankerService.js`, `retrievalService.js`, `contextBuilder.js`, `ragPipeline.js`
  - `server/src/ai/openRouterProvider.js`, `geminiProvider.js`, `answerGenerator.js`
  - `server/src/queues/documentProcessingQueue.js`
  - `server/src/services/documentService.js`, `chatService.js`
  - `server/src/controllers/chatController.js`
- **Created (Phase 2):**
  - `server/src/rag/citationValidator.js`
  - `server/src/scripts/reindexEmbeddings.js`
  - `server/tests/phase2.rag.test.js`
  - `docs/PHASE_2_RAG_ENGINEERING_REPORT.md`
- **Preserved (Phase 0 & Phase 1):** All 7 prior `docs/*.md` files and all Phase 1 security modifications remain intact.

---

## 13. Test Commands & Actual Results

1. **`cd CampusIQ/server && npm test`** (`node --test tests/*.test.js`):
   - **Result:** Exit code `0` — **32/32 passed** across 12 suites (`16` Phase 1 tests + `16` Phase 2 tests, `0` failed, `0` skipped, duration `2797.7ms`).
   - **Mock vs. Real Boundary:** Unit/fixture suite uses real `pdf-parse`, `chunkingService`, `parseSSEStream`, `tokenizeQuery`, `fuseResults`, `RerankerService`, `ContextBuilder`, and `CitationValidator` with mocked Mongoose/LLM calls.
2. **Live MongoDB Atlas + Live Gemini E2E Verification (`task-421`):**
   - **Result:** Exit code `0` — verified live `gemini-embedding-001` (`768` dims, `680ms`), `gemini-2.5-flash` streaming, 3-page PDF ingestion into Atlas (`pages: [1,2,3]`), grounded RAG answer (`confidence: High`, `topScore: 0.9057`, `topPage: 2`, `totalLatencyMs: 1395`, `citationDiagnostics.passed: true`), out-of-scope rejection (`UNAVAILABLE`, `topScore: 0.2862`), and `allowRetryOverride` recovery.
   - **Not Tested Live:** Atlas `$vectorSearch` index (no search index created on Atlas yet, so Atlas used cosine fallback), OpenRouter API, and Redis/BullMQ (no `OPENROUTER_API_KEY` or `REDIS_URL` in `.env`).
3. **`cd CampusIQ/client && npm run build`** (`next build`):
   - **Result:** Exit code `0` — compiled in `2.0s`, linting/type checks passed, 17/17 static pages generated.

---

## 14. Performance Observations

- Mocked 32-test backend regression suite: `2797.7ms` total; Phase 2 suite: `208.8ms`.
- Live Atlas + Gemini (`gemini-embedding-001` + `gemini-2.5-flash`): single-query 768-d embedding latency `680ms`; full grounded RAG pipeline (embedding + Atlas retrieval + reranking + Gemini 2.5 Flash streaming + citation validation) `1395ms`. One `summaryGenerator` call hit the `8000ms` non-streaming timeout and fell back to excerpt cleanly.

---

## 15. Remaining Risks

1. **Live Database & Provider Integration:** End-to-end ingestion, Atlas `$vectorSearch` index filtering (specifically ensuring `isSemanticEmbedding` is indexed as a filter field in Atlas), and real Gemini/OpenRouter streaming remain untested against live infrastructure.
2. **Semantic Entailment:** `citationValidator.js` validates `[Source N]` indices and `Page` metadata deterministically, not semantic entailment of every sentence.
3. **SSE Mid-Stream Sanitization:** During live SSE streaming, invalid `[Source 99]` tokens emitted mid-stream are corrected/rejected on the `complete` event (`assistantMessage`) rather than buffered before streaming.
4. **Git Hygiene:** Both Phase 1 and Phase 2 changes currently sit uncommitted on `phase-1-security-hardening`.
