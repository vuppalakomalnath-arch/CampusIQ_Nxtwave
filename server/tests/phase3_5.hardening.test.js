const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const http = require('node:http');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_phase3_5_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';

const app = require('../src/app');
const User = require('../src/models/User');
const Document = require('../src/models/Document');
const DocumentChunk = require('../src/models/DocumentChunk');
const KnowledgeBase = require('../src/models/KnowledgeBase');
const QueryAnalytics = require('../src/models/QueryAnalytics');
const Conversation = require('../src/models/Conversation');
const Message = require('../src/models/Message');
const storageService = require('../src/services/storageService');
const { StorageService } = require('../src/services/storageService');
const { validateEnv } = require('../src/config/env');
const documentService = require('../src/services/documentService');
const documentController = require('../src/controllers/documentController');
const conversationService = require('../src/services/conversationService');
const vectorStoreService = require('../src/rag/vectorStoreService');
const hybridSearchService = require('../src/rag/hybridSearchService');
const citationValidator = require('../src/rag/citationValidator');
const retrievalService = require('../src/rag/retrievalService');
const providerFactory = require('../src/ai/providerFactory');
const { RAGPipeline } = require('../src/rag/ragPipeline');

function startTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

describe('Phase 3.5 Security, Privacy & RAG Reliability Hardening', () => {
  it('1. preserves sourceNumber mapping when a subset of sources is cited', () => {
    const refs = [
      { sourceNumber: 1, documentTitle: 'Doc A', pageNumber: 1 },
      { sourceNumber: 2, documentTitle: 'Doc B', pageNumber: 2 },
      { sourceNumber: 3, documentTitle: 'Doc C', pageNumber: 4 },
    ];
    const res = citationValidator.validateCitations(
      'Rule one [Source 1] and rule three [Source 3, Page 4].',
      refs
    );
    assert.equal(res.passed, true);
    assert.equal(res.citedSourceReferences.length, 2);
    assert.equal(res.citedSourceReferences[0].sourceNumber, 1);
    assert.equal(res.citedSourceReferences[1].sourceNumber, 3);
  });

  it('2. downgrades explicit refusal responses from High Confidence to UNAVAILABLE', async () => {
    const origRetrieve = retrievalService.retrieveContext;
    const origProviderGet = providerFactory.getProvider;
    const origAnalytics = QueryAnalytics.create;

    try {
      QueryAnalytics.create = async () => ({});
      retrievalService.retrieveContext = async () => ({
        query: 'What are the campus hostel gate curfew timings?',
        chunks: [
          {
            document: { _id: '507f1f77bcf86cd799439011', title: 'Fees Doc' },
            knowledgeBase: { name: 'college details' },
            department: 'Admissions',
            pageNumber: 5,
            pageRange: '5',
            chunkIndex: 0,
            relevanceScore: 0.81,
            text: 'Hostel fees are paid separately depending on accommodation.',
            metadata: { documentTitle: 'Fees Doc', originalFilename: 'fees.pdf' },
          },
        ],
        confidenceScore: 0.81,
        confidenceCategory: 'High',
        topRelevanceScore: 0.81,
        retrievedCandidateCount: 5,
        selectedChunkCount: 1,
        searchLatencyMs: 20,
        retrievalMethod: 'hybrid_rrf',
        semanticSearchAvailable: true,
        timings: {},
        isSufficient: true,
      });

      providerFactory.getProvider = () => ({
        generateAnswer: async () => ({
          content:
            'The available college documents do not provide enough information about this. Specifically, they do not contain hostel curfew timings [Source 1].',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          tokensUsed: 40,
        }),
      });

      const pipeline = new RAGPipeline();
      const out = await pipeline.executePipeline({
        query: 'What are the campus hostel gate curfew timings?',
        user: { _id: '507f1f77bcf86cd799439001', role: 'student' },
      });

      assert.equal(out.answerStatus, 'UNAVAILABLE');
      assert.equal(out.retrievalMetadata.confidenceCategory, 'Unavailable');
      assert.equal(out.retrievalMetadata.confidenceScore, 0);
      assert.equal(out.retrievalMetadata.topRelevanceScore, 0.81);
    } finally {
      retrievalService.retrieveContext = origRetrieve;
      providerFactory.getProvider = origProviderGet;
      QueryAnalytics.create = origAnalytics;
    }
  });

  it('3. blocks current-directory "." and baseDir resolution in storageService.resolveSafePath', () => {
    assert.throws(() => storageService.resolveSafePath('.'), /Access denied/);
    assert.throws(() => storageService.resolveSafePath('./'), /Access denied/);
    assert.throws(() => storageService.resolveSafePath(storageService.uploadDir), /Access denied/);
  });

  it('4. allowlists updateDocument fields and blocks protected field mutation', async () => {
    const origFindById = Document.findById;
    const origFindByIdAndUpdate = Document.findByIdAndUpdate;
    let capturedUpdate = null;

    try {
      Document.findById = () => ({
        populate: async () => ({
          _id: '507f1f77bcf86cd799439012',
          knowledgeBase: { status: 'active', allowedRoles: ['admin', 'faculty'] },
        }),
      });
      Document.findByIdAndUpdate = async (id, update) => {
        capturedUpdate = update;
        return { _id: id, ...update.$set };
      };

      const updated = await documentService.updateDocument(
        '507f1f77bcf86cd799439012',
        {
          title: 'Updated Title',
          status: 'READY',
          storageLocation: '/etc/passwd',
          createdBy: '507f1f77bcf86cd799439099',
        },
        { _id: '507f1f77bcf86cd799439002', role: 'admin' }
      );

      assert.equal(updated.title, 'Updated Title');
      assert.deepEqual(capturedUpdate.$set, { title: 'Updated Title', updatedBy: '507f1f77bcf86cd799439002' });

      await assert.rejects(
        () =>
          documentService.updateDocument(
            '507f1f77bcf86cd799439012',
            { status: 'READY', storageLocation: 'bad/path.pdf' },
            { _id: '507f1f77bcf86cd799439002', role: 'admin' }
          ),
        (err) => err.statusCode === 400
      );
    } finally {
      Document.findById = origFindById;
      Document.findByIdAndUpdate = origFindByIdAndUpdate;
    }
  });

  it('5. restricts faculty document management strictly to KnowledgeBase.allowedRoles', async () => {
    const origUserFindById = User.findById;
    const origDocFindById = Document.findById;
    const origKbFind = KnowledgeBase.find;

    const { server, baseUrl } = await startTestServer();
    try {
      const facultyUser = { _id: '507f1f77bcf86cd799439022', role: 'faculty', name: 'Faculty' };
      User.findById = () => ({ select: async () => facultyUser });

      const facultyToken = jwt.sign({ id: facultyUser._id }, process.env.JWT_SECRET, { expiresIn: '5m' });

      // Faculty attempting GET /api/documents/:id on admin-only KB should receive 403
      Document.findById = () => ({
        populate: () => ({
          populate: async () => ({
            _id: '507f1f77bcf86cd799439077',
            title: 'Admin Internal Doc',
            knowledgeBase: { status: 'active', allowedRoles: ['admin'] },
          }),
        }),
      });

      const getRes = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439077`, {
        headers: { Authorization: `Bearer ${facultyToken}` },
      });
      assert.equal(getRes.status, 403);

      // Faculty attempting PUT /api/documents/:id on admin-only KB should receive 403
      Document.findById = () => ({
        populate: async () => ({
          _id: '507f1f77bcf86cd799439077',
          knowledgeBase: { status: 'active', allowedRoles: ['admin'] },
        }),
      });

      const putRes = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439077`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${facultyToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ title: 'Unauthorized Rename' }),
      });
      assert.equal(putRes.status, 403);

      // Faculty listing documents returns empty array when no active KBs include faculty
      KnowledgeBase.find = () => ({
        select: () => ({ lean: async () => [] }),
      });
      const listRes = await fetch(`${baseUrl}/api/documents`, {
        headers: { Authorization: `Bearer ${facultyToken}` },
      });
      assert.equal(listRes.status, 200);
      const listJson = await listRes.json();
      assert.equal(listJson.count, 0);
    } finally {
      User.findById = origUserFindById;
      Document.findById = origDocFindById;
      KnowledgeBase.find = origKbFind;
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('6. destroys file stream on aborted client response and handles post-header stream errors safely', async () => {
    const origGetAuthFile = documentService.getAuthorizedDocumentFile;

    try {
      let destroyed = false;
      const fakeStream = new EventEmitter();
      fakeStream.destroyed = false;
      fakeStream.destroy = () => {
        destroyed = true;
        fakeStream.destroyed = true;
      };
      fakeStream.pipe = () => {};

      documentService.getAuthorizedDocumentFile = async () => ({
        doc: { mimeType: 'application/pdf' },
        fileStream: fakeStream,
        safeFilename: 'test.pdf',
      });

      const res = new EventEmitter();
      res.headersSent = true;
      res.writableEnded = false;
      res.setHeader = () => {};
      res.end = () => {
        res.writableEnded = true;
      };

      let nextCalled = false;
      await documentController.getDocumentFile(
        { params: { id: '507f1f77bcf86cd799439011' }, query: {}, user: { role: 'student' } },
        res,
        () => {
          nextCalled = true;
        }
      );

      // Simulate client abort before stream ends
      res.emit('close');
      assert.equal(destroyed, true);

      // Simulate stream error after headers already sent -> should NOT call next(err)
      fakeStream.emit('error', new Error('Disk read failure'));
      assert.equal(nextCalled, false);
      assert.equal(res.writableEnded, true);
    } finally {
      documentService.getAuthorizedDocumentFile = origGetAuthFile;
    }
  });

  it('7. supports private Supabase Storage upload/download/delete and rejects invalid supabase:// paths', async () => {
    assert.throws(
      () =>
        validateEnv({
          MONGODB_URI: 'mongodb://127.0.0.1:27017/test',
          JWT_SECRET: 'test_only_strong_jwt_secret_key_1234567890',
          DOCUMENT_STORAGE_PROVIDER: 'supabase',
        }),
      /SUPABASE_URL/
    );

    const store = new Map();
    const mockSupabaseClient = {
      storage: {
        from: (bucket) => {
          assert.equal(bucket, 'campusiq-documents');
          return {
            upload: async (key, buffer) => {
              store.set(key, Buffer.from(buffer));
              return { data: { path: key }, error: null };
            },
            download: async (key) => {
              const buf = store.get(key);
              if (!buf) return { data: null, error: { message: 'Object not found' } };
              return {
                data: {
                  arrayBuffer: async () => buf,
                },
                error: null,
              };
            },
            remove: async (keys) => {
              keys.forEach((k) => store.delete(k));
              return { data: keys, error: null };
            },
          };
        },
      },
    };

    const sbStorage = new StorageService({
      provider: 'supabase',
      bucket: 'campusiq-documents',
      supabaseUrl: 'https://example.supabase.co',
      supabaseServiceRoleKey: 'mock-key',
      supabaseClient: mockSupabaseClient,
    });

    assert.throws(() => sbStorage.parseSupabaseKey('supabase://../secret.pdf'), /Access denied/);
    assert.throws(() => sbStorage.parseSupabaseKey('supabase:///leading.pdf'), /Access denied/);

    const saved = await sbStorage.saveFile({
      originalname: 'circular.pdf',
      mimetype: 'application/pdf',
      size: 12,
      buffer: Buffer.from('hello-pdf-ok'),
    });
    assert.ok(saved.storageLocation.startsWith('supabase://documents/'));
    assert.ok(saved.storageLocation.endsWith('.pdf'));

    const downloaded = await sbStorage.getFileBuffer(saved.storageLocation);
    assert.equal(downloaded.toString('utf8'), 'hello-pdf-ok');

    const stream = await sbStorage.getFileStream(saved.storageLocation);
    const chunks = [];
    for await (const c of stream) chunks.push(c);
    assert.equal(Buffer.concat(chunks).toString('utf8'), 'hello-pdf-ok');

    const deleted = await sbStorage.deleteFile(saved.storageLocation);
    assert.equal(deleted, true);

    await assert.rejects(
      () => sbStorage.getFileBuffer(saved.storageLocation),
      (err) => err.statusCode === 404
    );
  });

  it('8. enforces admin-only publish lifecycle and rejects faculty on admin document mutations', async () => {
    const origUserFind = User.findById;
    const origDocFindById = Document.findById;
    const origDocCount = Document.countDocuments;
    const origChunkCount = DocumentChunk.countDocuments;
    const origKbUpdate = KnowledgeBase.findByIdAndUpdate;
    const { server, baseUrl } = await startTestServer();

    try {
      const mockDoc = {
        _id: '507f1f77bcf86cd799439055',
        status: 'READY',
        chunkCount: 8,
        knowledgeBase: { _id: '507f1f77bcf86cd799439088', status: 'active', allowedRoles: ['student', 'faculty'] },
        reviewedBy: null,
        reviewedAt: null,
        publishedBy: null,
        publishedAt: null,
        save: async function save() {
          return this;
        },
      };

      Document.findById = () => ({ populate: async () => mockDoc });
      Document.countDocuments = async () => (mockDoc.status === 'PUBLISHED' ? 1 : 0);
      DocumentChunk.countDocuments = async () => 8;
      KnowledgeBase.findByIdAndUpdate = async () => ({});

      const adminUser = { _id: '507f1f77bcf86cd799439009', role: 'admin', name: 'Admin' };
      const reviewed = await documentService.submitForReview(mockDoc._id, adminUser);
      assert.equal(reviewed.status, 'IN_REVIEW');
      assert.ok(reviewed.reviewedAt);

      const published = await documentService.publishDocument(mockDoc._id, adminUser);
      assert.equal(published.status, 'PUBLISHED');
      assert.ok(published.publishedAt);

      const unpublished = await documentService.unpublishDocument(mockDoc._id, adminUser);
      assert.equal(unpublished.status, 'READY');
      assert.equal(unpublished.publishedAt, null);

      mockDoc.status = 'PROCESSING';
      await assert.rejects(() => documentService.publishDocument(mockDoc._id, adminUser), /must finish processing/);

      // Faculty attempting POST /publish or POST /upload gets HTTP 403
      const facultyUser = { _id: '507f1f77bcf86cd799439002', role: 'faculty', name: 'Faculty' };
      User.findById = () => ({ select: async () => facultyUser });
      const facultyToken = jwt.sign({ id: facultyUser._id, role: 'faculty' }, process.env.JWT_SECRET, { expiresIn: '1h' });

      const pubRes = await fetch(`${baseUrl}/api/documents/${mockDoc._id}/publish`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${facultyToken}` },
      });
      assert.equal(pubRes.status, 403);

      const uploadRes = await fetch(`${baseUrl}/api/documents/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${facultyToken}` },
      });
      assert.equal(uploadRes.status, 403);
    } finally {
      User.findById = origUserFind;
      Document.findById = origDocFindById;
      Document.countDocuments = origDocCount;
      DocumentChunk.countDocuments = origChunkCount;
      KnowledgeBase.findByIdAndUpdate = origKbUpdate;
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('9. excludes READY and IN_REVIEW chunks from student RAG retrieval while allowing PUBLISHED chunks', async () => {
    assert.equal(
      vectorStoreService.isChunkAuthorizedAndCurrent(
        {
          isSemanticEmbedding: true,
          document: { status: 'READY', activeIngestionRunId: 'r1' },
          knowledgeBase: { status: 'active' },
          ingestionRunId: 'r1',
        },
        { userRole: 'student', allowedDocumentStatuses: ['PUBLISHED'] }
      ),
      false
    );
    assert.equal(
      vectorStoreService.isChunkAuthorizedAndCurrent(
        {
          isSemanticEmbedding: true,
          document: { status: 'PUBLISHED', activeIngestionRunId: 'r1' },
          knowledgeBase: { status: 'active' },
          ingestionRunId: 'r1',
        },
        { userRole: 'student', allowedDocumentStatuses: ['PUBLISHED'] }
      ),
      true
    );

    const origKbFind = KnowledgeBase.find;
    const origHybridSearch = hybridSearchService.search;
    let capturedFilter = null;
    try {
      KnowledgeBase.find = () => ({ select: async () => [{ _id: 'kb1', name: 'General', department: 'All' }] });
      hybridSearchService.search = async (_q, filter) => {
        capturedFilter = filter;
        return { candidates: [], retrievedCandidateCount: 0, retrievalMethod: 'keyword_fallback', semanticSearchAvailable: false, timings: {} };
      };

      await retrievalService.retrieveContext('admissions fees', { _id: 's1', role: 'student' });
      assert.deepEqual(capturedFilter.allowedDocumentStatuses, ['PUBLISHED']);

      await retrievalService.retrieveContext('admissions fees', { _id: 'a1', role: 'admin' });
      assert.deepEqual(capturedFilter.allowedDocumentStatuses, ['READY', 'IN_REVIEW', 'PUBLISHED']);
    } finally {
      KnowledgeBase.find = origKbFind;
      hybridSearchService.search = origHybridSearch;
    }
  });

  it('10. hides inline citations, source cards, and filenames from student RAG streams while validating internally', async () => {
    const streamed = [];
    const filter = citationValidator.createStreamFilter(
      [{ sourceNumber: 1, documentTitle: 'Hostel_Manual_Internal.pdf', pageNumber: 3 }],
      (chunk) => streamed.push(chunk),
      { stripCitationsForClient: true }
    );
    filter.push('The hostel gate closes at 10:00 PM [Sou');
    filter.push('rce 1, Page 3] for all residents.');
    filter.flush();

    const streamedText = streamed.join('');
    assert.doesNotMatch(streamedText, /\[Source/i);
    assert.match(streamedText, /The hostel gate closes at 10:00 PM for all residents\./);

    const origRetrieve = retrievalService.retrieveContext;
    const origProviderGet = providerFactory.getProvider;
    const origAnalytics = QueryAnalytics.create;
    let analyticsRecorded = null;
    try {
      QueryAnalytics.create = async (payload) => {
        analyticsRecorded = payload;
        return payload;
      };
      retrievalService.retrieveContext = async () => ({
        query: 'Hostel gate curfew',
        chunks: [
          {
            document: { _id: '507f1f77bcf86cd799439011', title: 'Hostel_Manual_Internal.pdf' },
            knowledgeBase: { name: 'Hostel KB' },
            department: 'Hostel',
            pageNumber: 3,
            pageRange: '3',
            chunkIndex: 0,
            relevanceScore: 0.91,
            text: 'The hostel gate closes at 10:00 PM on weekdays.',
            metadata: { documentTitle: 'Hostel_Manual_Internal.pdf', originalFilename: 'Hostel_Manual_Internal.pdf' },
          },
        ],
        confidenceScore: 0.91,
        confidenceCategory: 'High',
        topRelevanceScore: 0.91,
        retrievedCandidateCount: 2,
        selectedChunkCount: 1,
        searchLatencyMs: 12,
        retrievalMethod: 'hybrid_rrf',
        semanticSearchAvailable: true,
        timings: {},
        isSufficient: true,
      });
      providerFactory.getProvider = () => ({
        generateAnswer: async () => ({
          content: 'The hostel gate closes at 10:00 PM on weekdays [Source 1, Page 3].',
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          tokensUsed: 25,
        }),
      });

      const pipeline = new RAGPipeline();
      const out = await pipeline.executePipeline({
        query: 'Hostel gate curfew',
        user: { _id: 's1', role: 'student' },
      });

      assert.equal(out.answerStatus, 'GROUNDED');
      assert.doesNotMatch(out.answer, /\[Source/i);
      assert.equal(out.sourceReferences.length, 0);
      assert.ok(out.suggestedFollowUps.every((q) => !q.includes('Hostel_Manual_Internal.pdf')));
      assert.equal(analyticsRecorded.answerStatus, 'GROUNDED');
      assert.equal(analyticsRecorded.citationValidationFailed, false);
    } finally {
      retrievalService.retrieveContext = origRetrieve;
      providerFactory.getProvider = origProviderGet;
      QueryAnalytics.create = origAnalytics;
    }
  });

  it('11. strips source references and citations in student conversation history and exports', async () => {
    const origConvFind = Conversation.findOne;
    const origMsgFind = Message.find;
    try {
      Conversation.findOne = () => ({
        populate: async () => ({
          _id: 'c1',
          title: 'Hostel Inquiry',
          departmentScope: 'Hostel',
          createdAt: new Date('2026-01-01T10:00:00Z'),
        }),
      });
      Message.find = () => ({
        sort: async () => [
          {
            _id: 'm1',
            role: 'assistant',
            content: 'Hostel curfew is 10:00 PM [Source 1].',
            answerStatus: 'GROUNDED',
            sourceReferences: [{ documentTitle: 'Secret.pdf', department: 'Hostel', pageNumber: 2, relevanceScore: 0.9 }],
            retrievalMetadata: { confidenceCategory: 'High', topRelevanceScore: 0.9 },
            createdAt: new Date('2026-01-01T10:01:00Z'),
          },
        ],
      });

      const studentView = await conversationService.getConversation('c1', { _id: 'u1', role: 'student' });
      assert.equal(studentView.messages[0].sourceReferences.length, 0);
      assert.equal(studentView.messages[0].retrievalMetadata.topRelevanceScore, undefined);
      assert.doesNotMatch(studentView.messages[0].content, /\[Source/i);

      const exportedMd = await conversationService.exportConversation('c1', { _id: 'u1', role: 'student' }, 'markdown');
      assert.doesNotMatch(exportedMd, /Cited Sources|Secret\.pdf|\[Source/);

      const exportedJson = await conversationService.exportConversation('c1', { _id: 'u1', role: 'student' }, 'json');
      assert.equal(exportedJson.messages[0].sources, undefined);
      assert.doesNotMatch(exportedJson.messages[0].content, /\[Source/i);
    } finally {
      Conversation.findOne = origConvFind;
      Message.find = origMsgFind;
    }
  });
});
