# CampusIQ — Development Roadmap

This roadmap sequences the evolution of CampusIQ from its Phase 0 recovered state into a production-ready AI-Powered College Student Information Portal.

---

## Phase 0 — Project Recovery & Audit *(Complete)*
- Cloned repository (`main` @ `8ee0dde24f09869b6a1bba7ae9b75ac898d288f5`).
- Audited frontend, backend, AI/RAG pipeline, models, queues, and infrastructure.
- Verified all 16 previously identified risks and documented gaps in `docs/`.

---

## Phase 1 — Security & Environment Hardening *(Complete & Pushed)*
**Goal:** Eliminate all Critical and High security vulnerabilities before feature expansion.
1. **Fix Public Registration Role Escalation:**
   - Lock `POST /api/auth/register` (`authController.js` / `authService.js`) to always assign `role: 'student'`.
   - Enforce `express-validator` `validationResult(req)` in `authController.js`.
   - Remove the `Role` selector from `client/src/pages/register.js`.
   - Add an admin-only user/role management endpoint for provisioning `faculty` and `admin` accounts.
2. **Protect Uploaded Documents:**
   - Remove public `express.static` on `/uploads` in `server/src/app.js`.
   - Implement authenticated, role-checked `GET /api/documents/:id/file` streaming/download via `storageService.js`.
3. **Harden Secrets & Startup Validation:**
   - Remove hardcoded `JWT_SECRET` fallback in `server/src/config/env.js` (fail fast in production; require explicit env configuration).
   - Add startup validation for `MONGODB_URI`, `JWT_SECRET`, and AI/embedding configuration.
4. **Rate Limiting & Endpoint Hardening:**
   - Apply `chatLimiter` to `GET /api/chat/stream` in `server/src/routes/chatRoutes.js`.

---

## Phase 2 & 2.1 — RAG Accuracy, Reliability & Atlas Vector Search *(Complete & Verified)*
**Goal:** Ensure every AI answer is accurately cited, dimensionally consistent, and resilient.
1. **Per-Page PDF Metadata:** Update `parserService.js` (`parsePDF`) and `chunkingService.js` so each chunk records its true source page number rather than `parsed.pageCount`.
2. **Embedding Dimension Consistency:** Enforce uniform embedding dimensions across providers (`ai.js`, `embeddingService.js`, `vectorStoreService.js`) and record embedding model/dimension metadata on chunks.
3. **Hybrid Search & Keyword Fixes:** Fix `hybridSearchService.js` to use `rrfScore` properly; allow 2-character domain acronyms (`AI`, `ML`, `CS`, `IT`, etc.) and escape regex characters in `keywordSearchService.js`.
4. **Atomic Reprocessing & Versioning:** Stage new `DocumentChunk` records, then atomically activate the new version and archive prior version chunks in `ingestionService.js` and `documentService.js`.
5. **Grounding & Citation Validation:** Frame `conversationHistory` as non-evidence in `contextBuilder.js`, add claim-level citation validation in `ragPipeline.js`, and fix SSE buffering/error fallback in `openRouterProvider.js` & `answerGenerator.js`.
6. **Queue Idempotency:** Add deterministic BullMQ job IDs and idempotent `ProcessingJob` locking.

---

## Phase 3 — Student Information Portal & Official Document Viewer *(Complete)*
**Goal:** Deliver the full student-facing college portal capabilities.
1. **Portal Data Models & APIs:** Added `PortalEntry` model and `/api/portal/*` endpoints (`dashboard`, `sections/:section`, `documents`, `documents/:id`).
2. **Student Portal Pages:** Built `/dashboard` upgrade, `/portal/overview`, `/portal/departments`, `/portal/circulars`, `/portal/examinations`, `/portal/hostel`, `/portal/transport`, `/portal/library`, `/portal/facilities`, and `/portal/contacts`.
3. **Atlas Vector Search Verified:** Created `college_documents_vector_index` (`768` dims, cosine) on Atlas `campusIQ.documentchunks` and verified live `$vectorSearch` without fallback.

---

## Phase 3.5 — Supabase Storage, Publishing Lifecycle & Student Privacy Hardening *(Complete)*
**Goal:** Persist uploads durably, enforce explicit admin-only document publication, and present clean citation-free answers to students.
1. **Supabase Persistent Storage:** Integrated `@supabase/supabase-js` with private `campusiq-documents` bucket (`annamithra`) across `storageService.js`, `parserService.js`, `ocrService.js`, `env.js`, and `render.yaml`.
2. **Explicit Publishing Lifecycle & Admin-Only Mutations:** Added `IN_REVIEW` and `PUBLISHED` workflow (`Document.js`, `documentService.js`, `documentController.js`, `/admin/documents`), restricted document uploads/mutations/publishing strictly to `admin`, and enforced `PUBLISHED`-only student RAG retrieval.
3. **Student Privacy & Citation-Free AI Presentation:** Blocked student access (`403`) to `/api/documents/:id/file` and `/api/portal/documents*`, removed student `DocumentCard`/`SourceCard`/`[Source N]`/scores/`sourceReferences` from portal/chat UI & API responses while preserving internal RAG validation and admin diagnostics.

---

## Phase 4 — Admin Portal CMS Workflow, Testing & CI/CD *(Next — Awaiting Approval)*
**Goal:** Production readiness, editorial governance, and automated quality gates.
1. **Admin Publishing & Governance:** Add `DRAFT` / `IN_REVIEW` / `PUBLISHED` / `ARCHIVED` workflow for documents and portal notices, plus structured admin editors.
2. **Automated Test Suite:** Add Jest + Supertest backend tests (auth, RBAC, RAG retrieval, ingestion, citation validation) and Playwright/React Testing Library frontend tests.
3. **CI/CD:** Add `.github/workflows/ci.yml` for linting, tests, and build verification on every PR.
