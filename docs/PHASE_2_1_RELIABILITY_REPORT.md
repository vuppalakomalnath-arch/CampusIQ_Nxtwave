# CampusIQ — Phase 2.1: RAG Reliability Corrections Report

**Date:** 2026-12-22  
**Branch:** `phase-1-security-hardening` *(Phase 1, Phase 2, and Phase 2.1 changes preserved uncommitted)*  
**Status:** Implemented & Verified

---

## 1. Root Causes & Exact Fixes

### A. Atlas Vector-Search Filter Mismatch
- **Root Cause:** `vectorStoreService.js` passed `isSemanticEmbedding: { $ne: false }` and `department` inside `$vectorSearch.filter`, while `README.md`'s Atlas index definition only declared `knowledgeBase` and `status` as `"type": "filter"` fields. In addition, the Atlas `$vectorSearch` pipeline previously returned raw chunks without populating/checking `Document.status` (`ARCHIVED`/`FAILED`), `Document.activeIngestionRunId`, or `KnowledgeBase.status`.
- **Fix (`server/src/rag/vectorStoreService.js`, `README.md`):**
  - Added `buildAtlasFilter` restricting `$vectorSearch.filter` strictly to `{ status: 'ACTIVE', knowledgeBase? }`.
  - Moved `isSemanticEmbedding: { $ne: false }` and `department` into a post-`$vectorSearch` `$match` stage, populated `document` and `knowledgeBase`, and enforced `isChunkAuthorizedAndCurrent` (`ARCHIVED`/`FAILED`, inactive KB, `activeIngestionRunId` generation guard).
  - Updated `README.md` Atlas Search index JSON to include `department` and `isSemanticEmbedding` as optional filter fields alongside `knowledgeBase` and `status`.

### B. Interrupted BullMQ Worker Recovery (CRITICAL)
- **Root Cause:** `ingestionService.js` previously skipped processing if the latest `ProcessingJob` for `(documentId, versionNumber)` had an active stage within a 10-minute window (`STALE_LOCK_MS`), returning `{ success: true, skipped: true }`. When a worker crashed mid-`EMBEDDING` and BullMQ retried 5s later, the retry was skipped and marked complete without indexing.
- **Queue Recovery Design (`DocumentVersion.js`, `ProcessingJob.js`, `documentWorker.js`, `ingestionService.js`):**
  - Added lease fields (`processingLockOwner`, `processingLeaseExpiresAt`) to `DocumentVersion` (which already enforces a unique `{ document, versionNumber }` index) and `lockOwner`/`leaseExpiresAt`/`bullmqJobId` to `ProcessingJob`.
  - `ingestionService.acquireLease` uses atomic `DocumentVersion.findOneAndUpdate` to acquire a 30s renewable lease (`DEFAULT_LEASE_MS = 30000`) only when unlocked, owned by the same `lockOwner`, or expired (`processingLeaseExpiresAt <= now`).
  - A periodic heartbeat renews the lease every ~10s during long operations, and `finally` releases the lease immediately on normal completion or clean error exit.
  - On unclean worker crash (`SIGKILL`), `processingLeaseExpiresAt` expires in 30s and BullMQ's `lockDuration: 30000` / `stalledInterval: 15000` / `maxStalledCount: 2` safely re-queues the job so another worker atomically acquires the expired lease.
  - If a live worker holds an active lease (`processingLeaseExpiresAt > now`), concurrent duplicate workers fail lease acquisition and throw `PROCESSING_LOCKED` (`statusCode: 409`) so BullMQ never treats a skipped retry as successful.

### C. Crash-Safe Chunk Activation & Recovery Design
- **Deployment Inspection:**
  - Local MongoDB (`127.0.0.1:27017`): `standalone` (`setName: false`) — multi-document transactions are unsupported.
  - MongoDB Atlas (`atlas-gdwv6w-shard-0`): `replica set` (`setName: true`) — multi-document transactions are supported.
- **Fix (`Document.js`, `ingestionService.js`, `documentService.js`, `vectorStoreService.js`, `keywordSearchService.js`):**
  - Added `Document.activeIngestionRunId` (`String`, default `''`).
  - **Primary Path (`mongodb_transaction`):** On Replica Sets / Atlas, `activateStagedChunks` runs `STAGED` → `ACTIVE`, old `ACTIVE`/`STAGED` → `ARCHIVED`, and `Document` + `DocumentVersion` updates inside a single `session.withTransaction(...)` (verified live on Atlas: `activationMode: "mongodb_transaction"`).
  - **Standalone Fallback (`generation_pointer_fallback`):** When transactions are unavailable (`IllegalOperation` / standalone), `activateStagedChunks` promotes `STAGED` → `ACTIVE`, immediately updates `Document.activeIngestionRunId = ingestionRunId`, and then archives older chunks. Both `vectorStoreService.js` and `keywordSearchService.js` filter out any `ACTIVE` chunk whose `ingestionRunId` does not match `document.activeIngestionRunId`, preventing dual-generation retrieval even if a crash occurs between activation and archival.
  - `reconcileInterruptedGenerations` cleans up leftover `STAGED` chunks and archives any stale `ACTIVE` chunks with `ingestionRunId` not matching `activeIngestionRunId` (fixed an earlier JS duplicate-`$ne` key bug by using `$nin: ['', null, document.activeIngestionRunId]`).
  - `documentService.restoreVersion` restores `Document.activeIngestionRunId` from the restored version's chunks.

### D. Reindex Idempotency Behavior (`server/src/scripts/reindexEmbeddings.js`)
- Added `classifyChunkEmbedding(chunk, canonicalDim = 768)` and `isSparsePseudoVector(vector)`.
- Distinguishes real dense legacy 768-d semantic vectors (`legacy_valid_semantic`, skipped without re-embedding) from legacy 768-d deterministic hash vectors (cosine `>= 0.999` against `generateDeterministicVector` or `> 70%` exact-zero sparsity → `needsReindex: true`), explicit `isSemanticEmbedding: false`, `mock` metadata, or non-768-d vectors.
- Preserves `--dry-run` default, requires `--apply` for mutations, uses `_id > lastId` cursor pagination (`batchSize = 50`), and validates replacement vectors before saving.

### E. Streaming Citation Behavior (`citationValidator.js`, `answerGenerator.js`)
- Added `CitationValidator.createStreamFilter(sourceReferences, emitFn)` and wired it into `AnswerGenerator.generateGroundedAnswer`.
- Ordinary text streams immediately; `[...]` segments are buffered (up to 80 chars on the current line) until `]`.
- Complete `[Source ...]` tags are validated inline: valid tags emit (with page-number correction if needed), fabricated/out-of-range tags (e.g., `[Source 99]`) are suppressed before transmission, and unclosed `[Source...` tails at EOF are suppressed. Non-citation markdown links (`[Portal](https://...)`) pass through unchanged.
- `ragPipeline.js` continues to run `citationValidator.validateCitations` on the complete answer for `citationDiagnostics`, `sourceReferences`, and rejection if *all* citations were fabricated.

---

## 2. Atlas Index Requirements (Manual Deployment)

Before using `$vectorSearch` on MongoDB Atlas, create the search index named `college_documents_vector_index` on collection `documentchunks` (per `README.md`):
```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 768, "similarity": "cosine" },
    { "type": "filter", "path": "knowledgeBase" },
    { "type": "filter", "path": "status" },
    { "type": "filter", "path": "department" },
    { "type": "filter", "path": "isSemanticEmbedding" }
  ]
}
```
*(Creating this Atlas Search index in the Atlas UI is a manual cloud-console step.)*

---

## 3. Tests & Actual Results

1. **Complete Backend Test Suite (`cd CampusIQ/server && npm test`):**
   - **Result:** **39/39 passed** across 15 suites (`0` failed, `0` skipped, `2796.8ms`):
     - `phase1.security.test.js` (16 mocked HTTP + unit tests): 16 passed.
     - `phase2.rag.test.js` (16 mocked + fixture tests): 16 passed.
     - `phase2_1.reliability.test.js` (5 unit tests + 2 real local MongoDB tests): 7 passed.
2. **Real Local MongoDB Integration (`phase2_1.reliability.test.js` suite 2):**
   - Verified extraction crash, embedding crash, expired lock recovery (`dead-worker-pid-999` → BullMQ retry succeeds), live lock rejection (`PROCESSING_LOCKED`), and mid-activation interruption (`beforeArchiveHook` confirming dual-generation suppression via `activeIngestionRunId` + clean archival).
3. **Live MongoDB Atlas Replica-Set Transaction Activation (`task-484`):**
   - Executed against `ac-aya6ipx-shard-00-00.tls1gpx.mongodb.net` (temp records deleted in `finally`):
   - `ATLAS_TX_ACTIVATION: {"success":true,...,"chunkCount":1,"activationMode":"mongodb_transaction"}`.
4. **Dry-Run Reindex (`node src/scripts/reindexEmbeddings.js`):**
   - `[Reindex] Active chunks: 0 | Legacy valid skipped: 0 | Chunks needing re-embedding: 0` (did not run `--apply`).
5. **Frontend Production Build (`cd CampusIQ/client && npm run build`):**
   - **Result:** Exit code `0` (`✓ Compiled successfully in 5.6s`, 17/17 static pages generated).

---

## 4. Remaining Limitations

1. **Live Atlas `$vectorSearch` index:** Not created in Atlas UI yet (`ATLAS_SEARCH_INDEXES: []`), so live `$vectorSearch` execution against an Atlas index remains unverified until deployed manually.
2. **Live Redis/BullMQ & OpenRouter:** `REDIS_URL` and `OPENROUTER_API_KEY` are not configured in `server/.env`; live multi-process BullMQ worker crashes and OpenRouter SSE remain verified via unit/local-MongoDB tests rather than live Redis/OpenRouter infrastructure.
3. **Streaming Sentence-Level Entailment:** `createStreamFilter` suppresses fabricated `[Source N]` tags before transmission, but text preceding an invalid citation within the same sentence is still streamed live and only rewritten on `event: complete` if *all* citations in the answer fail validation.
