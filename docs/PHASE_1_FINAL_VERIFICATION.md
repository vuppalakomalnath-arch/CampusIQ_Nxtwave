# CampusIQ — Phase 1 Final Security Verification

**Date:** 2026-12-22  
**Branch:** `phase-1-security-hardening`  
**Base Commit:** `8ee0dde24f09869b6a1bba7ae9b75ac898d288f5`  
**Overall Verdict:** **Approved with documented caveats / minor follow-ups** (all 4 Phase 1 target vulnerabilities are remediated and verified against code and tests; schema-level per-document publishing and real-DB integration tests are documented gaps below).

---

## 1. Document Publishing Authorization Verification

### Files & Functions Inspected
- `server/src/models/Document.js` (`documentSchema`)
- `server/src/models/DocumentVersion.js` (`documentVersionSchema`)
- `server/src/models/KnowledgeBase.js` (`knowledgeBaseSchema`)
- `server/src/services/documentService.js` (`getDocuments`, `getDocumentById`, `getAuthorizedDocumentFile`, `updateDocument`, `deleteDocument`)
- `server/src/controllers/documentController.js` (`getDocumentFile`, `updateDocument`)
- `server/src/routes/documentRoutes.js`
- `server/src/services/knowledgeBaseService.js` (`getAccessibleKnowledgeBases`, `getKnowledgeBaseById`)
- `server/src/controllers/knowledgeBaseController.js`
- `client/src/components/Chat/SourceCard/SourceCard.jsx`, `client/src/components/Chat/SourceHighlight/SourceHighlight.jsx`, `client/src/pages/admin/documents/index.js`, `client/src/pages/admin/documents/[id].js`, `client/src/pages/admin/documents/upload.js`, `client/src/pages/knowledge-bases/index.js`

### Findings
1. **Does `Document` have an explicit publishing state?**
   - **No.** `Document.status` enum is `['UPLOADED', 'PROCESSING', 'READY', 'FAILED', 'ARCHIVED']`. `READY` indicates that ingestion/indexing (`ingestionService.processDocument`) succeeded—not editorial approval/publishing.
2. **Does `KnowledgeBase` provide equivalent document-level publishing authorization?**
   - **Partially (collection-level only), not equivalently at the document level.**
   - `documentService.getAuthorizedDocumentFile` enforces three conditions for `student`:
     1. `doc.knowledgeBase` exists and `kb.status === 'active'`
     2. `kb.allowedRoles.includes('student')`
     3. `doc.status === 'READY'`
   - Therefore, **`READY` status alone does NOT grant student access**: a `READY` document inside an `inactive`/`archived` KB or a KB without `'student'` in `allowedRoles` returns HTTP `403`. Similarly, `UPLOADED`, `PROCESSING`, `FAILED`, and `ARCHIVED` documents return `403` for students.
   - **Limitation:** Any document uploaded into an `active` student-allowed KB automatically transitions to `READY` upon ingestion completion, with no per-document `DRAFT` / `IN_REVIEW` hold. Supporting per-document editorial publishing in Phase 3/4 will require adding a schema field (e.g., `publishStatus: ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'ARCHIVED']` and `publishedAt` on `Document`, plus a migration for existing `READY` records).
3. **Management / Faculty access:**
   - `admin` can access all document management routes and `GET /api/documents/:id/file`.
   - `faculty` can access `GET /api/documents/:id/file` only when `kb.status === 'active'` and `kb.allowedRoles.includes('faculty')`. However, `documentRoutes.js` lines 47–57 grant `authorize('admin', 'faculty')` to `GET /api/documents`, `GET /api/documents/:id`, `PUT /api/documents/:id`, and `DELETE /api/documents/:id` without KB `allowedRoles` filtering, and `updateDocument` passes `req.body` directly to `Document.findByIdAndUpdate` without field allowlisting.
   - Also note `knowledgeBaseService.getKnowledgeBaseById` checks `kb.allowedRoles.includes(user.role)` for non-admins but does not check `kb.status === 'active'`.
4. **Frontend preview/download flows:**
   - Verified across all files in `client/src/`: **no frontend component currently links to `/uploads` or exposes raw file URLs.** No student PDF/document viewer exists yet (scheduled for Phase 3, which must use `GET /api/documents/:id/file` with Bearer auth).

---

## 2. File Storage Security Verification

### Files & Functions Inspected
- `server/src/app.js`
- `server/src/services/storageService.js` (`resolveSafePath`, `getFileStream`, `getFileBuffer`, `deleteFile`)
- `server/src/controllers/documentController.js` (`getDocumentFile`)

### Findings
- **Public `/uploads` removed:** `app.use('/uploads', express.static(...))` has been removed from `server/src/app.js`; requests to `/uploads/<filename>` fall through to `notFound` (`404`).
- **Path traversal protection:** `storageService.resolveSafePath` resolves `storageLocation` relative to `this.uploadDir` (`STORAGE_LOCAL_PATH`) and rejects paths where `path.relative(baseDir, resolvedPath)` starts with `'..'` or is absolute (HTTP `403`, `'Access denied: invalid file path'`). Error messages do not disclose `this.uploadDir` or filesystem paths.
- **Response headers:** `getDocumentFile` sanitizes `doc.originalFilename`, sets `Content-Type`, `Content-Disposition` (`inline` or `attachment`), `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
- **Minor edge cases observed (not modified during verification):**
  1. In `resolveSafePath`, passing `'.'` resolves to `baseDir` itself (`relative === ''`), which passes `existsSync` and would fail with `EISDIR` when streamed.
  2. `resolveSafePath` uses `path.resolve`, not `fs.realpathSync`, so it does not resolve symlinks if any were ever created inside `uploads/`.
  3. In `documentController.getDocumentFile`, `fileStream.on('error', (err) => next(err))` runs after `res.setHeader(...)` and `fileStream.pipe(res)`. If a read error occurs mid-stream after headers are sent, `errorHandler` would attempt `res.status(...).json(...)` without a `res.headersSent` guard; additionally, `res.on('close', ...)` does not explicitly call `fileStream.destroy()`.

---

## 3. Registration Security Verification

### Files & Functions Inspected
- `server/src/routes/authRoutes.js` (`registerValidation`, `loginValidation`)
- `server/src/controllers/authController.js` (`register`, `login`)
- `server/src/services/authService.js` (`registerUser`)
- `server/src/scripts/seed.js` (`seedData`)
- `client/src/pages/register.js` (`Register`)

### Findings
- **Client-supplied roles ignored & forced to `student`:** `registerValidation` no longer accepts `role`; `authController.register` does not extract `role` from `req.body`; `authService.registerUser` hardcodes `role: 'student'`; `client/src/pages/register.js` no longer renders a role selector or sends `role`.
- **Input validation enforced:** Both `authController.register` and `authController.login` call `validationResult(req)` and return HTTP `400` with `{ success: false, message, errors }` on invalid data.
- **Trusted provisioning intact:** `server/src/scripts/seed.js` creates `admin@campusiq.edu`, `faculty@campusiq.edu`, and `student@campusiq.edu` directly via `User.create(...)`, unaffected by `authService.registerUser`.

---

## 4. Rate Limiting Verification

### Files & Functions Inspected
- `server/src/routes/chatRoutes.js`
- `server/src/middlewares/rateLimiter.js` (`chatLimiter`)
- `server/src/controllers/chatController.js` (`sendChatMessage`, `streamChatMessage`)
- `client/src/services/chatStream.js` (`sendStreamChat`)

### Findings
- **Actual route definitions in `server/src/routes/chatRoutes.js`:**
  - Standard chat: `POST /api/chat` -> `protect`, `chatLimiter`, `chatController.sendChatMessage`
  - Streaming chat: `GET /api/chat/stream` -> `protect`, `chatLimiter`, `chatController.streamChatMessage` *(note: the Phase 1 specification referenced `POST /api/chat/stream`, whereas the actual codebase uses `GET /api/chat/stream` matching `client/src/services/chatStream.js`)*
- **Execution before SSE headers:** `chatLimiter` executes after `protect` and before `streamChatMessage`, so rate-limited requests return HTTP `429` JSON (`{ success: false, message: '...' }`) before `Content-Type: text/event-stream` or `res.flushHeaders?.()` runs.
- **Usability note:** `chatLimiter` allows 20 requests/minute per IP (`windowMs: 60000`, `max: 20`), shared between `POST /api/chat` and `GET /api/chat/stream`. Under shared campus NAT IPs, multiple concurrent students would share the same IP bucket unless keyed by `req.user._id` in a later hardening pass.

---

## 5. Test Quality Review (`server/tests/phase1.security.test.js`)

Total: **16 tests across 5 suites** (`node:test` + `node:assert/strict`).

| Category | Count | Test Cases | Real vs. Mocked Dependencies |
| :--- | :---: | :--- | :--- |
| **Pure Unit Tests** | **4** | `1.1` missing env, `1.2` placeholder `JWT_SECRET`, `1.3` prod `JWT_SECRET` length, `3.8` `resolveSafePath` traversal | Real `validateEnv` & `storageService.resolveSafePath`; no DB or HTTP. |
| **Mocked HTTP / Express Integration Tests** | **12** | `2.1–2.4` registration & validation, `3.1` `/uploads` 404, `3.2–3.7` document auth & admin denial, `4.1` chat + stream rate limiting | Real Express app, `protect`/`authorize`, `express-validator`, `express-rate-limit`, real JWT sign/verify, and real disk file streaming in `3.3`/`3.6`; **Mongoose (`User`, `Document`) and `chatService.processChatMessage` are stubbed in-memory.** |
| **Real DB + E2E Integration Tests** | **0** | None | **Not tested** against a live MongoDB instance, Multer disk upload -> DB persistence -> file download lifecycle, or frontend UI (`register.js`). |

### Specific Untested Scenarios
1. Real MongoDB queries (`User.create` password hashing, `Document.findById().populate('knowledgeBase')`, invalid `ObjectId` `CastError` handling).
2. Explicit test cases for `Document.status === 'ARCHIVED'` and `KnowledgeBase.status === 'inactive'` / `'archived'` (verified by code inspection in `documentService.js`, not dedicated test cases).
3. `storageService.resolveSafePath('.')` (`relative === ''`) and mid-stream read error after `headersSent`.
4. Automated frontend UI / E2E tests for `client/src/pages/register.js`.

---

## 6. Executed Commands & Results

1. **Backend Full Test Suite:** `cd CampusIQ/server && npm test` (`node --test tests/*.test.js`)
   - **Result:** Exit code `0` — **16/16 passed**, 5 suites, 0 failed, 0 skipped.
2. **Targeted Document-Access Tests:** `cd CampusIQ/server && node --test --test-name-pattern="Document Storage" tests/phase1.security.test.js`
   - **Result:** Exit code `0` — **8/8 passed**, 0 failed, 0 skipped.
3. **Frontend Production Build:** `cd CampusIQ/client && npm run build` (`next build`)
   - **Result:** Exit code `0` — compiled in `2.5s`, linting & type validity passed, all 17 static pages generated cleanly.
4. **Git Checks:** `git status` and `git diff --stat`
   - **Result:** Branch `phase-1-security-hardening`; 13 tracked files modified (`232 insertions(+), 89 deletions(-)`), untracked `docs/` (including all 5 Phase 0 docs intact) and `server/tests/`. Nothing committed or pushed.

---

## 7. Remaining Security Gaps & Verdict

- **Remaining Gaps:**
  1. Per-document publishing workflow (`DRAFT` / `IN_REVIEW` / `PUBLISHED`) requires a `Document` schema field + migration in Phase 3/4.
  2. `documentRoutes.js` / `documentService.js` should scope `faculty` document listing/editing/deleting to permitted Knowledge Bases and allowlist fields in `updateDocument`.
  3. Tighten `resolveSafePath` (`relative === ''` / symlinks) and `getDocumentFile` (`pipeline` / `res.headersSent` error handling).
  4. Rate limiter keys by IP rather than `req.user._id` on authenticated chat routes.
  5. No real-MongoDB integration tests or frontend E2E tests yet (planned for Phase 4).
- **Approval Status:** **Phase 1 is verified and approved to proceed to Phase 2**, with the minor hardening items above tracked for Phase 2–4.
