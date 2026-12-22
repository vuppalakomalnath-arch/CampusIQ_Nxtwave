# CampusIQ — Phase 1: Security & Environment Hardening Report

**Branch:** `phase-1-security-hardening`  
**Base Commit:** `8ee0dde24f09869b6a1bba7ae9b75ac898d288f5`  
**Status:** Implemented & Verified  

---

## 1. Verified Vulnerabilities & Root Causes

1. **Public Registration Role Escalation (Critical)**
   - **Root Cause:** `server/src/routes/authRoutes.js` allowed `role` in `['student', 'faculty', 'admin']`, `server/src/controllers/authController.js` passed `req.body.role` directly to `authService.registerUser`, `server/src/services/authService.js` persisted `role: role || 'student'`, and `client/src/pages/register.js` rendered a Role dropdown. Additionally, `authController.js` never called `validationResult(req)`, so `express-validator` rules were ignored.
   - **Fix:** Locked `authService.registerUser` to `role: 'student'`, removed `role` destructuring in `authController.register`, removed `role` from `registerValidation` in `authRoutes.js`, enforced `validationResult(req)` in `authController.register` and `authController.login`, and removed the Role dropdown from `client/src/pages/register.js`.

2. **Unauthenticated Public Access to Uploaded Documents (Critical)**
   - **Root Cause:** `server/src/app.js` mounted `app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')))`, exposing all uploaded documents publicly without authentication, role checks, or publication status checks. `storageService.js` also resolved paths without verifying containment inside `STORAGE_LOCAL_PATH`.
   - **Fix:** Removed static `/uploads` middleware in `server/src/app.js`. Added `resolveSafePath` and `getFileStream` in `server/src/services/storageService.js` to block path traversal. Added `getAuthorizedDocumentFile` in `server/src/services/documentService.js`, `getDocumentFile` in `server/src/controllers/documentController.js`, and `GET /api/documents/:id/file` in `server/src/routes/documentRoutes.js` (before `authorize('admin', 'faculty')`). Students can only access `READY` documents in `active` Knowledge Bases whose `allowedRoles` includes `'student'`.

3. **Hardcoded JWT Secret Fallback & Missing Env Validation (Critical / High)**
   - **Root Cause:** `server/src/config/env.js` defaulted `JWT_SECRET` to `'campusiq_jwt_secret_dev_key_2026'` and `MONGODB_URI` to `' '` (a single space) with no startup validation.
   - **Fix:** Implemented `validateEnv(source)` in `server/src/config/env.js` to fail fast when `MONGODB_URI` is missing/invalid, `JWT_SECRET` is empty or uses a known placeholder, `JWT_SECRET` is `< 32` characters in `production`, or `PORT` is invalid. Updated `server/.env.example` with safe placeholders.

4. **Missing Rate Limiting on Streaming Chat Endpoint (Medium)**
   - **Root Cause:** `server/src/routes/chatRoutes.js` applied `chatLimiter` to `POST /api/chat` but omitted it on `GET /api/chat/stream`.
   - **Fix:** Applied `chatLimiter` after `protect` and before `chatController.streamChatMessage` on `GET /api/chat/stream`, returning HTTP `429` JSON before SSE headers are written.

---

## 2. Files Modified & Created

- **Modified:**
  - `server/src/routes/authRoutes.js`
  - `server/src/controllers/authController.js`
  - `server/src/services/authService.js`
  - `client/src/pages/register.js`
  - `server/src/app.js`
  - `server/src/services/storageService.js`
  - `server/src/services/documentService.js`
  - `server/src/controllers/documentController.js`
  - `server/src/routes/documentRoutes.js`
  - `server/src/config/env.js`
  - `server/.env.example`
  - `server/src/routes/chatRoutes.js`
  - `server/package.json`
- **Created:**
  - `server/tests/phase1.security.test.js`
  - `docs/PHASE_1_SECURITY_REPORT.md`

---

## 3. API & Configuration Changes

- **Removed:** Public `GET /uploads/*` static file serving.
- **Added:** `GET /api/documents/:id/file` (requires `Authorization: Bearer <token>`, supports `?download=1` for `Content-Disposition: attachment`).
- **Changed:** `POST /api/auth/register` now ignores any client-supplied `role` and always provisions `student` accounts; invalid payloads return HTTP `400` with validation errors.
- **Environment:** `MONGODB_URI` and `JWT_SECRET` are strictly required at startup (no default fallbacks). In `production`, `JWT_SECRET` must be at least 32 characters. No database schema migrations were required.

---

## 4. Tests & Verification Executed

- **Backend Regression Suite (`cd server && npm test`):** `node --test tests/*.test.js` — **16/16 tests passed (5 suites, 0 failed, 0 skipped)** covering env/JWT validation, registration role escalation & validation, `/uploads` removal, authenticated document access (student published/unpublished/restricted, admin access, unauthorized management operations, path traversal), and `chatLimiter` on both `POST /api/chat` and `GET /api/chat/stream`.
- **Backend Startup Validation:** Verified `node src/server.js` with empty `MONGODB_URI` and `JWT_SECRET` fails fast with `[Config Error] Invalid environment configuration`.
- **Frontend Production Build:** Verified via `cd client && npm run build`.

---

## 5. Remaining Security Risks (Deferred to Later Phases)

- **Admin/Management Provisioning UI:** Currently `admin`/`faculty` accounts are seeded (`server/src/scripts/seed.js`) or created in DB directly; an admin user-management endpoint/UI can be added in Phase 4.
- **Client-side JWT Storage:** `client/src/store/authStore.js` and `api.js` still store JWTs in `localStorage` rather than `HttpOnly` cookies (kept for API contract compatibility).
- **No Automated Frontend E2E Tests / CI:** Deferred to Phase 4.
