# CampusIQ — Master Plan

**Document Status:** Phase 0 (Recovery & Audit Complete)  
**Repository:** `https://github.com/vuppalakomalnath-arch/CampusIQ_Nxtwave.git`  
**Branch:** `main` (`8ee0dde24f09869b6a1bba7ae9b75ac898d288f5`)  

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

- **Phase 0 (Current — Complete):** Repository recovery, full-stack & AI/RAG audit, risk verification, and baseline documentation.
- **Phase 1 (Immediate Next):** Security & Environment Hardening (lock down public registration role escalation, protect `/uploads`, enforce `JWT_SECRET` & env validation, add rate limiting to `/api/chat/stream`).
- **Phase 2:** RAG & Ingestion Accuracy Fixes (fix PDF page metadata, unify embedding dimensions, fix RRF sorting, preserve short technical terms in keyword search, harden reprocessing/versioning, add claim-level citation validation).
- **Phase 3:** Student Portal & Official Document Viewer (build structured college information pages, authenticated PDF/document viewer, circulars & exam notice feeds, transport/hostel/contacts directories).
- **Phase 4:** Admin Publishing Workflow, Automated Testing & CI/CD (approval/publish states, Jest/Supertest & Playwright test suites, GitHub Actions CI).
