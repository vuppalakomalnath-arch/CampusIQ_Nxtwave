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

## Phase 4 — Admin Content Management, Publishing & Governance *(Complete & Verified)*
**Goal:** Production editorial governance, structured college portal CMS, user provisioning, and RAG publication control.
1. **Admin Dashboard & Document Governance:** Upgraded `/admin` with real document/portal/user/audit metrics, inline protected document preview, archive restore (`POST /api/documents/:id/restore`), section/description fields, and review queue (`/admin/review`).
2. **Structured Portal Content CMS (`/admin/portal`):** Built authoring, preview, `DRAFT -> IN_REVIEW -> PUBLISHED -> ARCHIVED` workflow, non-destructive `pendingRevision` editing on published content, and section-specific schemas across all 9 portal sections (`PortalEntry`).
3. **User Provisioning & Audit Trail (`/admin/users`, `/admin/audit-logs`):** Added admin-only `faculty`/`admin` provisioning, role & active status governance, and `AuditLog` tracking across documents, portal entries, and users.
4. **RAG Publication Sync & Automated Verification:** Integrated `PUBLISHED` `PortalEntry` retrieval via `portalSearchService.js` alongside `PUBLISHED`-only `DocumentChunk` retrieval; verified **59/59** backend tests and **31/31** Next.js pages built cleanly.

---

## Phase 4.5 — Verified College Information Population & Content Enrichment *(Complete & Verified)*
**Goal:** Populate structured `DRAFT` college portal entries strictly from real uploaded `campusIQ` documents without fabrication, enforce admin verification before publication, and add student global search + cross-source RAG deduplication.
1. **Deterministic Extraction & Quality Governance:** Added `contentExtractionService.js` and `contentQualityService.js` with section-level completeness checks, duplicate detection (`409 DUPLICATE_ENTRY` + idempotent re-extraction), and `PortalEntry` verification workflow (`EXTRACTED`, `VERIFIED`, `INCOMPLETE`, `REJECTED`).
2. **Safe Atlas Population:** Extracted **21 verified `DRAFT` `PortalEntry` records** from the 4 real `campusIQ` `READY` documents (`1` overview `[INCOMPLETE]`, `1` contact, `2` circulars, `2` departments, `1` hostel `[INCOMPLETE]`, `14` transport fleet/bus routes) with zero fabricated data and zero auto-published items.
3. **Student Search & RAG Sync:** Added `GET /api/portal/search` (`portalService.searchPublishedPortal`), dashboard global search bar, cross-source chunk vs curated `PortalEntry` deduplication in `rerankerService.js`, and `portalSearchService.invalidateCache()` across all document & entry publish/archive/unpublish/restore mutations.
4. **Admin Completeness & Comparison UI:** Added `GET /api/admin/completeness`, 9-section coverage cards on `/admin`, **Extract Draft Portal Entries** button on `/admin/documents/[id]`, and side-by-side source passage comparison + verification controls in `/admin/portal`.

---

## Phase 5 — Testing Expansion, Performance Tuning & Production Hardening *(Next — Awaiting Approval)*
**Goal:** Comprehensive E2E coverage, per-user rate limiting, and deployment optimization.
1. **Automated E2E & CI/CD:** Add Playwright browser E2E suite and `.github/workflows/ci.yml`.
2. **Rate Limiting & Performance:** Key `chatLimiter` by `req.user._id` for shared campus NAT IP fairness and tune non-streaming LLM timeout handling.
