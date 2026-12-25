# CampusIQ — System Architecture

## 1. Current Architecture Summary

CampusIQ is a two-tier web application (`client/` Next.js Pages Router + `server/` Node.js/Express) backed by MongoDB (application data + vector chunks) and optional Redis/BullMQ for background document ingestion.

```
[Next.js Client :3000]
   │  ├── REST (Axios + JWT Bearer) ──▶ [Express API :5000]
   │  ├── SSE (fetch GET /api/chat/stream) ──▶ [chatController -> ragPipeline]
   │  └── Socket.IO (doc progress) ──▶ [socket.js]
   ▼
[Express Backend :5000]
   ├── Auth & RBAC (JWT + bcryptjs)
   ├── Document Ingestion (Multer -> Parser/OCR -> LangChain Splitter -> Embeddings -> MongoDB)
   ├── Hybrid RAG (VectorStoreService + KeywordSearchService -> HybridSearch -> Reranker -> ContextBuilder -> OpenRouter/Gemini)
   └── Queue (BullMQ if non-local Redis, else setImmediate)
```

---

## 2. Target Evolving Architecture

To support the full **AI-Powered College Student Information Portal**, the existing architecture will evolve across four integrated subsystems while preserving the existing stack:

### A. Student-Facing Portal (`client/src/pages/portal/*` & `/dashboard`)
- **Information Architecture (Sidebar / Top-level Navigation):**
  1. **Home / Student Hub (`/dashboard`)**: Personalized overview, latest circulars, exam alerts, quick AI search bar.
  2. **AI Assistant (`/chat`, `/chat/[id]`)**: Grounded conversational Q&A with verified citations, voice I/O, and department/KB scoping.
  3. **College Overview (`/portal/overview`)**: Institution profile, leadership, academic calendar.
  4. **Academics & Departments (`/portal/academics`)**: Programs, departments, syllabi, regulations.
  5. **Circulars & Exam Updates (`/portal/notices`)**: Filterable official circulars and examination notifications.
  6. **Campus Life (`/portal/hostel`, `/portal/transport`, `/portal/facilities`)**: Hostel rules, bus routes & timings, labs & library.
  7. **Contacts & Services (`/portal/contacts`)**: Verified directory of campus offices and emergency/student helplines.
  8. **Document Access Policy (Phase 3.5 Student Privacy):** Original source files (`GET /api/documents/:id/file`, `/documents/[id]`) are restricted strictly to authorized `admin` and KB-scoped `faculty`; students view curated portal entries and clean natural-language AI answers without raw PDFs or citation cards.

### B. Secure Administrator & Management Content Dashboard (`client/src/pages/admin/*`)
- **Role-Based Access:** Strictly `admin` for uploads, portal CMS authoring, review approvals, publishing, archival/restoration, user provisioning, analytics, and audit logs (`faculty` retains read-only metadata/file access inside `KnowledgeBase.allowedRoles`).
- **Capabilities Implemented (Phase 4):**
  - Upload & tag official documents in private Supabase Storage (`campusiq-documents`), inline protected staff preview, reprocessing, and archive restoration.
  - Structured Portal CMS (`/admin/portal`) across all 9 portal sections backed by `PortalEntry` with non-destructive `pendingRevision` editing on published items, duplicate detection (`contentQualityService.js`), and verification state enforcement (`EXTRACTED` / `VERIFIED` / `INCOMPLETE` / `REJECTED`) with side-by-side `sourceExcerpt` review.
  - Deterministic draft extraction (`POST /api/admin/documents/:id/extract` via `contentExtractionService.js`) and 9-section content readiness inventory (`GET /api/admin/completeness`).
  - Dedicated Review Queue (`/admin/review`), Governance Audit Log (`/admin/audit-logs` backed by `AuditLog`), and User Provisioning (`/admin/users`).
  - Knowledge Gap Analytics (`/admin/analytics`) & System Health (`/admin/settings`).

### C. College Information Management System (`server/src/models/*` & `services/*`)
- **Implemented Models:** `User`, `KnowledgeBase`, `Document`, `DocumentVersion`, `DocumentChunk`, `PortalEntry`, `AuditLog`, `ProcessingJob`, `Conversation`, `Message`, `Feedback`, `QueryAnalytics`.
- **Governance & Retrieval Integration:**
  - `Document` lifecycle: `UPLOADED` → `PROCESSING` → `READY` → `IN_REVIEW` → `PUBLISHED` → `ARCHIVED`.
  - `PortalEntry` lifecycle: `DRAFT` → `IN_REVIEW` → `PUBLISHED` → `ARCHIVED` (with `pendingRevision` isolation for live published items and verification gate blocking `INCOMPLETE`/`REJECTED` from publication).
  - `portalSearchService.js` integrates `PUBLISHED` (and verified) `PortalEntry` records into hybrid RAG retrieval alongside `PUBLISHED` `DocumentChunk` records with versioned cache invalidation across both `adminPortalService.js` and `documentService.js`, while `rerankerService.js` deduplicates overlapping curated entries vs raw chunks.
  - Global student discovery (`GET /api/portal/search`) searches published entries across all 9 sections while filtering out drafts, incomplete/rejected items, and internal document references.
  - `storageService.js` enforces private authenticated document streaming via `GET /api/documents/:id/file` backed by Supabase Storage or local disk.

### D. Hardened AI & RAG Pipeline (`server/src/rag/*` & `server/src/ai/*`)
- **Ingestion:** Per-page PDF text extraction (`pageNumber` per chunk), atomic version swap (index new chunks as `STAGED`, then atomically flip to `ACTIVE` and archive old version), consistent embedding dimension enforcement.
- **Retrieval:** Short-term-preserving keyword search, true RRF fusion (`rrfScore`), semantic reranking, and strict separation of `conversationHistory` from factual evidence.
- **Generation & Verification:** Claim-level citation validation against retrieved `sourceReferences`, conflict/insufficiency detection, and buffered SSE streaming with clean fallback handling.
