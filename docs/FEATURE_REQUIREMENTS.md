# CampusIQ — Feature Requirements

This document maps the 12 required **College Student Information Portal** capabilities against the current codebase (verified in Phase 0) and defines what is required to close each gap.

---

## Capability Gap Matrix

| # | Required Capability | Current Status | What Exists Today | What Is Missing / Required |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **College overview and general information** | **Partial** | Landing page (`/`) and `/dashboard` welcome banner; generic `KnowledgeBase` model | Dedicated College Overview portal page with verified institution profile, vision, accreditation, campus map/summary, and quick links |
| 2 | **Academic information and departments** | **Partial** | `KnowledgeBase` & `Document` have `department` field; `seed-docs/computer-science-dept.txt` & `academics-examination.txt` | Structured Department & Academic Programs directory (programs, syllabi, HODs, academic calendar, credit/attendance rules) |
| 3 | **College circulars and announcements** | **Missing** | Documents can be uploaded generically to KBs | Dedicated Circulars & Announcements feed with publish date, effective/expiry dates, category tags, priority/pinned flags, and PDF attachment |
| 4 | **Examination notifications and academic updates** | **Partial** | `academics-examination.txt` in seed docs; `Examination Cell` department option | Dedicated Examination Cell portal section (exam timetables, hall ticket/revaluation notices, academic calendar updates) |
| 5 | **Hostel information, rules and facilities** | **Partial** | `seed-docs/hostel-campus-life.txt`; `Hostel & Student Affairs` department option | Structured Hostel portal section (boys/girls hostels, rules, curfew timings, mess/facilities, warden contacts, fee schedule) |
| 6 | **College transportation, bus routes, stops and timings** | **Missing** | None | Dedicated Transportation portal section with searchable/filterable bus routes, stops, pickup timings, and transport coordinator contacts |
| 7 | **Campus facilities, laboratories and library information** | **Missing** | None (only generic KB support) | Dedicated Campus Facilities directory (library hours/rules, laboratories, sports/medical/IT services) |
| 8 | **Important contacts and student services** | **Missing** | None (contacts only appear inside unstructured text docs) | Structured Directory of Important Contacts & Student Services (Admin Office, Exam Cell, Hostel Wardens, Placement Cell, Anti-Ragging, Grievance, Medical) |
| 9 | **Official PDF and document viewing** | **Missing** | `SourceCard.jsx` shows text snippet; `/uploads` is raw static middleware | Authenticated, role-checked Official Document & PDF Viewer (in-browser PDF preview, page jump to cited page, metadata & version info, secure download) |
| 10 | **AI-powered question answering using verified college info** | **Implemented (Needs Hardening)** | Hybrid vector + keyword RAG pipeline (`ragPipeline.js`), SSE streaming (`chatStream.js`), voice I/O | Fix embedding dimension consistency, short-term keyword search, true RRF, reranking, and streaming error/fallback handling |
| 11 | **Source citations and references for AI answers** | **Partial** | `SourceCard.jsx` & `contextBuilder.js` attach chunk references | Fix PDF page number accuracy (`pageNumber` bug) and implement claim-level citation validation in `ragPipeline.js` |
| 12 | **Secure administration and content publishing** | **Partial (Insecure)** | `/admin/*` pages, document upload, versioning, KB management, analytics | Fix critical auth/upload security flaws (registration role escalation, public `/uploads`, JWT fallback), add review/publish workflow & audit trail |

---

## Non-Functional & Security Requirements

1. **Role Separation:** Public registration must only create `student` accounts. `admin` and `faculty`/management accounts must be provisioned by an existing admin or secure bootstrap.
2. **Authenticated Document Access:** All uploaded files must be served only after JWT + role/KB authorization checks.
3. **Environment & Secret Safety:** Startup must fail fast if `MONGODB_URI` or `JWT_SECRET` (in production) is missing.
4. **Automated Verification:** Unit, integration, and E2E tests must cover auth, RBAC, RAG retrieval, ingestion idempotency, and portal workflows.
