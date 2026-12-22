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
  8. **Document Viewer (`/documents/[id]`)**: Authenticated in-browser PDF/document viewer with page-level deep linking from AI citations.

### B. Secure Administrator & Management Content Dashboard (`client/src/pages/admin/*`)
- **Role-Based Access:** Strictly `admin` (and scoped `faculty`/management for department content).
- **Capabilities:**
  - Upload & tag official documents (category, department, effective date, visibility).
  - Structured editors for Circulars, Bus Routes, Hostel Rules, Facilities, and Contacts.
  - Review & Publish lifecycle (`DRAFT` → `IN_REVIEW` → `PUBLISHED` / `ARCHIVED`) before content becomes visible to students or indexed into active RAG chunks.
  - Knowledge Gap Analytics (`/admin/analytics`) & System Health (`/admin/settings`).

### C. College Information Management System (`server/src/models/*` & `services/*`)
- **Reusable Existing Models:** `User`, `KnowledgeBase`, `Document`, `DocumentVersion`, `DocumentChunk`, `ProcessingJob`, `Conversation`, `Message`, `Feedback`, `QueryAnalytics`.
- **Planned Extensions:**
  - Add publication workflow fields (`publishStatus`, `effectiveDate`, `expiresAt`, `category`) to `Document` / notices.
  - Add structured portal models (e.g., `Notice`, `TransportRoute`, `CampusContact`, `Facility`) that can also be synced/indexed into `DocumentChunk` so both the portal UI and AI assistant share a single source of truth.
  - Replace static `/uploads` with an authenticated `GET /api/documents/:id/file` endpoint backed by `storageService.js`.

### D. Hardened AI & RAG Pipeline (`server/src/rag/*` & `server/src/ai/*`)
- **Ingestion:** Per-page PDF text extraction (`pageNumber` per chunk), atomic version swap (index new chunks as `STAGED`, then atomically flip to `ACTIVE` and archive old version), consistent embedding dimension enforcement.
- **Retrieval:** Short-term-preserving keyword search, true RRF fusion (`rrfScore`), semantic reranking, and strict separation of `conversationHistory` from factual evidence.
- **Generation & Verification:** Claim-level citation validation against retrieved `sourceReferences`, conflict/insufficiency detection, and buffered SSE streaming with clean fallback handling.
