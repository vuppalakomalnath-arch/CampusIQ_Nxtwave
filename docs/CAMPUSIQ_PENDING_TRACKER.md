# CampusIQ — Pending Items Tracker

This tracker is maintained across all development phases. Items are never marked complete without verification, and deferred items remain separated from active phase blockers.

---

## Master Tracking Table

| Item | Phase | Status | Reason | Planned Completion |
| :--- | :---: | :--- | :--- | :--- |
| **Atlas Vector Search index (`college_documents_vector_index`)** | Phase 2 | **Completed** | Created programmatically on Atlas `documentchunks` (`768` dims, cosine), reached `READY`/`queryable: true`, verified `$vectorSearch` at `79ms` (`cosineFallbackCalled: false`) | Phase 2 Finalization *(Done)* |
| **OpenRouter live integration test** | Deferred | **Deferred** | No OpenRouter account/API key configured | After Phase 6, if needed |
| **Redis / BullMQ multi-process worker recovery test** | Deferred | **Deferred** | Requires live Redis server and multi-process worker setup | After Phase 6 |
| **Supabase persistent Storage (`annamithra` / `campusiq-documents`)** | Phase 3.5 | **Implemented & Render Env Configured (Pending Git Push deploy)** | Created private bucket `campusiq-documents` on `annamithra` (`exxkobaplttxxjoommoo`), wired `@supabase/supabase-js`, verified locally; Render `campusIQ-api` env vars saved (`DOCUMENT_STORAGE_PROVIDER`, `SUPABASE_URL`, `SUPABASE_STORAGE_BUCKET`, `SUPABASE_SERVICE_ROLE_KEY`); push to `main` deploys it | Phase 3.5 *(Push)* |
| **Explicit Document publishing lifecycle (`IN_REVIEW` -> `PUBLISHED`) & admin-only upload/publish** | Phase 3.5 | **Completed (Verified in Tests)** | Added `IN_REVIEW`/`PUBLISHED` lifecycle in `Document.js`, `documentService.js`, `documentController.js`, `/admin/documents`, strict `admin`-only upload/publish routes, and `PUBLISHED`-only student RAG/portal enforcement (`phase3_5.hardening.test.js`) | Phase 3.5 *(Done)* |
| **Student document privacy & citation-free AI UI** | Phase 3.5 | **Completed (Verified in Tests & Build)** | Blocked students (`403`) on `/api/documents/:id/file` & `/api/portal/documents*`, removed student `DocumentCard`/`SourceCard`/`[Source N]`/`sourceReferences`/scores while keeping internal RAG validation & admin diagnostics | Phase 3.5 *(Done)* |
| **Legacy 4 Admissions PDFs recovery & per-page reprocessing** | Phase 3.5 | **Blocked (Missing Source PDFs)** | Original 4 PDF binaries are absent from Render, `server/uploads/`, Git history, and `Desktop`/`Downloads`/`Documents`/`OneDrive` (`ndmowvgwcmpxoitsmklf.storage.zip` is empty 22B; `annamithra` had 0 objects); existing 4 MongoDB rows remain `READY` until published/re-uploaded | When user provides/re-uploads PDFs |
| **Admin structured Portal CMS CRUD & publishing (`PortalEntry`)** | Phase 4 | **Pending** | Phase 3/3.5 focused on Student Portal & Document security; structured admin CMS for college notices/routes/hostels/contacts belongs to Phase 4 | Phase 4 |
| **Remaining E2E Playwright UI & production deployment checks** | Phases 4–6 | **Pending** | Depends on Phase 3.5–5 implementation | Before final deployment |

---

## Categorized Tracking

### 1. Bugs & Minor Hardening Items Discovered
- **`geminiProvider.js` 8000ms non-streaming timeout (`Low`):** Observed one `8000ms` timeout during `summaryGenerator` with `gemini-2.5-flash` (fell back gracefully to text excerpt without failing ingestion). Tracked for tuning in Phase 4/5.
- **`documentRoutes.js` faculty KB scoping, admin-only upload/publish, & `updateDocument` allowlisting (`Medium`):** **Fixed in Phase 3.5** (`documentRoutes.js`, `documentService.js`, `documentController.js`, `phase3_5.hardening.test.js`). Uploading, updating, publishing, reprocessing, version restore, and archival are now `admin`-only; KB-scoped `faculty` retains read-only metadata/file access for allowed KBs.
- **`storageService.resolveSafePath('.')` & `getDocumentFile` stream cleanup (`Low`):** **Fixed in Phase 3.5** (`storageService.js` + `documentController.js` + `phase3_5.hardening.test.js`).
- **Citation `sourceNumber` mismatch & refusal `High Confidence` badge (`Medium`):** **Fixed in Phase 3.5** (`Message.js`, `citationValidator.js`, `ragPipeline.js`, `SourceCard.jsx`, `MessageBubble.jsx`).
- **Document viewer `404` Blob error message (`Low`):** **Fixed in Phase 3.5** (`client/src/pages/documents/[id].js` parses JSON error inside `Blob`).
- **IP-based `chatLimiter` (`Low`):** `rateLimiter.js` keys by IP; campus NAT users share the 20 req/min bucket until keyed by `req.user._id` (Phase 5).

### 2. Features Postponed (Out of Scope for Phase 3)
- Admin content-publishing approval workflow (`DRAFT` → `IN_REVIEW` → `PUBLISHED` → `ARCHIVED`) and structured admin editors for portal notices/routes/contacts (Phase 4).
- Admin user/role provisioning UI (`faculty` / `admin` account management) (Phase 4).
- Automated Playwright E2E suite & GitHub Actions CI pipeline (Phase 4/6).

### 3. Tests Not Executed
- Live OpenRouter SSE streaming against `openrouter.ai`.
- Live multi-process BullMQ + Redis worker crash/stall recovery.
- Automated headless browser (Playwright) E2E UI walkthrough of `/portal/*` and `/documents/[id]` (Next.js production build and backend API/MongoDB tests passed).

### 4. Deployment & External Dependencies
- **MongoDB Atlas:** `college_documents_vector_index` is live and `READY` on `campusIQ.documentchunks`.
- **Google Gemini API:** Live `gemini-embedding-001` (`outputDimensionality: 768`) and `gemini-2.5-flash` verified.
- **Database State (`campusIQ`):** `1` active KB (`college-details`, `documentCount: 0` published), `4` `READY` documents (`Admissions` — hidden from students until published by admin), `44` `ACTIVE` chunks, and `0` `PortalEntry` records (`PortalEntry` CMS & publishing belong to Phase 4).
