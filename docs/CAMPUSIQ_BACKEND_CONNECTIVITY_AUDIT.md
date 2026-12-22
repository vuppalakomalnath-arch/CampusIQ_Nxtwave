# CampusIQ — Phase 3 Backend, Render & MongoDB Connectivity Audit

**Audit Date:** 2026-12-23  
**Git Branch:** `phase-3-student-portal` (diagnostic only; no uncommitted Phase 3 files altered, no `.env` files modified, no production records changed)  
**Scope:** Environment configuration, local backend, deployed Render backend, MongoDB Atlas connectivity & collection counts, Portal API data & authorization, frontend-to-backend integration, and safe test verification.

---

## Executive Summary & Classification Matrix

| Area | Classification | Summary Finding |
|---|---|---|
| Local Frontend API Configuration | **PASS** | `client/.env.local` points to `http://localhost:5000/api`; error states show explicit banners instead of fake empty states. |
| Local Backend Health & Auth | **PASS** | `GET /api/health` returns `200` (`4 ms`); `POST /api/auth/login` validates input (`400`); unauthenticated `/api/portal/*` rejects with `401`. |
| Portal API Routes (11 Endpoints) | **PASS** | All 11 routes in `server/src/routes/portalRoutes.js` execute and return `200` (`25–45 ms`) for authenticated students (`0` records on connected DB). |
| MongoDB Atlas Cluster Connection | **PASS** | Connected cleanly to `ac-aya6ipx-shard-00-02.tls1gpx.mongodb.net` (`2398 ms`). |
| Database Selection (`MONGODB_URI`) | **FAIL** | `server/.env` omits the database name (`/`), routing Mongoose to empty `test` (`0` docs/KBs/entries) instead of populated `campusIQ` (`4` docs, `1` KB, `5` users). |
| `PortalEntry` Content Availability | **WARNING** | `portalentries` collection has **0 documents in both `test` and `campusIQ`**, so structured portal sections naturally render empty states. |
| Atlas Vector Search on `campusIQ` | **WARNING** | `college_documents_vector_index` was created on `test.documentchunks`, **not** `campusIQ.documentchunks`, and 44 legacy chunks lack `isSemanticEmbedding`/`embeddingDimension`. |
| Document Publishing Model | **WARNING** | `Document` uses `status: 'READY'` + active KB `allowedRoles`; no separate `isPublished` flag exists yet for `READY`-vs-published separation. |
| Render Backend (`https://campusiq-api-e9ai.onrender.com`) | **FAIL** | Live service `campusIQ-api` (`main` @ `8ee0dde`, 4 months old) crashes on wake with `bad auth : authentication failed` (outdated Atlas credentials in Render `MONGODB_URI`). |
| MongoDB Atlas Network Access | **PASS** | Verified in Atlas UI (`Cluster0`): `0.0.0.0/0` (**Active**), allowing Render & local connections. |
| Render Environment Variables | **WARNING** | All 8 keys present (`CLIENT_URL`, `EMBEDDING_PROVIDER`, `GEMINI_API_KEY`, `JWT_SECRET`, `MONGODB_URI`, `NODE_ENV`, `PORT`, `VECTOR_INDEX_NAME`); `MONGODB_URI` targets `/campusIQ`, but its DB password/credentials fail auth on Atlas. |
| Deployed Vercel Env Vars | **NOT VERIFIED** | Vercel Dashboard was not opened/inspected; only local `client/.env.local` verified. |

---

## 1. Environment Configuration Findings

### Files Inspected
- `antigravity.env`: **Not present** in either `CampusIQ_project/` or `CampusIQ/` (`Test-Path` returned `False` for both). If maintained outside the workspace, it is not loaded by the backend or frontend at runtime.
- `CampusIQ/server/.env` *(loaded at runtime by `server/src/config/env.js`)*
- `CampusIQ/server/.env.example`
- `CampusIQ/client/.env.local` *(loaded by Next.js during local dev/build)*
- `CampusIQ/client/.env.example`
- `CampusIQ/render.yaml`

### Runtime Variable Mapping (Credentials Redacted)

| Variable | Where Defined / Loaded | Current Runtime Value / State | Notes |
|---|---|---|---|
| `MONGODB_URI` | `server/.env` -> `server/src/config/env.js` | `mongodb+srv://***@cluster0.tls1gpx.mongodb.net/?appName=Cluster0` | **Path is `/`** — no database name specified, so Mongoose defaults to **`test`**. |
| `PORT` | `server/.env` -> `env.js` | `5000` | Matches local frontend `NEXT_PUBLIC_API_URL`. |
| `CLIENT_URL` | `server/.env` -> `app.js` CORS | `http://localhost:3000` | Localhost and `campus-iq-nxtwave-*.vercel.app` previews also allowed in `app.js`. |
| `JWT_SECRET` | `server/.env` -> `env.js` | Set (non-placeholder) | Validated on startup. |
| `GEMINI_API_KEY` | `server/.env` -> `env.js` | Set | Used for generation & Gemini embeddings. |
| `GEMINI_MODEL` | `server/.env` | `gemini-3.5-flash` (resolved at runtime to `gemini-2.5-flash`) | Differs from `server/.env.example` (`gemini-2.5-flash`). |
| `EMBEDDING_PROVIDER` / `EMBEDDING_MODEL` | `server/.env` | `gemini` / `text-embedding-004` (resolved to `gemini-embedding-001`) | Canonical 768-d model enforced in Phase 2. |
| `VECTOR_INDEX_NAME` | `server/.env` | `college_documents_vector_index` | Matches `vectorStoreService.js`. |
| `OPENROUTER_API_KEY` / `REDIS_URL` | `server/.env` | Not configured | Deferred / optional. |
| `NEXT_PUBLIC_API_URL` | `client/.env.local` -> `client/src/services/api.js` | `http://localhost:5000/api` | Local Next.js points to local backend, not Render. |
| `NEXT_PUBLIC_SOCKET_URL` | `client/.env.local` | `http://localhost:5000` | Matches local backend port. |

---

## 2. Local Backend Connectivity Status — **PASS**

Tested in-process via `server/src/app.js` bound to an ephemeral loopback port (`127.0.0.1`) against the configured Atlas connection (`server/.env`):

| Endpoint | Method | Auth | HTTP Status | Latency | Sanitized Response Structure / Keys |
|---|---|---|---|---|---|
| `/` | GET | None | `404` | `14 ms` | `["success","message"]` -> `{"success":false,"message":"Not Found - /"}` (no root `/` handler defined) |
| `/api/health` | GET | None | `200` | `4 ms` | `["status","system","timestamp","uptimeSeconds","environment"]` -> `status: "online"` |
| `/api/health/db` | GET | None | `404` | `16 ms` | `["success","message"]` -> Endpoint not implemented in `app.js` |
| `/api/auth/login` | POST | None | `400` | `30 ms` | Validation check (`{}`) -> `{"success":false,"message":"Valid email is required","errors":[...]}` |
| `/api/portal/dashboard` | GET | None | `401` | `16 ms` | `{"success":false,"message":"Not authorized to access this route. Please log in."}` |

Note: The local background `server` (`task-579`) and `client` (`task-580`) daemons were stopped cleanly (`CANCELED`) as requested.

---

## 3. Render Backend Connectivity Status — **FAIL**

### Service Inspection via Chrome DevTools (`dashboard.render.com`)
In Render Workspace (`My project -> Production`), two services exist:
- **`campusIQ-api` (`srv-da666ov40ujc73cpntig`) — Live / Active Web Service (Oregon, Free tier)**
  - **Actual Live URL:** `https://campusiq-api-e9ai.onrender.com` *(differing from the placeholder `https://campusiq-api.onrender.com` in `README.md`)*
  - **GitHub Source / Branch:** `vuppalakomalnath-arch/CampusIQ_Nxtwave`, branch **`main`** (`rootDir: server`, `buildCommand: npm install`, `startCommand: node src/server.js`, Auto-Deploy enabled).
  - **Last Deployed Commit:** `8ee0dde` (`4mo ago` — *Refactor CORS to support dynamic origin validation*). Phase 1, Phase 2, Phase 2.1, and Phase 3 (`phase-3-student-portal`) have **not** been merged to `main` or deployed to Render.
- **`campusiq-api` (`srv-da66393ncjis73aqcme0`) — Duplicate Service (`Failed deploy`, 4 months ago)**

### Render Crash & Endpoint Behavior
Probing the old `README.md` placeholder (`https://campusiq-api.onrender.com`) returned timeouts / Express HTML `404`.
Probing the **real** Render URL (`https://campusiq-api-e9ai.onrender.com`) triggered cold-start wakeup (`Exited with status 1` on instance `nnrj9` at `12:44 AM`), and Render service logs showed the exact startup failure:
```text
==> Running 'node src/server.js'
[Database] MongoDB Connection Error: bad auth : authentication failed
[Server Start Error]: bad auth : authentication failed
```
Because `MONGODB_URI` on Render has outdated MongoDB credentials, the Render backend crashes during boot before serving `/api/health` or API routes.

### Render Environment Variables Verified (`campusIQ-api`)
All 8 expected keys exist in Render:
- `MONGODB_URI`: **Verified to specify `/campusIQ?appName=Cluster0`** on `cluster0.tls1gpx.mongodb.net` *(correctly targets `campusIQ`, unlike local `server/.env`, **but** contains stale/invalid auth credentials causing `bad auth`).*
- `CLIENT_URL`, `EMBEDDING_PROVIDER`, `GEMINI_API_KEY`, `JWT_SECRET`, `NODE_ENV`, `PORT`, `VECTOR_INDEX_NAME`: All **present** (secret values remain masked for user review).

---

## 3A. MongoDB Atlas UI Verification (`Cluster0`, AWS Mumbai `ap-south-1`) — **PASS (Network) / WARNING (Index)**

Verified directly in MongoDB Cloud UI via Chrome DevTools:
- **Network Access (`IP Access List`):** **PASS** — `0.0.0.0/0` (`includes your current IP address`) is **Active** (plus two auto-setup `/32` entries). Render is NOT blocked by Atlas IP firewall.
- **Search & Vector Search (`Cluster0`):** M0 free cluster uses **2 of 3** available search index slots:
  1. `sample_mflix.movies` (`default`, `search`, `READY`)
  2. `test.documentchunks` (`college_documents_vector_index`, `vectorSearch`, `READY`)
  - **`campusIQ.documentchunks` has NO Vector Search index** yet (1 free slot remains, or the `test.documentchunks` index can be removed after creating the index on `campusIQ.documentchunks`).

---

## 4. MongoDB Atlas Connectivity & Database Counts — **FAIL (DB Mismatch)**

### Connection Trace (`server/src/config/db.js`)
- `connectDB()` succeeded in `2398 ms` (`readyState === 1`) against `ac-aya6ipx-shard-00-02.tls1gpx.mongodb.net` (cluster `cluster0.tls1gpx.mongodb.net`).
- **Actual selected database (`mongoose.connection.name`):** `test`
- **Databases present on the cluster (`admin.listDatabases`):**
  1. `campusIQ` (`1,564,672` bytes) — **Actual populated CampusIQ database**
  2. `test` (`954,368` bytes) — **Database currently selected by `server/.env`**
  3. `sample_mflix` (`149,696,512` bytes) — MongoDB sample dataset
  4. `admin`, `local`

### Collection Counts Comparison (`test` vs. `campusIQ`)

| Collection | `test` DB (Currently Connected) | `campusIQ` DB (Existing Data) |
|---|---|---|
| `users` | **1** (`student`: 1) | **5** (`admin`: 1, `student`: 4) |
| `knowledgebases` | **0** | **1** (`slug: "college-details"`, `status: "active"`, `allowedRoles: ["student","faculty","admin"]`, `documentCount: 4`) |
| `documents` | **0** | **4** (all `status: "READY"`, `department: "Admissions"`, chunk counts: `16, 11, 8, 9`) |
| `documentchunks` | **0** | **44** (all `status: "ACTIVE"`, 768-d vectors; missing `isSemanticEmbedding`/`embeddingDimension`/`embeddingModel`) |
| `documentversions` | Not checked separately (`exists: true` collection present) | **4** |
| `portalentries` | **0** (collection exists, empty) | **0** (collection does **not** exist yet) |
| `conversations` | **1** | **6** |
| `messages` | **2** | **16** |
| `processingjobs` | **0** | **4** (all `stage: "COMPLETED"`) |
| `queryanalytics` | Exists | **8** |
| `feedbacks` | Exists | **0** |
| Atlas Search Index (`documentchunks`) | `college_documents_vector_index` (**READY**, `queryable: true`) | **None (`[]`)** |

---

## 5. Portal API Endpoint Verification — **PASS (Backend Logic) / FAIL (Empty DB Returned)**

All 11 routes in `server/src/routes/portalRoutes.js` were verified against the live local Express app + connected Atlas `test` DB using an in-memory student JWT stub (no DB writes performed):

| Endpoint | HTTP Status | Latency | `entries` | `documents` | `knowledgeBases` | Notes |
|---|---|---|---|---|---|---|
| `GET /api/portal/dashboard` | `200` | `45 ms` | N/A | `0` | `0` | `stats`: `{knowledgeBaseCount:0, publishedDocumentCount:0, departmentCount:0, activeCircularCount:0}` |
| `GET /api/portal/sections/overview` | `200` | `26 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/departments` | `200` | `28 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/circulars` | `200` | `31 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/examinations` | `200` | `31 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/hostel` | `200` | `30 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/transport` | `200` | `31 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/library` | `200` | `25 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/facilities` | `200` | `36 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/sections/contacts` | `200` | `25 ms` | `0` | `0` | `0` | Returns empty arrays cleanly |
| `GET /api/portal/documents` | `200` | `36 ms` | N/A | `0` | N/A | Returns `pagination.total: 0` |

### Read-Only Simulation Against `campusIQ` DB
Read-only queries against `campusIQ` confirmed:
- `1` active student-accessible KnowledgeBase (`college-details`) and `4` `READY` documents (`department: "Admissions"`).
- Keyword matching in `PortalService.buildSectionDocumentMatcher('overview')` matches all `4` `Admissions` documents (`'admissions'` is in `SECTION_KEYWORDS.overview`).
- `0` `PortalEntry` records exist in `campusIQ`, so even after pointing `MONGODB_URI` to `campusIQ`, only `/dashboard` (4 docs, 1 KB) and `/portal/overview` (4 related docs) would display data; `/portal/circulars`, `/portal/examinations`, `/portal/hostel`, `/portal/transport`, `/portal/library`, `/portal/facilities`, `/portal/contacts`, and `/portal/departments` would still have `0` entries and `0` matching documents until institutional content is published in Phase 4.

### Authorization & Publishing Semantics (`WARNING`)
- In `server/src/models/Document.js`, `Document.status` enum is `['UPLOADED', 'PROCESSING', 'READY', 'FAILED', 'ARCHIVED']`. There is **no separate `isPublished` / `publishedForStudents` boolean field**.
- Both `PortalService.getAuthorizedDocuments` (`server/src/services/portalService.js`) and `DocumentService.getAuthorizedDocumentFile` expose documents to students when `Document.status === 'READY'` **and** the parent `KnowledgeBase` has `status === 'active'` and `allowedRoles` includes `'student'`.
- Structured `PortalEntry` items (`server/src/models/PortalEntry.js`) **do** require explicit `status: 'PUBLISHED'` and `allowedRoles.includes('student')` (`DRAFT` and `ARCHIVED` are filtered out).

---

## 6. Frontend-to-Backend Connection Findings — **PASS**

- `CampusIQ/client/src/services/api.js` sets `baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'`, injects `Authorization: Bearer <token>` from `localStorage.getItem('campusiq_token')`, and redirects to `/login` on `401`.
- Local `CampusIQ/client/.env.local` targets `http://localhost:5000/api`, so local Next.js talks directly to the local backend (not Render).
- `client/src/pages/dashboard.js` (`lines 47–48`, `120–125`), `client/src/components/Portal/PortalSectionLayout.jsx` (`lines 109–125`), and all `client/src/pages/portal/*.js` pages capture request failures into `error` state and display an explicit rose error alert banner with retry rather than silently disguising failed API calls as empty states.

---

## 7. Render Deployment Configuration Summary — **FAIL (Stale Code + Stale DB Auth)**

`CampusIQ/render.yaml` specifies `rootDir: server`. Comparing live Render service `campusIQ-api` against repository requirements:

| Setting / Env Var | Status on Render (`campusIQ-api`) | Action Required |
|---|---|---|
| Service URL | `https://campusiq-api-e9ai.onrender.com` | Update Vercel `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_SOCKET_URL` and `README.md` if needed to use this URL. |
| Deployed Git Branch / Commit | `main` @ `8ee0dde` (4mo ago) | Merge/push Phase 1–3 to `main` (or switch Render branch) and redeploy so `/api/portal/*` and RAG fixes go live. |
| `MONGODB_URI` | Present, targets `/campusIQ` (**good**), **bad auth** | Update Render `MONGODB_URI` credentials to match your active Atlas DB user password. |
| `CLIENT_URL` | Present (masked) | User to verify value matches live Vercel URL (no trailing slash). |
| `JWT_SECRET` | Present (masked) | User to verify length is 32+ chars (`NODE_ENV=production` enforces this on new code). |
| `GEMINI_API_KEY` | Present (masked) | User to verify active Gemini API key value. |
| `NODE_ENV`, `PORT`, `EMBEDDING_PROVIDER`, `VECTOR_INDEX_NAME` | All 4 present (masked) | User to verify `NODE_ENV=production`, `EMBEDDING_PROVIDER=gemini`, `VECTOR_INDEX_NAME=college_documents_vector_index`. |

---

## 8. Root Cause of Empty Portal Pages

1. **Database Routing Mismatch (`test` vs `campusIQ`):** `server/.env` omits the database name in `MONGODB_URI`, causing Mongoose to read from the empty `test` database (`0` KBs, `0` documents, `0` portal entries) while existing college data (`1` KB, `4` `READY` documents, `44` chunks, `5` users) lives in the **`campusIQ`** database on the same Atlas cluster.
2. **Unpopulated `PortalEntry` Collection:** Neither `test` nor `campusIQ` contains any `PortalEntry` documents (`0` records), because Phase 3 created the `PortalEntry` model and student views while Phase 4 (Admin Content Publishing CMS & official college data seeding/ingestion) has not been executed yet.

---

## 9. Exact Corrective Actions (Priority Order)

1. **Fix `MONGODB_URI` in BOTH places:**
   - **Local `server/.env`:** Keep your valid Atlas credentials, and insert `/campusIQ` between `.net/` and `?` so local backend reads from `campusIQ` instead of `test`.
   - **Render (`campusIQ-api` -> Environment):** Already has `/campusIQ`, **update its DB credentials** to match your active Atlas DB user (`bad auth : authentication failed` currently crashes startup).
2. **Create `college_documents_vector_index` on `campusIQ.documentchunks`:** Create the 768-d cosine Atlas Vector Search index (`status` and `knowledgeBase` filter fields) on `campusIQ.documentchunks` (1 free M0 search index slot remains out of 3; optionally delete the `test.documentchunks` index afterward).
3. **Inspect/Backfill Legacy Vector Metadata on `campusIQ.documentchunks`:** Run `node src/scripts/reindexEmbeddings.js` (dry-run first) once local `server/.env` points to `campusIQ` to inspect the 44 legacy 768-d chunks missing `isSemanticEmbedding`/`embeddingDimension`.
4. **Deploy Updated Code to Render & Verify Vercel:** Once approved, push/merge Phase 1–3 to `main` (which Render deploys), verify `https://campusiq-api-e9ai.onrender.com/api/health` returns `200`, and verify Vercel `NEXT_PUBLIC_API_URL=https://campusiq-api-e9ai.onrender.com/api` & `NEXT_PUBLIC_SOCKET_URL=https://campusiq-api-e9ai.onrender.com`.
5. **Proceed to Phase 4 (Admin Publishing & Verified Content Population):** Publish verified `PortalEntry` records and department-scoped documents into `campusIQ` so `/portal/*` pages display real college circulars, exam notices, hostel rules, bus routes, library info, facilities, and contacts (and optionally add an explicit `isPublished` flag for `Document` if staging before student visibility is desired).

---

## 10. Safe Tests Executed

| Command | Scope | Result | Notes |
|---|---|---|---|
| `cd CampusIQ/server && npm test` | Phase 1, Phase 2, Phase 2.1, and Phase 3 suites (`tests/*.test.js`) | **44 passed, 0 failed, 0 skipped** (18 suites, `2754 ms`) | Uses mocks + isolated local MongoDB (`campusiq_*` test DBs), zero production Atlas writes. |
| `cd CampusIQ/client && npm run build` | Next.js `15.5.23` production build & type/lint check | **PASS** (`27/27` static pages compiled in `2.9 s`) | Built cleanly with `client/.env.local`. |

---

## 11. Items Not Verified & Limitations

- Live Vercel production deployment URL and Vercel environment variables (`NOT VERIFIED` — Vercel Dashboard was not opened in Chrome, and local workspace only contains `client/.env.local`).
- Masked secret values on Render (`CLIENT_URL`, `JWT_SECRET`, `GEMINI_API_KEY`, `NODE_ENV`, `PORT`, `EMBEDDING_PROVIDER`, `VECTOR_INDEX_NAME`) were intentionally left masked for the user to verify directly.
- Authenticated `POST /api/auth/login` against a real user credential in `campusIQ.users` was intentionally skipped to preserve production privacy and avoid touching user records.

---

## 12. Post-Audit Resolution & Live Verification

After user approval and Render environment updates:
- **Local `server/.env`:** Updated `MONGODB_URI` path from `/` to `/campusIQ` (`cluster0.tls1gpx.mongodb.net`). Verified `connectDB()` connects to `campusIQ`.
- **Atlas Vector Search (`campusIQ.documentchunks`):** Created `college_documents_vector_index` (`768` dims, `cosine`, filter fields `status` & `knowledgeBase`); reached `READY` / `queryable: true`. Live `$vectorSearch` returned `5` real hits (top score `0.5368`), and `vectorStoreService.searchVector()` returned `5` hits (top score `0.5327`).
- **Reindex Dry-Run (`campusIQ`):** `node src/scripts/reindexEmbeddings.js` reported `Active chunks: 44 | Legacy valid skipped: 0 | Chunks needing re-embedding: 0`.
- **Portal API Verification on `campusIQ`:** `GET /api/portal/dashboard` returned `200` (`knowledgeBaseCount: 1`, `publishedDocumentCount: 4`, `departmentCount: 1`, `recentDocuments: 4`); `GET /api/portal/sections/overview` returned `200` (`entries: 0`, `documents: 4`, `knowledgeBases: 1`); `GET /api/portal/documents` returned `200`.
- **Render Live Health Check (Post User Update):** `GET https://campusiq-api-e9ai.onrender.com/api/health` returned `200` (`342 ms`, `environment: "production"`, `status: "online"`).
