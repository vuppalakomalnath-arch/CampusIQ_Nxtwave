# CampusIQ — Phase 4 Implementation Report: Admin Content Management, Publishing & Governance

**Date:** 2026-12-23  
**Phase Status:** Implemented & Verified (Pending User Approval Before Phase 5)  
**Target Stack:** Next.js 15 / React 19 / Tailwind CSS + Node.js / Express + MongoDB Atlas (`campusIQ`) + Supabase Storage (`campusiq-documents`)

---

## 1. New Admin Capabilities Implemented

1. **Admin CMS & Governance Control Dashboard (`/admin`)**
   - Displays real MongoDB counts via `GET /api/admin/dashboard`: total documents, published documents, draft/ready documents, documents awaiting review (`IN_REVIEW`), processing documents, failed documents, total/published/draft/review/archived portal entries, pending revisions on published entries, user breakdown (`admin`/`faculty`/`student`), RAG query volume, recent `AuditLog` publishing activity, and unanswered student queries.
   - Includes responsive quick actions for uploading documents, creating portal entries, reviewing pending content, managing documents, managing all 9 portal sections, and managing users.

2. **Complete Document Management Workflow (`/admin/documents`, `/admin/documents/upload`, `/admin/documents/[id]`)**
   - Extended `Document` model (`server/src/models/Document.js`) with `description`, `section` (`PORTAL_SECTIONS`), `updatedBy`, `archivedBy`, `archivedAt`, `restoredBy`, and `restoredAt`.
   - Upload page allows title, administrative description, Knowledge Base assignment, department, and optional college portal section; strictly gated to `admin`.
   - Supports live status filtering (`PUBLISHED`, `IN_REVIEW`, `READY`, `UPLOADED`, `PROCESSING`, `FAILED`, `ARCHIVED`), protected inline admin preview (`GET /api/documents/:id/file` via authenticated Blob), processing error visibility, failed-processing retry (`reprocess`), version history restore, `IN_REVIEW` submission, `PUBLISHED` approval, `UNPUBLISHED` revert, `ARCHIVED` soft-delete, and `RESTORED` recovery (`POST /api/documents/:id/restore`).
   - Preserves `UPLOADED -> PROCESSING -> READY -> IN_REVIEW -> PUBLISHED -> ARCHIVED`; ingestion completion never auto-publishes.

3. **Structured Portal Content CMS Across All 9 Sections (`/admin/portal`)**
   - Reuses existing `PortalEntry` model (`server/src/models/PortalEntry.js`) and `PORTAL_SECTIONS`: `overview`, `departments`, `circulars`, `examinations`, `hostel`, `transport`, `library`, `facilities`, `contacts`.
   - Dynamic section-specific structured metadata forms (`client/src/utils/portalSectionsConfig.js`) matching the exact keys consumed by existing student portal views (`meta.office`, `meta.email`, `meta.phone`, `meta.location`, `meta.courses`, `meta.labs`, `meta.routeNumber`, `meta.stops`, `meta.block`, `meta.wardenContact`, `meta.hours`, etc.), plus `Student Preview` mode inside the modal.
   - Supports non-destructive revision governance on published content: editing a `PUBLISHED` `PortalEntry` writes edits into `pendingRevision` (`status: 'DRAFT'`) while keeping approved live fields unchanged for students until reviewed and published (`revision` incremented).

4. **Review Queue & Governance Audit History (`/admin/review`, `/admin/audit-logs`)**
   - Dedicated Review Queue combining `Document` items in `IN_REVIEW` and `PortalEntry` items in `IN_REVIEW` or having `pendingRevision.status === 'IN_REVIEW'`.
   - Dedicated `AuditLog` model (`server/src/models/AuditLog.js`) and `auditService.js` recording `CREATED`, `UPDATED`, `REVISION_DRAFTED`, `SUBMITTED_FOR_REVIEW`, `PUBLISHED`, `REVISION_PUBLISHED`, `UNPUBLISHED`, `ARCHIVED`, `RESTORED`, `USER_PROVISIONED`, `ROLE_UPDATED`, and `STATUS_UPDATED` with actor, role, status transitions, and timestamps.

5. **Admin & Faculty Account Provisioning (`/admin/users`)**
   - Added `isActive` and `createdByAdmin` to `User` (`server/src/models/User.js`); inactive accounts are rejected (`403`) in both `authService.loginUser` and `authMiddleware.protect`.
   - Admin-only user management supports searching/filtering users, provisioning `faculty`, `admin`, or `student` accounts (`POST /api/admin/users`), updating roles (`PATCH /api/admin/users/:id/role`), and activating/deactivating accounts (`PATCH /api/admin/users/:id/status`) with self-demotion and self-deactivation guards (`400`).
   - Public `POST /api/auth/register` remains locked to `student`.

---

## 2. Backend API Endpoints Added / Updated

All `/api/admin/*` routes are protected by `protect, authorize('admin')` (`server/src/routes/adminRoutes.js`):

| Method & Path | Purpose | Validation / Auth |
|---|---|---|
| `GET /api/admin/dashboard` | Real CMS & governance counts + recent activity | `admin` |
| `GET /api/admin/review-queue` | Pending `Document` and `PortalEntry` review queue | `admin` |
| `GET /api/admin/audit-logs` | Paginated filterable governance audit log | `admin` |
| `GET /api/admin/portal-entries` | List/filter/search portal entries & pending revisions | `admin` |
| `GET /api/admin/portal-entries/:id` | Single portal entry details | `admin`, MongoId |
| `POST /api/admin/portal-entries` | Create `DRAFT` portal entry | `admin`, `PORTAL_SECTIONS`, title |
| `PUT /api/admin/portal-entries/:id` | Update `DRAFT` or stage `pendingRevision` on `PUBLISHED` | `admin`, MongoId |
| `POST /api/admin/portal-entries/:id/review` | Submit entry or pending revision to `IN_REVIEW` | `admin`, MongoId |
| `POST /api/admin/portal-entries/:id/publish` | Approve & publish entry or promote `pendingRevision` | `admin`, MongoId |
| `POST /api/admin/portal-entries/:id/unpublish` | Move `PUBLISHED`/`IN_REVIEW` entry back to `DRAFT` | `admin`, MongoId |
| `POST /api/admin/portal-entries/:id/archive` | Archive entry (`ARCHIVED`) & clear pending revision | `admin`, MongoId |
| `POST /api/admin/portal-entries/:id/restore` | Restore `ARCHIVED` entry to `DRAFT` | `admin`, MongoId |
| `GET /api/admin/users` | Paginated user listing without `password` | `admin` |
| `POST /api/admin/users` | Provision `faculty`/`admin`/`student` account | `admin`, email, role, password |
| `PATCH /api/admin/users/:id/role` | Update user role (self-demotion blocked) | `admin`, MongoId, role |
| `PATCH /api/admin/users/:id/status` | Activate/deactivate account (self-lockout blocked) | `admin`, MongoId, boolean |
| `POST /api/documents/:id/restore` | Restore archived `Document` (restores chunks to `READY`) | `admin` |

---

## 3. Database & Lifecycle Changes

- **`AuditLog` (`server/src/models/AuditLog.js`):** New collection (`entityType`, `entityId`, `entityTitle`, `action`, `fromStatus`, `toStatus`, `actor`, `actorName`, `actorRole`, `details`, timestamps).
- **`PortalEntry` (`server/src/models/PortalEntry.js`):** Status enum updated to `['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED']`; added `revision`, `pendingRevision`, `updatedBy`, `reviewedBy`, `reviewedAt`, `publishedBy`, `archivedBy`, `archivedAt`.
- **`Document` (`server/src/models/Document.js`):** Added `description`, `section`, `updatedBy`, `archivedBy`, `archivedAt`, `restoredBy`, `restoredAt`.
- **`User` (`server/src/models/User.js`):** Added `isActive` (`default: true`) and `createdByAdmin`.

---

## 4. Role Permissions & Student Privacy Preservation

- **Admin (`admin`):** Full CMS control over documents, Knowledge Bases, all 9 portal sections, review queue, user provisioning/roles, analytics, and audit logs.
- **Faculty (`faculty`):** Read-only scoped access to documents inside authorized `KnowledgeBase.allowedRoles`; blocked (`403`) from `/api/admin/*`, uploads, publishing, archival, and user management.
- **Student (`student`):**
  - Can access only `PUBLISHED` `PortalEntry` records via `/api/portal/dashboard` and `/api/portal/sections/:section`.
  - Blocked (`403`) from `/api/documents/:id/file`, `/api/portal/documents*`, and `/api/admin/*`.
  - Receives citation-free natural-language AI answers (`sourceReferences: []`, no `[Source N]`, no `SourceCard`s, no filenames, no relevance `%`).

---

## 5. RAG Publication Synchronization

- Added `portalSearchService.js` (`server/src/services/portalSearchService.js`) and integrated it into `retrievalService.retrieveContext` (`server/src/rag/retrievalService.js`):
  - Queries `DocumentChunk` (restricted to `status: 'PUBLISHED'` `Document` records for students) alongside `PortalEntry` records with `status: 'PUBLISHED'` matching user role permissions.
  - Merges document chunks and published portal facts cleanly into `rerankerService.rerank`.
  - `DRAFT`, `IN_REVIEW`, and `ARCHIVED` entries/documents — as well as unpublished `pendingRevision` edits — are immediately excluded from student retrieval without stale caching.

---

## 6. Verification & Test Results

| Check | Command | Result | Scope / Notes |
|---|---|---|---|
| Full Backend Suite | `cd CampusIQ/server && npm test` | **59 passed, 0 failed, 0 skipped** (20 suites, `7258.24 ms`) | Covers Phase 1, 2, 2.1, 3, 3.5, and new Phase 4 tests (`phase4.cms.test.js` using real local MongoDB HTTP server + unit mocks). |
| Frontend Production Build | `cd CampusIQ/client && npm run build` | **PASS** (`31/31` Next.js pages compiled in `4.4 s`) | Verified all existing routes plus `/admin`, `/admin/portal`, `/admin/review`, `/admin/users`, and `/admin/audit-logs`. |
| Playwright E2E Suite | `npx --no-install playwright --version` | **Not Executed (`EXIT=1`)** | `@playwright/test` is not installed in workspace; tracked in `CAMPUSIQ_PENDING_TRACKER.md`. |

---

## 7. Known Limitations & Pending / Deferred Items

- **Playwright Browser E2E Suite:** Automated Playwright E2E tests are pending installation of `@playwright/test` (tracked for Phase 5/6 hardening).
- **Deferred Infrastructure Tests (Phase 6):** Live OpenRouter API integration testing and real Redis/BullMQ multi-process worker crash recovery testing remain deliberately deferred until Phase 6.
- **Production Legacy 4 Admissions PDFs:** The 4 pre-Phase-2 `Document` records in MongoDB Atlas `campusIQ` remain in `READY` status (`documentCount: 0` published) until an admin publishes or re-uploads them into Supabase `campusiq-documents`.
