# CampusIQ — Pending Items Tracker

This tracker is maintained across all development phases. Items are never marked complete without verification, and deferred items remain separated from active phase blockers.

---

## Master Tracking Table

| Item | Phase | Status | Reason | Planned Completion |
| :--- | :---: | :--- | :--- | :--- |
| **Atlas Vector Search index (`college_documents_vector_index`)** | Phase 2 | **Completed** | Created programmatically on Atlas `documentchunks` (`768` dims, cosine), reached `READY`/`queryable: true`, verified `$vectorSearch` at `79ms` (`cosineFallbackCalled: false`) | Phase 2 Finalization *(Done)* |
| **OpenRouter live integration test** | Deferred | **Deferred** | No OpenRouter account/API key configured | After Phase 6, if needed |
| **Redis / BullMQ multi-process worker recovery test** | Deferred | **Deferred** | Requires live Redis server and multi-process worker setup | After Phase 6 |
| **Admin editorial publishing workflow (`DRAFT` / `IN_REVIEW` / `PUBLISHED`) & management portal** | Phase 4 | **Pending** | Phase 3 focuses on Student Portal; admin publishing UI & approval workflow belong to Phase 4 | Phase 4 |
| **Remaining E2E Playwright UI & production deployment checks** | Phases 4–6 | **Pending** | Depends on Phase 3–5 implementation | Before final deployment |

---

## Categorized Tracking

### 1. Bugs & Minor Hardening Items Discovered
- **`geminiProvider.js` 8000ms non-streaming timeout (`Low`):** Observed one `8000ms` timeout during `summaryGenerator` with `gemini-2.5-flash` (fell back gracefully to text excerpt without failing ingestion). Tracked for tuning in Phase 4/5.
- **`documentRoutes.js` faculty KB scoping & `updateDocument` allowlisting (`Medium`):** Faculty role on management endpoints should be scoped by `KnowledgeBase.allowedRoles` and `updateDocument` should allowlist mutable fields (Phase 4).
- **`storageService.resolveSafePath('.')` & `getDocumentFile` stream cleanup (`Low`):** Guard `relative === ''` (directory) and `res.headersSent` / `res.on('close')` stream destruction (Phase 4).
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
- **Database State (`campusIQ`):** `1` active KB (`college-details`), `4` `READY` documents (`Admissions`), `44` `ACTIVE` chunks, and `0` `PortalEntry` records (`PortalEntry` population & admin publishing belong to Phase 4).
