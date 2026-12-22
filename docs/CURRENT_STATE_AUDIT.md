# CampusIQ — Current State Audit (Phase 0)

**Audit Date:** 2026-12-22  
**Repository:** `https://github.com/vuppalakomalnath-arch/CampusIQ_Nxtwave.git`  
**Local Path:** `CampusIQ/`  
**Branch:** `main` (up to date with `origin/main`, clean working tree)  
**Latest Commit:** `8ee0dde24f09869b6a1bba7ae9b75ac898d288f5` — *"Refactor CORS to support dynamic origin validation"* (2026-08-29 17:01:36 +0530, `vuppalakomalnath-arch`)

---

## 1. Verified Technology Stack

| Layer | Verified Packages / Implementation |
| :--- | :--- |
| **Frontend** | Next.js `^15.2.0` (Pages Router), React `^19.0.0`, Tailwind CSS `^3.4.17`, Zustand `^5.0.3`, Axios `^1.8.1`, `socket.io-client` `^4.8.1`, `react-dropzone` `^14.3.8`, `react-markdown` `^9.0.3`, `remark-gfm` `^4.0.0`, `lucide-react` `^0.475.0` |
| **Backend** | Node.js (`>=18.0.0`), Express `^4.21.2`, Mongoose `^8.12.1`, `jsonwebtoken` `^9.0.2`, `bcryptjs` `^3.0.2`, `helmet` `^8.0.0`, `cors` `^2.8.5`, `compression` `^1.8.0`, `morgan` `^1.10.0`, `express-rate-limit` `^7.5.0`, `express-validator` `^7.2.1`, `multer` `^1.4.5-lts.1`, Socket.IO `^4.8.1` |
| **AI & RAG** | `@google/generative-ai` `^0.24.1`, OpenRouter via `axios` `^1.8.1`, `@langchain/core` `^0.3.40`, `@langchain/textsplitters` `^0.1.0`, `pdf-parse` `^1.1.1`, `mammoth` `^1.9.1`, `tesseract.js` `^6.0.0` |
| **Queue / Cache** | `bullmq` `^5.41.6`, `ioredis` `^5.6.0` (falls back to `setImmediate` in-process execution when `REDIS_URL` is absent or localhost) |
| **Deployment** | `render.yaml` (backend web service), Vercel (documented in `README.md`), no `.github/` workflows |

---

## 2. Inventory of Existing Features

### Frontend (`client/src/`)
- **Public & Auth:** `/` (`pages/index.js`), `/login` (`pages/login.js` with quick-fill demo buttons), `/register` (`pages/register.js` with role selector).
- **Student Hub:** `/dashboard` (`pages/dashboard.js`), `/chat` & `/chat/[id]` (`pages/chat/index.js`, `pages/chat/[id].js`, `ChatWindow.jsx`, `MessageBubble.jsx`, `SourceCard.jsx`, `VoiceControls.jsx`, `FeedbackControls.jsx`, `SuggestedQuestions.jsx`), `/knowledge-bases` (`pages/knowledge-bases/index.js`), `/settings` (`pages/settings.js`).
- **Admin Portal:** `/admin` (`pages/admin/index.js`), `/admin/documents` (`pages/admin/documents/index.js`), `/admin/documents/upload` (`pages/admin/documents/upload.js`), `/admin/documents/[id]` (`pages/admin/documents/[id].js`), `/admin/knowledge-bases` (`pages/admin/knowledge-bases.js`), `/admin/analytics` (`pages/admin/analytics.js`), `/admin/settings` (`pages/admin/settings.js`).

### Backend (`server/src/`)
- **Auth & Users:** `authRoutes.js`, `authController.js`, `authService.js`, `authMiddleware.js` (`protect`, `authorize`), `User.js`.
- **Chat & Conversations:** `chatRoutes.js`, `chatController.js`, `chatService.js`, `conversationRoutes.js`, `conversationController.js`, `conversationService.js`, `Conversation.js`, `Message.js`, `Feedback.js`.
- **Documents & KBs:** `documentRoutes.js`, `documentController.js`, `documentService.js`, `knowledgeBaseRoutes.js`, `knowledgeBaseController.js`, `knowledgeBaseService.js`, `storageService.js`, `Document.js`, `DocumentVersion.js`, `DocumentChunk.js`, `KnowledgeBase.js`, `ProcessingJob.js`.
- **Admin & Analytics:** `adminRoutes.js`, `analyticsRoutes.js`, `analyticsController.js`, `analyticsService.js`, `QueryAnalytics.js`.

---

## 3. Verification of Previously Identified Risks (All 16 Items)

| # | Risk | Exists? | Exact Location | Severity | Summary & Recommended Correction |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **Embedding dimension consistency** | **Yes** | `server/src/rag/embeddingService.js` (`generateEmbedding`, lines 24–64), `server/src/config/ai.js` (line 16), `server/src/rag/vectorStoreService.js` (`cosineSimilarity`, line 12) | **High** | Gemini `text-embedding-004` returns 768 dims; OpenRouter `text-embedding-3-small` returns 1536 dims; deterministic fallback uses `this.dimension` (768). Mismatch breaks Atlas `$vectorSearch` (`numDimensions: 768`) and returns `0` in `cosineSimilarity`. Lock dimension per index/provider or re-index on provider change. |
| 2 | **Incorrect PDF page metadata in chunks** | **Yes** | `server/src/rag/ingestionService.js` (line 86), `server/src/rag/chunkingService.js` (line 30), `server/src/rag/parserService.js` (`parsePDF`, lines 33–57) | **High** | `ingestionService.js` passes `pageNumber: parsed.pageCount` (total PDF pages) into `splitDocument`, and `chunkingService.js` sets `pageNumber: metadata.pageNumber || Math.floor(idx / 4) + 1`. Every chunk in a multi-page PDF receives the total page count as its `pageNumber`. Extract text per page (e.g., `pdf-parse` `pagerender` hook) and track page boundaries during chunking. |
| 3 | **Incorrect/incomplete RRF implementation** | **Yes** | `server/src/rag/hybridSearchService.js` (`search`, lines 25–66) | **Medium** | `rrfScore` is computed on lines 27, 33, 40, 45, 52, but lines 58–65 sort and score purely by `combinedScore` (`vectorScore * 0.65 + keywordScore * 0.35`), discarding `rrfScore`. Normalize/use `rrfScore` consistently or remove dead RRF math. |
| 4 | **Keyword search limitations for short terms** | **Yes** | `server/src/rag/keywordSearchService.js` (`searchKeyword`, lines 9–13, 49, 64–66) | **Medium** | `.filter((w) => w.length > 2)` drops 1–2 char technical/campus terms (`AI`, `ML`, `CS`, `IT`, `EE`, `EC`, `ME`, `CE`, `OS`, `DB`, `ID`). Also regex fallback builds `new RegExp(t, 'i')` without escaping special regex chars. Allow 2+ char domain acronyms via allowlist/tokenization and escape regex metacharacters. |
| 5 | **Lightweight reranking quality** | **Yes** | `server/src/rag/rerankerService.js` (`rerank`, lines 2–32) | **Medium** | Purely heuristic substring checks (`queryTokens` > 2 chars, `headingLower.includes(token)`, flat `+0.05` for `documentTitle`). No semantic cross-encoder or LLM reranker. Upgrade to a cross-encoder / LLM reranking step for top candidates. |
| 6 | **Unsafe document reprocessing & version activation** | **Yes** | `server/src/rag/ingestionService.js` (lines 97–122), `server/src/services/documentService.js` (`uploadNewVersion`, `reprocessDocument`, `restoreVersion`) | **High** | `ingestionService.js` archives existing `DocumentChunk` records for `{ document, versionNumber }` *before* embedding and `insertMany`. If embedding/DB fails mid-way, active chunks are lost. Also `uploadNewVersion` does not archive previous version chunks until/unless `restoreVersion` is called, leaving old version chunks `ACTIVE` alongside new ones! Use staged indexing + atomic swap. |
| 7 | **Context builder using history as factual evidence** | **Yes** | `server/src/rag/contextBuilder.js` (`buildContextPrompt`, lines 36–45) | **Medium** | `conversationHistory` (last 6 messages in `chatService.js`, sliced to last 4 in `contextBuilder.js`) is prepended to `userPrompt` without explicit instructions marking it as conversational context only (not factual evidence). Isolate history or add explicit non-evidence framing. |
| 8 | **Missing claim-level citation validation** | **Yes** | `server/src/rag/ragPipeline.js` (`executePipeline`, lines 53–56) | **High** | `ragPipeline.js` returns all retrieved `sourceReferences` whenever `answerStatus === 'GROUNDED'`, without verifying whether the LLM actually cited them or whether cited `[Source N]` markers correspond to valid retrieved chunks. Add citation extraction & verification. |
| 9 | **Inadequate handling of unsupported/conflicting info** | **Yes** | `server/src/rag/retrievalService.js` (lines 58–74), `server/src/ai/answerGenerator.js` (lines 5–19, 55–103) | **Medium** | Sufficiency relies solely on `topScore >= env.SIMILARITY_THRESHOLD_LOW` (`0.30`). Conflicting chunks from different documents/versions are passed without conflict-resolution guidance, and LLM fallback (`synthesizeFromContext`) dumps raw chunks as `GROUNDED`. |
| 10 | **Public registration role escalation** | **Yes** | `server/src/routes/authRoutes.js` (line 13), `server/src/controllers/authController.js` (lines 5–13), `server/src/services/authService.js` (lines 12, 24), `client/src/pages/register.js` (lines 110–120) | **Critical** | Public `POST /api/auth/register` accepts `role` (`student`, `faculty`, `admin`) directly from `req.body` and creates the user with that role. Also `registerValidation` never calls `validationResult(req)`. Hardcode `role: 'student'` on public registration and provision admin/faculty via admin-only endpoint/seed. |
| 11 | **Public access to uploaded documents** | **Yes** | `server/src/app.js` (line 72) | **Critical** | `app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')))` exposes all uploaded files publicly without authentication or role checks. Remove static `/uploads` exposure and serve documents through an authenticated, role-checked download/view endpoint. |
| 12 | **Hardcoded development JWT secret fallback** | **Yes** | `server/src/config/env.js` (line 14) | **Critical** | `JWT_SECRET: process.env.JWT_SECRET || 'campusiq_jwt_secret_dev_key_2026'` allows token forgery if `JWT_SECRET` is omitted in production. Fail fast on startup if `JWT_SECRET` is missing in production (and require strong secret). |
| 13 | **Missing environment variable validation** | **Yes** | `server/src/config/env.js` (lines 7–44) | **High** | No startup schema/required-var validation; `MONGODB_URI` defaults to `' '` (a single space). Add startup validation (e.g., fail fast if `MONGODB_URI` or `JWT_SECRET` is missing/blank). |
| 14 | **Background job reliability & idempotency** | **Yes** | `server/src/queues/documentProcessingQueue.js` (lines 10–66), `server/src/workers/documentWorker.js` (lines 9–48) | **High** | Any `REDIS_URL` containing `localhost` or `127.0.0.1` is skipped, forcing volatile `setImmediate` in-process execution (lost on restart/crash). BullMQ jobs lack deterministic `jobId` deduplication and `ProcessingJob` state lacks idempotent locking. |
| 15 | **Streaming errors & fallback behavior** | **Yes** | `server/src/controllers/chatController.js` (`streamChatMessage`, lines 29–73), `server/src/ai/openRouterProvider.js` (lines 83–113), `server/src/ai/answerGenerator.js` (lines 25–67) | **Medium** | `chatRoutes.js` omits `chatLimiter` on `GET /stream`. `openRouterProvider.generateStream` splits `chunk.toString()` by `\n` without buffering partial SSE frames across TCP chunks. If `provider.generateStream` fails *after* streaming partial tokens, `answerGenerator` catches and appends `synthesizeFromContext` to the same stream. |
| 16 | **Insufficient automated testing** | **Yes** | Repository-wide (`server/package.json`, `client/package.json`, no `.github/` or test files) | **High** | Zero unit, integration, or E2E test files exist, and no test runner or CI workflow is configured. |

---

## 4. Additional Observations

- `authRoutes.js` defines `registerValidation` and `loginValidation` with `express-validator`, but `authController.js` never invokes `validationResult(req)`—meaning validation rules are silently ignored.
- `client/src/pages/admin/documents/upload.js` allows `faculty` in `ProtectedRoute`, and `documentRoutes.js` allows `admin` and `faculty`, whereas `AppShell.jsx` only renders the `Administration` sidebar section when `isAdmin` (`user?.role === 'admin'`).
