# CampusIQ — Master Plan

**Document Status:** Phase 4 & 4.5 Complete (Ready for Phase 5 Testing & Hardening)  
**Repository:** `https://github.com/vuppalakomalnath-arch/CampusIQ_Nxtwave.git`  
**Active Branch:** `phase-4-admin-cms` (branched from `753757f` -> checkpoint `680bd4a` + Phase 4.5 enrichment)  

---

## 1. Product Vision

CampusIQ is evolving from a general RAG-based college chatbot prototype into a comprehensive **AI-Powered College Student Information Portal**.

- **Primary Objective:** Help students quickly find accurate, verified information about their college through a modern web portal and an intelligent AI assistant.
- **Primary Users:** Students (read-only portal browsing, document viewing, and AI Q&A with verified citations).
- **Administrative Users:** College administrators and authorized management/faculty members who upload, update, review, and publish official college information.
- **Core Access Principle:** Students must **never** have administrative publishing permissions or the ability to self-escalate roles.

---

## 2. Historical Direction vs. Current Product Direction

| Dimension | Historical (`spec.md` / `README.md`) | Current Product Direction |
| :--- | :--- | :--- |
| **Core Identity** | RAG-Based College Chatbot with a basic dashboard & KB list | Full AI-Powered College Student Information Portal + Grounded AI Assistant |
| **Content Discovery** | Chat-first; `/knowledge-bases` lists collections to filter chat | Structured portal sections (Overview, Academics, Circulars, Exams, Hostel, Transport, Facilities, Contacts) + Official PDF/Document Viewer + AI Chat |
| **Publishing Workflow** | Direct upload → auto-index → `READY` | Admin/Management upload, metadata tagging, review/approval, versioned publishing, and lifecycle management |
| **Security Posture** | Open registration with role dropdown (`student`, `faculty`, `admin`), public `/uploads` static serving, dev JWT fallback | Student-only public registration, admin-provisioned management accounts, authenticated document access, strict env validation |
| **RAG Reliability** | Prototype hybrid search, heuristic reranker, no citation verification | Dimension-consistent embeddings, accurate per-page PDF metadata, true RRF fusion, cross-encoder/LLM reranking, claim-level citation validation |

---

## 3. Core Architectural Pillars

1. **Student-Facing Information Portal (Next.js / React / Tailwind CSS)**
   - Dedicated, browsable sections for College Overview, Academics & Departments, Circulars & Announcements, Exam Notifications, Hostel Rules & Facilities, Bus Routes & Timings, Campus Labs & Library, and Important Contacts.
   - Built-in authenticated Official PDF & Document Viewer.
2. **Secure Administration & Content Publishing Dashboard**
   - Role-locked admin/management portal for uploading, tagging, reviewing, publishing, versioning, and archiving official college documents and structured portal notices.
   - Analytics & Knowledge Gap monitoring to surface unanswered student questions.
3. **Institutional Content Management System (MongoDB / Mongoose)**
   - Extends `KnowledgeBase`, `Document`, `DocumentVersion`, and `DocumentChunk` with structured college portal entities (notices/circulars, routes, contacts, facilities) and publication states.
4. **Grounded AI & RAG Engine (Node.js / Express / Gemini / OpenRouter / Atlas Vector Search)**
   - Accurate per-page ingestion, dimension-locked embeddings, true RRF hybrid search, short-term-preserving keyword search, claim-level citation validation, and resilient SSE streaming.

---

## 4. Phased Execution Overview

- **Phase 0 (Complete):** Repository recovery, full-stack & AI/RAG audit, risk verification, and baseline documentation.
- **Phase 1 (Complete):** Security & Environment Hardening (locked down public registration role escalation, protected `/uploads`, enforced `JWT_SECRET` & env validation, added rate limiting to `/api/chat/stream`).
- **Phase 2 & 2.1 (Complete):** RAG & Ingestion Accuracy Fixes (per-page PDF metadata, unified 768-dim Gemini embeddings, true RRF sorting, short-term keyword preservation, staged/atomic chunk swap, worker lock recovery, claim-level citation validation, Atlas Vector Search live index).
- **Phase 3 & 3.5 (Complete):** Student Information Portal across 9 sections, private Supabase Storage (`campusiq-documents`), explicit document publishing lifecycle (`IN_REVIEW` -> `PUBLISHED`), student document privacy (`403` on original files), and citation-free student AI presentation.
- **Phase 4 (Complete):** Admin Content Management System, Review Queue, Governance `AuditLog`, non-destructive `pendingRevision` workflow, and admin-only user/role provisioning.
- **Phase 4.5 (Complete):** Deterministic extraction of 21 verified `DRAFT` `PortalEntry` records from the 4 real `campusIQ` admissions/courses/transport documents, duplicate & quality detection, verification state enforcement (`EXTRACTED`/`VERIFIED`/`INCOMPLETE`/`REJECTED`), cross-source RAG deduplication, global student `/api/portal/search`, and admin completeness readiness dashboard.
- **Phase 5 (Next — Awaiting Approval):** Playwright E2E test suite, GitHub Actions CI, per-user rate limiter keying, and timeout tuning.
