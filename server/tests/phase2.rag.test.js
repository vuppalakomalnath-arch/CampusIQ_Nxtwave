const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough } = require('node:stream');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';
process.env.GEMINI_API_KEY = '';
process.env.OPENROUTER_API_KEY = '';
process.env.EMBEDDING_PROVIDER = 'gemini';

const aiConfig = require('../src/config/ai');
const embeddingService = require('../src/rag/embeddingService');
const { EmbeddingService } = require('../src/rag/embeddingService');
const parserService = require('../src/rag/parserService');
const chunkingService = require('../src/rag/chunkingService');
const vectorStoreService = require('../src/rag/vectorStoreService');
const keywordSearchService = require('../src/rag/keywordSearchService');
const { tokenizeQuery, escapeRegex } = require('../src/rag/keywordSearchService');
const hybridSearchService = require('../src/rag/hybridSearchService');
const rerankerService = require('../src/rag/rerankerService');
const retrievalService = require('../src/rag/retrievalService');
const contextBuilder = require('../src/rag/contextBuilder');
const citationValidator = require('../src/rag/citationValidator');
const { AnswerGenerator } = require('../src/ai/answerGenerator');
const { parseSSEStream } = require('../src/ai/openRouterProvider');
const providerFactory = require('../src/ai/providerFactory');
const { IngestionService } = require('../src/rag/ingestionService');
const { RAGPipeline } = require('../src/rag/ragPipeline');

const Document = require('../src/models/Document');
const DocumentVersion = require('../src/models/DocumentVersion');
const DocumentChunk = require('../src/models/DocumentChunk');
const KnowledgeBase = require('../src/models/KnowledgeBase');
const ProcessingJob = require('../src/models/ProcessingJob');
const QueryAnalytics = require('../src/models/QueryAnalytics');

/**
 * Generates a valid minimal multi-page PDF 1.4 buffer in memory without extra dependencies.
 */
function buildMultiPagePdfBuffer(pageTexts) {
  const objects = [];
  const pageCount = pageTexts.length;
  const fontObjNum = 3 + pageCount * 2;
  const kidsRefs = [];

  for (let i = 0; i < pageCount; i++) {
    const pageObjNum = 3 + i * 2;
    const contentObjNum = pageObjNum + 1;
    kidsRefs.push(`${pageObjNum} 0 R`);

    const safeText = pageTexts[i].replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const streamBody = `BT\n/F1 12 Tf\n72 720 Td\n(${safeText}) Tj\nET`;

    objects.push({
      num: pageObjNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObjNum} 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
    });
    objects.push({
      num: contentObjNum,
      body: `<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream`,
    });
  }

  const allObjects = [
    { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { num: 2, body: `<< /Type /Pages /Kids [${kidsRefs.join(' ')}] /Count ${pageCount} >>` },
    ...objects,
    { num: fontObjNum, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
  ].sort((a, b) => a.num - b.num);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of allObjects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj.num} 0 obj\n${obj.body}\nendobj\n`;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${allObjects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${allObjects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

describe('Phase 2 RAG Intelligence & Knowledge Retrieval Suite', () => {
  describe('1. Embedding Consistency & Validation', () => {
    it('validates canonical 768-d vectors and rejects incompatible 1536-d or non-finite vectors', () => {
      const valid768 = new Array(768).fill(0.05);
      assert.equal(embeddingService.validateVector(valid768, 768).valid, true);

      const incompatible1536 = new Array(1536).fill(0.05);
      const res1536 = embeddingService.validateVector(incompatible1536, 768);
      assert.equal(res1536.valid, false);
      assert.match(res1536.reason, /dimension mismatch/i);

      const badFinite = new Array(768).fill(0.1);
      badFinite[10] = Number.NaN;
      assert.equal(embeddingService.validateVector(badFinite, 768).valid, false);
    });

    it('never substitutes deterministic pseudo-embeddings as semantic embeddings on provider failure', async () => {
      const svc = new EmbeddingService();
      svc.provider = 'gemini';
      svc.gemini = {
        getGenerativeModel: () => ({
          embedContent: async () => {
            throw new Error('Gemini quota exceeded');
          },
        }),
      };

      const softRes = await svc.embedText('hostel curfew timing');
      assert.equal(softRes.isSemantic, false);
      assert.equal(softRes.vector, null);
      assert.match(softRes.fallbackReason, /quota exceeded/i);

      await assert.rejects(
        () => svc.embedText('hostel curfew timing', { requireSemantic: true }),
        /Semantic embedding unavailable/
      );
    });

    it('rejects incompatible query vectors and skips mismatched chunk vectors in VectorStoreService', async () => {
      await assert.rejects(
        () => vectorStoreService.searchVector(new Array(1536).fill(0.1), {}, 5),
        /dimension mismatch/i
      );

      const origAgg = DocumentChunk.aggregate;
      const origFind = DocumentChunk.find;

      try {
        DocumentChunk.aggregate = async () => {
          throw new Error('No Atlas index');
        };
        const queryVec = new Array(768).fill(0);
        queryVec[0] = 1;

        const validChunkVec = new Array(768).fill(0);
        validChunkVec[0] = 0.9;
        const badChunkVec = new Array(1536).fill(0.9); // incompatible dimension

        DocumentChunk.find = () => ({
          select: () => ({
            populate: () => ({
              populate: () => ({
                lean: async () => [
                  { _id: 'c_valid', text: 'Valid 768-d chunk', embedding: validChunkVec, pageNumber: 1, chunkIndex: 0 },
                  { _id: 'c_bad', text: 'Incompatible 1536-d chunk', embedding: badChunkVec, pageNumber: 2, chunkIndex: 1 },
                ],
              }),
            }),
          }),
        });

        const results = await vectorStoreService.searchVector(queryVec, {}, 5);
        assert.equal(results.length, 1);
        assert.equal(results[0]._id, 'c_valid');
      } finally {
        DocumentChunk.aggregate = origAgg;
        DocumentChunk.find = origFind;
      }
    });
  });

  describe('2. Multi-Page PDF Extraction & Page Metadata', () => {
    it('extracts per-page text and assigns exact pageNumber per chunk instead of total pageCount', async () => {
      const pdfBuffer = buildMultiPagePdfBuffer([
        'Page One: Admission eligibility requires 60 percent aggregate in Physics Chemistry Mathematics.',
        'Page Two: Hostel gate curfew is strictly 10:00 PM on weekdays and 10:30 PM on weekends.',
        'Page Three: Placement cell requires minimum 6.5 CGPA and zero active backlogs.',
      ]);

      const parsed = await parserService.parsePDFBuffer(pdfBuffer);
      assert.equal(parsed.pageCount, 3);
      assert.equal(parsed.pages.length, 3);
      assert.match(parsed.pages[0].text, /Admission eligibility/);
      assert.match(parsed.pages[1].text, /Hostel gate curfew/);
      assert.match(parsed.pages[2].text, /Placement cell/);

      const chunks = await chunkingService.splitDocument(parsed.text, {
        title: 'Campus Handbook 2026',
        originalFilename: 'handbook.pdf',
        mimeType: 'application/pdf',
        pages: parsed.pages,
      });

      assert.equal(chunks.length, 3);
      assert.equal(chunks[0].pageNumber, 1);
      assert.equal(chunks[1].pageNumber, 2);
      assert.equal(chunks[2].pageNumber, 3);
      assert.equal(chunks[1].metadata.originalFilename, 'handbook.pdf');
    });
  });

  describe('3. Chunk Lifecycle & Safe Reprocessing', () => {
    const originals = {};

    beforeEach(() => {
      originals.docFindById = Document.findById;
      originals.docCount = Document.countDocuments;
      originals.verFindOne = DocumentVersion.findOne;
      originals.verFindOneAndUpdate = DocumentVersion.findOneAndUpdate;
      originals.verUpdateOne = DocumentVersion.updateOne;
      originals.chunkCount = DocumentChunk.countDocuments;
      originals.chunkInsertMany = DocumentChunk.insertMany;
      originals.chunkUpdateMany = DocumentChunk.updateMany;
      originals.chunkDeleteMany = DocumentChunk.deleteMany;
      originals.kbUpdate = KnowledgeBase.findByIdAndUpdate;
      originals.jobFindOne = ProcessingJob.findOne;
      originals.jobCreate = ProcessingJob.create;
      originals.parseFile = parserService.parseFile;
      originals.embedText = embeddingService.embedText;
      originals.providerGet = providerFactory.getProvider;
      originals.prevEmbedProvider = aiConfig.embeddings.provider;
    });

    afterEach(() => {
      Document.findById = originals.docFindById;
      Document.countDocuments = originals.docCount;
      DocumentVersion.findOne = originals.verFindOne;
      DocumentVersion.findOneAndUpdate = originals.verFindOneAndUpdate;
      DocumentVersion.updateOne = originals.verUpdateOne;
      DocumentChunk.countDocuments = originals.chunkCount;
      DocumentChunk.insertMany = originals.chunkInsertMany;
      DocumentChunk.updateMany = originals.chunkUpdateMany;
      DocumentChunk.deleteMany = originals.chunkDeleteMany;
      KnowledgeBase.findByIdAndUpdate = originals.kbUpdate;
      ProcessingJob.findOne = originals.jobFindOne;
      ProcessingJob.create = originals.jobCreate;
      parserService.parseFile = originals.parseFile;
      embeddingService.embedText = originals.embedText;
      providerFactory.getProvider = originals.providerGet;
      aiConfig.embeddings.provider = originals.prevEmbedProvider;
    });

    it('stages new chunks, activates them, and only then archives prior version chunks', async () => {
      const ops = [];
      const docMock = {
        _id: 'doc_1',
        title: 'Exam Circular',
        originalFilename: 'exam.pdf',
        storageLocation: '/tmp/exam.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 500,
        status: 'READY',
        currentVersion: 1,
        department: 'Examination Cell',
        knowledgeBase: { _id: 'kb_1', slug: 'exams', department: 'Examination Cell' },
        save: async function () {
          ops.push(`doc.save:${this.status}:v${this.currentVersion}`);
        },
      };

      Document.findById = () => ({ populate: async () => docMock });
      Document.countDocuments = async () => 1;
      DocumentVersion.findOne = async () => ({
        versionNumber: 2,
        storageLocation: '/tmp/exam_v2.pdf',
        originalFilename: 'exam_v2.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 600,
      });
      DocumentVersion.findOneAndUpdate = async () => ({
        versionNumber: 2,
        storageLocation: '/tmp/exam_v2.pdf',
        originalFilename: 'exam_v2.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 600,
      });
      DocumentVersion.updateOne = async () => ({});
      DocumentChunk.deleteMany = async () => ({});
      DocumentChunk.countDocuments = async () => 3;
      DocumentChunk.insertMany = async (docs) => {
        ops.push(`insert:${docs[0].status}:v${docs[0].versionNumber}`);
        return docs;
      };
      DocumentChunk.updateMany = async (filter, update) => {
        ops.push(`update:${update.$set.status}`);
        return { modifiedCount: 1 };
      };
      KnowledgeBase.findByIdAndUpdate = async () => ({});
      ProcessingJob.findOne = () => ({ sort: async () => null });
      ProcessingJob.create = async () => ({ stage: 'QUEUED', logs: [], save: async () => {} });
      providerFactory.getProvider = () => null;
      aiConfig.embeddings.provider = 'mock';

      parserService.parseFile = async () => ({
        text: 'Attendance must be 75 percent for final semester examinations.',
        pages: [{ pageNumber: 1, text: 'Attendance must be 75 percent for final semester examinations.' }],
        pageCount: 1,
        charCount: 62,
        wordCount: 9,
        isSufficient: true,
      });

      const svc = new IngestionService();
      const result = await svc.processDocument('doc_1', 2);

      assert.equal(result.success, true);
      assert.equal(result.versionNumber, 2);
      assert.equal(docMock.currentVersion, 2);
      assert.equal(docMock.status, 'READY');
      assert.deepEqual(ops.slice(0, 4), ['insert:STAGED:v2', 'update:ACTIVE', 'doc.save:READY:v2', 'update:ARCHIVED']);
    });

    it('preserves previous ACTIVE chunks and READY status when reprocessing fails', async () => {
      let archivedCalled = false;
      let deletedStaged = false;

      const docMock = {
        _id: 'doc_1',
        title: 'Exam Circular',
        originalFilename: 'exam.pdf',
        storageLocation: '/tmp/exam.pdf',
        mimeType: 'application/pdf',
        status: 'READY',
        currentVersion: 1,
        knowledgeBase: { _id: 'kb_1', slug: 'exams' },
        save: async () => {},
      };

      Document.findById = () => ({ populate: async () => docMock });
      DocumentVersion.findOne = async () => null;
      DocumentVersion.findOneAndUpdate = async () => ({});
      DocumentChunk.countDocuments = async () => 4; // 4 active v1 chunks remain
      DocumentChunk.updateMany = async () => {
        archivedCalled = true;
      };
      DocumentChunk.deleteMany = async (filter) => {
        if (filter.status === 'STAGED') deletedStaged = true;
      };
      ProcessingJob.findOne = () => ({ sort: async () => null });
      ProcessingJob.create = async () => ({ stage: 'QUEUED', logs: [], save: async () => {} });

      parserService.parseFile = async () => ({
        text: 'Attendance rules for exams with valid extracted content length.',
        pages: [{ pageNumber: 1, text: 'Attendance rules for exams with valid extracted content length.' }],
        pageCount: 1,
        charCount: 65,
        wordCount: 10,
        isSufficient: true,
      });

      aiConfig.embeddings.provider = 'gemini';
      embeddingService.embedText = async () => {
        throw new Error('Semantic embedding unavailable: upstream 503');
      };

      const svc = new IngestionService();
      await assert.rejects(() => svc.processDocument('doc_1', 1), /upstream 503/);

      assert.equal(archivedCalled, false);
      assert.equal(deletedStaged, true);
      assert.equal(docMock.status, 'READY');
      assert.match(docMock.processingError, /previous version preserved/i);
    });

    it('prevents duplicate concurrent ingestion for the same document and version', async () => {
      const svc = new IngestionService();
      svc.activeLocalRuns.add('doc_99:v1');

      const res = await svc.processDocument('doc_99', 1);
      assert.equal(res.skipped, true);
      assert.equal(res.reason, 'already_in_progress');
    });
  });

  describe('4. Retrieval, Keyword Safety, RRF & Access Boundaries', () => {
    it('preserves short technical acronyms and safely escapes regex metacharacters', () => {
      const tokens = tokenizeQuery('AI ML CS IT OS DB Lab for C++ (2026)?');
      assert.ok(tokens.includes('ai'));
      assert.ok(tokens.includes('ml'));
      assert.ok(tokens.includes('cs'));
      assert.ok(tokens.includes('it'));
      assert.ok(tokens.includes('os'));
      assert.ok(tokens.includes('db'));
      assert.ok(!tokens.includes('for'));

      const pronounsFiltered = tokenizeQuery('is it in the lab');
      assert.equal(pronounsFiltered.includes('it'), false);
      assert.equal(pronounsFiltered.includes('is'), false);

      const escaped = escapeRegex('C++ (2026)? .*');
      assert.doesNotThrow(() => new RegExp(`\\b${escaped}\\b`, 'i'));
    });

    it('combines vector and keyword lists using RRF, deduplicates, and retains results from both', () => {
      const vectorResults = [
        { _id: 'c1', text: 'Semantic top match', pageNumber: 1, chunkIndex: 0, score: 0.85 },
        { _id: 'c2', text: 'Semantic second match', pageNumber: 2, chunkIndex: 1, score: 0.72 },
      ];
      const keywordResults = [
        { _id: 'c2', text: 'Semantic second match', pageNumber: 2, chunkIndex: 1, score: 0.90 },
        { _id: 'c3', text: 'Exact keyword match for AI lab', pageNumber: 3, chunkIndex: 2, score: 0.88 },
      ];

      const { candidates, retrievedCandidateCount } = hybridSearchService.fuseResults(
        vectorResults,
        keywordResults,
        { limit: 5, semanticActive: true }
      );

      assert.equal(retrievedCandidateCount, 3);
      assert.equal(candidates.length, 3);
      // c2 appears in both lists so its combined RRF score beats single-list hits
      assert.equal(candidates[0]._id, 'c2');
      assert.ok(candidates.some((c) => c._id === 'c1'));
      assert.ok(candidates.some((c) => c._id === 'c3'));
      assert.ok(candidates[0].rrfScore > candidates[1].rrfScore);
    });

    it('falls back to keyword search when semantic embeddings are unavailable', async () => {
      const origEmbed = embeddingService.embedText;
      const origSearchVector = vectorStoreService.searchVector;
      const origSearchKeyword = keywordSearchService.searchKeyword;
      let vectorCalled = false;

      try {
        embeddingService.embedText = async () => ({
          vector: null,
          isSemantic: false,
          fallbackReason: 'No API key',
        });
        vectorStoreService.searchVector = async () => {
          vectorCalled = true;
          return [];
        };
        keywordSearchService.searchKeyword = async () => [
          { _id: 'kw1', text: 'Hostel curfew is 10:00 PM', pageNumber: 1, chunkIndex: 0, score: 0.8 },
        ];

        const res = await hybridSearchService.search('hostel curfew', {}, 5);
        assert.equal(vectorCalled, false);
        assert.equal(res.retrievalMethod, 'keyword_fallback');
        assert.equal(res.semanticSearchAvailable, false);
        assert.equal(res.candidates.length, 1);
      } finally {
        embeddingService.embedText = origEmbed;
        vectorStoreService.searchVector = origSearchVector;
        keywordSearchService.searchKeyword = origSearchKeyword;
      }
    });

    it('deduplicates near-identical chunks in RerankerService and scopes KBs by user role in RetrievalService', async () => {
      const reranked = rerankerService.rerank(
        'hostel curfew timing',
        [
          {
            _id: 'a1',
            document: 'd1',
            pageNumber: 1,
            chunkIndex: 0,
            heading: 'Hostel Curfew',
            text: 'Hostel gate curfew timing is 10:00 PM on weekdays.',
            relevanceScore: 0.8,
          },
          {
            _id: 'a2',
            document: 'd2',
            pageNumber: 1,
            chunkIndex: 0,
            heading: 'Hostel Curfew',
            text: 'Hostel gate curfew timing is 10:00 PM on weekdays.',
            relevanceScore: 0.78,
          },
        ],
        5
      );
      assert.equal(reranked.length, 1);

      const origKBFind = KnowledgeBase.find;
      let capturedQuery = null;
      try {
        KnowledgeBase.find = (q) => {
          capturedQuery = q;
          return { select: async () => [] };
        };
        const out = await retrievalService.retrieveContext('secret admin memo', { role: 'student' });
        assert.equal(capturedQuery.status, 'active');
        assert.equal(capturedQuery.allowedRoles, 'student');
        assert.equal(out.isSufficient, false);
      } finally {
        KnowledgeBase.find = origKBFind;
      }
    });
  });

  describe('5. Context Construction & Citation Validation', () => {
    it('isolates conversation history from factual evidence and validates/rejects citations', () => {
      const { userPrompt, sourceReferences } = contextBuilder.buildContextPrompt(
        'What is the curfew?',
        [
          {
            document: { _id: 'd1', title: 'Hostel Manual' },
            knowledgeBase: { name: 'Hostel' },
            department: 'Hostel',
            pageNumber: 2,
            chunkIndex: 0,
            text: 'Campus gate curfew is 10:00 PM on weekdays.',
            relevanceScore: 0.88,
          },
        ],
        [{ role: 'assistant', content: 'Earlier I guessed 9:00 PM.' }]
      );

      assert.match(userPrompt, /CONVERSATIONAL CONTEXT ONLY.*NEVER treat this section as factual evidence/s);
      assert.match(userPrompt, /VERIFIED COLLEGE KNOWLEDGE BASE DOCUMENTS/);
      assert.equal(sourceReferences[0].pageNumber, 2);

      // Valid citation passes
      const validRes = citationValidator.validateCitations(
        'Campus gate curfew is 10:00 PM on weekdays [Source 1, Page 2].',
        sourceReferences
      );
      assert.equal(validRes.passed, true);
      assert.equal(validRes.citedSourceReferences.length, 1);

      // Fabricated citation with no valid citations is rejected
      const badRes = citationValidator.validateCitations(
        'Curfew is midnight [Source 99, Page 12].',
        sourceReferences
      );
      assert.equal(badRes.passed, false);
      assert.equal(badRes.invalidCitations.length, 1);

      // Page mismatch is corrected to verified source page
      const mismatchRes = citationValidator.validateCitations(
        'Curfew is 10:00 PM [Source 1, Page 9].',
        sourceReferences
      );
      assert.equal(mismatchRes.passed, true);
      assert.equal(mismatchRes.pageMismatches.length, 1);
      assert.match(mismatchRes.sanitizedContent, /\[Source 1, Page 2\]/);
    });

    it('returns UNAVAILABLE when evidence is insufficient or citation validation fails in RAGPipeline', async () => {
      const origRetrieve = retrievalService.retrieveContext;
      const origAnalyticsCreate = QueryAnalytics.create;
      const origProviderGet = providerFactory.getProvider;

      try {
        QueryAnalytics.create = async () => ({});
        retrievalService.retrieveContext = async () => ({
          query: 'unknown question',
          chunks: [],
          confidenceScore: 0,
          confidenceCategory: 'Unavailable',
          topRelevanceScore: 0,
          retrievedCandidateCount: 0,
          selectedChunkCount: 0,
          searchLatencyMs: 5,
          isSufficient: false,
          timings: {},
        });

        const pipeline = new RAGPipeline();
        const unavail = await pipeline.executePipeline({ query: 'chocolate cake recipe', user: { _id: 'u1', role: 'student' } });
        assert.equal(unavail.answerStatus, 'UNAVAILABLE');
        assert.equal(unavail.sourceReferences.length, 0);

        // Fabricated citation rejection end-to-end in pipeline
        retrievalService.retrieveContext = async () => ({
          query: 'hostel curfew',
          chunks: [
            {
              document: { _id: 'd1', title: 'Hostel Rules' },
              knowledgeBase: { name: 'Hostel' },
              pageNumber: 1,
              chunkIndex: 0,
              text: 'Curfew is 10 PM.',
              relevanceScore: 0.9,
            },
          ],
          confidenceScore: 0.9,
          confidenceCategory: 'High',
          topRelevanceScore: 0.9,
          retrievedCandidateCount: 1,
          selectedChunkCount: 1,
          searchLatencyMs: 5,
          isSufficient: true,
          timings: {},
        });
        providerFactory.getProvider = () => ({
          generateAnswer: async () => ({
            content: 'Curfew is 11 PM [Source 42].',
            provider: 'mock-llm',
            model: 'mock',
            tokensUsed: 10,
          }),
        });

        const rejected = await pipeline.executePipeline({ query: 'hostel curfew', user: { _id: 'u1', role: 'student' } });
        assert.equal(rejected.answerStatus, 'UNAVAILABLE');
        assert.equal(rejected.sourceReferences.length, 0);
        assert.equal(rejected.citationDiagnostics.passed, false);
      } finally {
        retrievalService.retrieveContext = origRetrieve;
        QueryAnalytics.create = origAnalyticsCreate;
        providerFactory.getProvider = origProviderGet;
      }
    });
  });

  describe('6. SSE Streaming Reliability & Error Handling', () => {
    it('buffers partial SSE frames, handles multi-event chunks, and skips malformed JSON', async () => {
      const stream = new PassThrough();
      const tokens = [];
      const promise = parseSSEStream(stream, (delta) => tokens.push(delta));

      // Split one JSON event across two chunks + pack two events in the second chunk + malformed JSON
      stream.write('data: {"choices":[{"delta":{"content":"Hel');
      stream.write('lo "}}]}\n\ndata: {"choices":[{"delta":{"content":"World"}}]}\ndata: {bad-json}\n\n');
      stream.write('data: [DONE]\n\n');
      stream.end();

      const res = await promise;
      assert.equal(res.content, 'Hello World');
      assert.deepEqual(tokens, ['Hello ', 'World']);
      assert.equal(res.malformedEvents, 1);
    });

    it('rejects on upstream stream error and aborts cleanly on client disconnect', async () => {
      const errStream = new PassThrough();
      const errPromise = parseSSEStream(errStream, () => {});
      errStream.emit('error', new Error('Upstream TCP reset'));
      await assert.rejects(() => errPromise, /Upstream TCP reset/);

      const abortStream = new PassThrough();
      const ac = new AbortController();
      const abortPromise = parseSSEStream(abortStream, () => {}, ac.signal);
      ac.abort();
      await assert.rejects(() => abortPromise, /Client disconnected/);
    });

    it('does not append fallback text if stream already emitted partial tokens', async () => {
      const origGet = providerFactory.getProvider;
      try {
        providerFactory.getProvider = () => ({
          generateStream: async (_sys, _usr, onChunk) => {
            onChunk('Partial token ');
            throw new Error('Provider stream dropped');
          },
        });

        const gen = new AnswerGenerator();
        await assert.rejects(
          () =>
            gen.generateGroundedAnswer({
              systemPrompt: 'sys',
              userPrompt: 'usr',
              sourceReferences: [{ sourceNumber: 1, documentTitle: 'Doc', pageNumber: 1, snippet: 'Fact' }],
              isSufficient: true,
              onChunk: () => {},
            }),
          /Stream interrupted after partial output/
        );
      } finally {
        providerFactory.getProvider = origGet;
      }
    });
  });
});
