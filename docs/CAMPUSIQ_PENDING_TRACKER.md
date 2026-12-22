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
| **Legacy 4 Admissions PDFs recovery & per-page reprocessing** | Phase 3.5 | **Blocked (Missing Source PDFs)** | Original 4 PDF binaries are absent from Render, `server/uploads/`, Git history, and `Desktop`/`Downloads`/`Documents`/`OneDrive` (`ndmowvgwcmpxoitsmklf.storage.zip` is empty 22B; `annamithra` had 0 objects); existing 4 MongoDB rows remain `READY` until published/re-uploaded | When user provides/re-uploads PDFs |
| **Admin structured Portal CMS CRUD, Review Queue, User Provisioning & Audit History** | Phase 4 | **Completed (Verified in Tests & Build)** | Implemented `AuditLog`, `PortalEntry` `IN_REVIEW`/`pendingRevision` governance, `adminPortalService`, `adminUserService`, `portalSearchService`, `/admin` dashboard, `/admin/portal`, `/admin/review`, `/admin/users`, `/admin/audit-logs`, and `phase4.cms.test.js` (`59/59` pass, `31/31` client pages built) | Phase 4 *(Done)* |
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
- **Database State (`campusIQ`):** `1` active KB (`college-details`, `documentCount: 0` published), `4` `READY` documents (`Admissions` — hidden from students until published by admin), `44` `ACTIVE` chunks, and `0` `PortalEntry` records (ready for admin authoring via `/admin/portal`).
