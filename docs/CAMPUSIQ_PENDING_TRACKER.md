# CampusIQ — Pending Items Tracker

This tracker is maintained across all development phases. Items are never marked complete without verification, and deferred items remain separated from active phase blockers.

---

## Master Tracking Table

| Item | Phase | Status | Reason | Planned Completion |
| :--- | :---: | :--- | :--- | :--- |
| **Atlas Vector Search index (`college_documents_vector_index`)** | Phase 2 | **Completed** | Created programmatically on Atlas `documentchunks` (`768` dims, cosine), reached `READY`/`queryable: true`, verified `$vectorSearch` at `79ms` (`cosineFallbackCalled: false`) | Phase 2 Finalization *(Done)* |
| **OpenRouter live integration test** | Deferred | **Deferred** | No OpenRouter account/API key configured | After Phase 6, if needed |
| **Redis / BullMQ multi-process worker recovery test** | Deferred | **Deferred** | Requires live Redis server and multi-process worker setup | After Phase 6 |
| **Supabase persistent Storage (`annamithra` / `campusiq-documents`)** | Phase 3.5 | **Completed (Live on Render)** | Private bucket `campusiq-documents` on `annamithra` configured on Render (`campusIQ-api`) and verified via live deploy `753757f` | Phase 3.5 *(Done)* |
| **Explicit Document publishing lifecycle (`IN_REVIEW` -> `PUBLISHED`) & admin-only upload/publish** | Phase 3.5 | **Completed (Verified in Tests)** | Added `IN_REVIEW`/`PUBLISHED` lifecycle in `Document.js`, `documentService.js`, `documentController.js`, `/admin/documents`, strict `admin`-only upload/publish routes, and `PUBLISHED`-only student RAG/portal enforcement (`phase3_5.hardening.test.js`) | Phase 3.5 *(Done)* |
| **Student document privacy & citation-free AI UI** | Phase 3.5 | **Completed (Verified in Tests & Build)** | Blocked students (`403`) on `/api/documents/:id/file` & `/api/portal/documents*`, removed student `DocumentCard`/`SourceCard`/`[Source N]`/`sourceReferences`/scores while keeping internal RAG validation & admin diagnostics | Phase 3.5 *(Done)* |
| **Legacy 4 Admissions PDFs recovery & per-page reprocessing** | Phase 3.5 | **Blocked (Missing Source PDFs)** | Original 4 PDF binaries remain absent from Supabase `campusiq-documents` (`0` objects) and ephemeral Render disk; however, their 44 `ACTIVE` MongoDB chunks were deterministically extracted into `21` reviewable `DRAFT` `PortalEntry` records in Phase 4.5 | When admin re-uploads original PDFs |
| **Admin structured Portal CMS CRUD, Review Queue, User Provisioning & Audit History** | Phase 4 | **Completed (Verified in Tests & Build)** | Implemented `AuditLog`, `PortalEntry` `IN_REVIEW`/`pendingRevision` governance, `adminPortalService`, `adminUserService`, `portalSearchService`, `/admin` dashboard, `/admin/portal`, `/admin/review`, `/admin/users`, `/admin/audit-logs`, and `phase4.cms.test.js` (`59/59` pass at checkpoint, `64/64` pass total) | Phase 4 *(Done)* |
| **Verified College Information Extraction, Quality Governance, Global Search & Completeness Readiness** | Phase 4.5 | **Completed (Verified in Tests & Build)** | Extracted `21` verified `DRAFT` entries (`19` `EXTRACTED`, `2` `INCOMPLETE`, `0` auto-published) from `campusIQ`; added `contentExtractionService`, `contentQualityService`, verification workflow, `/api/portal/search`, `/api/admin/completeness`, RAG chunk deduplication, and `phase4_5.enrichment.test.js` (`64/64` pass, `31/31` client pages built) | Phase 4.5 *(Done)* |
| **Playwright automated E2E UI test suite & GitHub Actions CI** | Phases 5–6 | **Pending** | `@playwright/test` not yet installed; deferred to Phase 5/6 | Phase 5 / Phase 6 |

---

## Categorized Tracking

### 1. Bugs & Minor Hardening Items Discovered
- **`geminiProvider.js` 8000ms non-streaming timeout (`Low`):** Observed one `8000ms` timeout during `summaryGenerator` with `gemini-2.5-flash` (fell back gracefully to text excerpt without failing ingestion). Tracked for tuning in Phase 4/5.
- **`documentRoutes.js` faculty KB scoping, admin-only upload/publish, & `updateDocument` allowlisting (`Medium`):** **Fixed in Phase 3.5** (`documentRoutes.js`, `documentService.js`, `documentController.js`, `phase3_5.hardening.test.js`). Uploading, updating, publishing, reprocessing, version restore, and archival are now `admin`-only; KB-scoped `faculty` retains read-only metadata/file access for allowed KBs.
- **`storageService.resolveSafePath('.')` & `getDocumentFile` stream cleanup (`Low`):** **Fixed in Phase 3.5** (`storageService.js` + `documentController.js` + `phase3_5.hardening.test.js`).
- **Citation `sourceNumber` mismatch & refusal `High Confidence` badge (`Medium`):** **Fixed in Phase 3.5** (`Message.js`, `citationValidator.js`, `ragPipeline.js`, `SourceCard.jsx`, `MessageBubble.jsx`).
- **Document viewer `404` Blob error message (`Low`):** **Fixed in Phase 3.5** (`client/src/pages/documents/[id].js` parses JSON error inside `Blob`).
- **IP-based `chatLimiter` (`Low`):** `rateLimiter.js` keys by IP; campus NAT users share the 20 req/min bucket until keyed by `req.user._id` (Phase 5).

### 2. Features Postponed / Deferred to Next Phases
- Automated Playwright E2E suite & GitHub Actions CI pipeline (Phase 5/6).
- Per-user (`req.user._id`) `chatLimiter` keying & provider timeout tuning (Phase 5).

### 3. Tests Not Executed
- Live OpenRouter SSE streaming against `openrouter.ai` (Deferred to Phase 6).
- Live multi-process BullMQ + Redis worker crash/stall recovery (Deferred to Phase 6).
- Automated headless browser (Playwright) E2E suite (`@playwright/test` not installed in workspace; Next.js `31/31` production build and real local MongoDB HTTP/integration suites passed).

### 4. Deployment & External Dependencies
- **MongoDB Atlas:** `college_documents_vector_index` is live and `READY` on `campusIQ.documentchunks`.
- **Google Gemini API:** Live `gemini-embedding-001` (`outputDimensionality: 768`) and `gemini-2.5-flash` verified.
- **Database State (`campusIQ`):** `1` active KB (`college-details`, `documentCount: 4` published), `4` **`PUBLISHED`** official documents (`44` `ACTIVE` chunks, hidden raw PDF binaries from students via `403`, retrievable by student RAG), and `21` extracted **`DRAFT`** `PortalEntry` records (`19` `EXTRACTED`, `2` `INCOMPLETE`, `0` `PUBLISHED`) ready for admin verification in `/admin/portal`.
