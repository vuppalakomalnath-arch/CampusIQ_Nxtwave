const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_phase4_5_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';

const app = require('../src/app');
const User = require('../src/models/User');
const KnowledgeBase = require('../src/models/KnowledgeBase');
const Document = require('../src/models/Document');
const DocumentChunk = require('../src/models/DocumentChunk');
const PortalEntry = require('../src/models/PortalEntry');
const contentExtractionService = require('../src/services/contentExtractionService');
const contentQualityService = require('../src/services/contentQualityService');
const portalSearchService = require('../src/services/portalSearchService');
const rerankerService = require('../src/rag/rerankerService');

function isLocalMongoAvailable() {
  return new Promise((resolve) => {
    const socket = net.createConnection(27017, '127.0.0.1');
    socket.setTimeout(500);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function startTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

describe('Phase 4.5 Verified College Information Population, Quality & Search Suite', () => {
  let mongoReady = false;
  let server;
  let baseUrl;
  let adminToken;
  let studentToken;
  let adminUser;
  let studentUser;
  let kb;
  let transportDoc;

  before(async () => {
    const launched = await startTestServer();
    server = launched.server;
    baseUrl = launched.baseUrl;

    mongoReady = await isLocalMongoAvailable();
    if (!mongoReady) return;

    await mongoose.connect(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();

    adminUser = await User.create({
      name: 'Enrichment Admin',
      email: 'enrich_admin@campusiq.test',
      password: 'Password123!',
      role: 'admin',
      department: 'Administration',
    });
    studentUser = await User.create({
      name: 'Enrichment Student',
      email: 'enrich_student@campusiq.test',
      password: 'Password123!',
      role: 'student',
      department: 'CSE',
    });

    adminToken = jwt.sign({ id: adminUser._id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    studentToken = jwt.sign({ id: studentUser._id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    kb = await KnowledgeBase.create({
      name: 'College Details',
      slug: 'college-details',
      department: 'All',
      status: 'active',
      allowedRoles: ['student', 'faculty', 'admin'],
      createdBy: adminUser._id,
    });

    transportDoc = await Document.create({
      title: '04_Transport_and_Bus_Routes',
      originalFilename: '04_Transport_and_Bus_Routes.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 2048,
      storageLocation: 'supabase://campusiq-documents/04_Transport_and_Bus_Routes.pdf',
      department: 'Transport',
      section: 'transport',
      knowledgeBase: kb._id,
      uploadedBy: adminUser._id,
      status: 'READY',
      currentVersion: 1,
      chunkCount: 2,
      activeIngestionRunId: 'run_4_5_test',
    });

    await DocumentChunk.create([
      {
        document: transportDoc._id,
        knowledgeBase: kb._id,
        versionNumber: 1,
        ingestionRunId: 'run_4_5_test',
        chunkIndex: 0,
        pageNumber: 1,
        text: [
          'Holy Mary Institute of Technology & Science (https://www.hits.ac.in/) has 20 college owned busses covering twin cities and exclusive TSRTC buses from ECIL. Transportation Fee is Rs 35,000 to Rs 40,000.',
          'ROUTE NO - 1',
          'STARTING POINT : MEHADIPATNAM',
          'MEHADIPATNAM (PILLAR NO. 13)7:30 AM',
          'UPPAL7:55 AM',
          'CAMPUS9:10 AM',
          'ROUTE NO - 2',
          'STARTING POINT : AFZALGUNJ',
          'AFZALGUNJ7:35 AM',
          'CAMPUS9:15 AM',
        ].join('\n'),
        tokenCount: 55,
        status: 'ACTIVE',
      },
      {
        document: transportDoc._id,
        knowledgeBase: kb._id,
        versionNumber: 1,
        ingestionRunId: 'run_4_5_test',
        chunkIndex: 1,
        pageNumber: 2,
        text: 'Director Admissions Office: directoradmissions@hmgi.ac.in, +919848889963. UGC-Autonomous NAAC A Grade.',
        tokenCount: 15,
        status: 'ACTIVE',
      },
    ]);
  });

  after(async () => {
    if (mongoReady && mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. deterministically extracts verified transport routes & flags missing metadata without fabrication', () => {
    const sampleText = [
      '20 college owned busses and exclusive TSRTC buses from ECIL. Rs 35,000 to Rs 40,000.',
      'ROUTE NO - 1',
      'STARTING POINT : MEHADIPATNAM',
      'MEHADIPATNAM7:30 AM',
      'CAMPUS9:10 AM',
    ].join('\n');

    const extracted = contentExtractionService.extractTransportRoutes(sampleText, { _id: 'doc1' });
    assert.equal(extracted.length, 2);
    assert.equal(extracted[0].metadata.contact, '');
    assert.equal(extracted[1].metadata.routeNumber, '1');
    assert.equal(extracted[1].metadata.startingLocation, 'MEHADIPATNAM');
    assert.deepEqual(extracted[1].metadata.stops, ['MEHADIPATNAM (7:30 AM)', 'CAMPUS (9:10 AM)']);
    assert.ok(extracted[1].extractionWarnings.length > 0);

    const quality = contentQualityService.assessSectionQuality({
      section: 'hostel',
      title: 'Boys & Girls Hostel Facility',
      content: 'Hostel fees payable separately.',
      metadata: {},
    });
    assert.equal(quality.hasWarnings, true);
    assert.ok(quality.warnings.length >= 2);
    assert.ok(quality.missingRecommended.includes('rules'));
  });

  it('2. extracts DRAFT entries idempotently and rejects duplicate manual entries with HTTP 409', async (t) => {
    if (!mongoReady) {
      t.skip('Local MongoDB 127.0.0.1:27017 is not running');
      return;
    }

    const extractRes = await fetch(`${baseUrl}/api/admin/documents/${transportDoc._id}/extract`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ skipDuplicates: true }),
    });
    assert.equal(extractRes.status, 200);
    const extractJson = await extractRes.json();
    assert.equal(extractJson.data.createdCount, 5);
    assert.ok(extractJson.data.createdEntries.every((e) => e.status === 'DRAFT'));

    // Re-running extraction must skip all 5 as duplicates rather than inserting duplicate drafts
    const rerunRes = await fetch(`${baseUrl}/api/admin/documents/${transportDoc._id}/extract`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ skipDuplicates: true }),
    });
    assert.equal(rerunRes.status, 200);
    const rerunJson = await rerunRes.json();
    assert.equal(rerunJson.data.createdCount, 0);
    assert.equal(rerunJson.data.skippedDuplicates.length, 5);

    // Manual creation of duplicate Route 1 triggers 409 DUPLICATE_ENTRY
    const dupRes = await fetch(`${baseUrl}/api/admin/portal-entries`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        section: 'transport',
        category: 'Bus Route',
        title: 'Bus Route 1 — MEHADIPATNAM',
        summary: 'Duplicate route check',
        content: 'Duplicate route check content',
        metadata: { routeNumber: '1' },
      }),
    });
    assert.equal(dupRes.status, 409);
  });

  it('3. enforces verification workflow and blocks INCOMPLETE/REJECTED entries from publishing or student view', async (t) => {
    if (!mongoReady) {
      t.skip('Local MongoDB 127.0.0.1:27017 is not running');
      return;
    }

    const entries = await PortalEntry.find({ section: 'transport' }).lean();
    const route1 = entries.find((e) => e.metadata?.routeNumber === '1');
    const route2 = entries.find((e) => e.metadata?.routeNumber === '2');
    assert.ok(route1 && route2);

    // Flag Route 2 INCOMPLETE and ensure publish is blocked (400)
    const incRes = await fetch(`${baseUrl}/api/admin/portal-entries/${route2._id}/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        verificationStatus: 'INCOMPLETE',
        verificationNotes: 'Needs transport contact check',
      }),
    });
    assert.equal(incRes.status, 200);

    const blockedPubRes = await fetch(`${baseUrl}/api/admin/portal-entries/${route2._id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(blockedPubRes.status, 400);

    // Verify Route 1 and publish it
    const verifyRes = await fetch(`${baseUrl}/api/admin/portal-entries/${route1._id}/verify`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        verificationStatus: 'VERIFIED',
        verificationNotes: 'Confirmed against official transport sheet',
      }),
    });
    assert.equal(verifyRes.status, 200);

    const pubRes = await fetch(`${baseUrl}/api/admin/portal-entries/${route1._id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(pubRes.status, 200);

    // Student sees ONLY Route 1 via section & search endpoints, never Route 2 (DRAFT/INCOMPLETE) or private metadata
    const searchRes = await fetch(`${baseUrl}/api/portal/search?q=MEHADIPATNAM`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.equal(searchJson.data.items.length, 1);
    assert.equal(searchJson.data.items[0].title, 'Bus Route 1 — MEHADIPATNAM');
    assert.equal(searchJson.data.items[0].sourceDocument, undefined);
    assert.equal(searchJson.data.items[0].sourceExcerpt, undefined);
  });

  it('4. deduplicates overlapping PortalEntry and DocumentChunk evidence and invalidates search cache on archive', async (t) => {
    if (!mongoReady) {
      t.skip('Local MongoDB 127.0.0.1:27017 is not running');
      return;
    }

    const curated = await portalSearchService.searchPublishedEntries('MEHADIPATNAM bus route', studentUser);
    assert.equal(curated.length, 1);
    assert.equal(curated[0].metadata.sourceType, 'portal_entry');

    const redundantChunk = {
      _id: 'chunk_dup_1',
      metadata: { sourceType: 'document_chunk' },
      text: `${curated[0].text} additional transport sheet text`,
      finalScore: 0.99,
    };

    const reranked = rerankerService.rerank('MEHADIPATNAM bus route', [...curated, redundantChunk], 5);
    assert.equal(reranked.length, 1);
    assert.equal(reranked[0].metadata.sourceType, 'portal_entry');

    const versionBefore = portalSearchService.contentVersion;
    const route1 = await PortalEntry.findOne({ title: 'Bus Route 1 — MEHADIPATNAM' }).lean();
    const archiveRes = await fetch(`${baseUrl}/api/admin/portal-entries/${route1._id}/archive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(archiveRes.status, 200);
    assert.ok(portalSearchService.contentVersion > versionBefore);

    const postArchive = await portalSearchService.searchPublishedEntries('MEHADIPATNAM bus route', studentUser);
    assert.equal(postArchive.length, 0);
  });

  it('5. returns real 9-section completeness metrics without fabricated percentages', async (t) => {
    if (!mongoReady) {
      t.skip('Local MongoDB 127.0.0.1:27017 is not running');
      return;
    }

    const res = await fetch(`${baseUrl}/api/admin/completeness`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.data.sections.length, 9);
    assert.equal(json.data.documents.total, 1);
    assert.equal(json.data.documentInventory[0].extractedEntryCount, 5);
    assert.equal(json.data.sections.find((s) => s.section === 'library').readiness, 'NEEDS_OFFICIAL_INFO');

    // Students are blocked (403)
    const studentForbidden = await fetch(`${baseUrl}/api/admin/completeness`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(studentForbidden.status, 403);
  });

  it('6. preserves global KB and General college info when filtering by a specific student department and ranks exact phrase matches cleanly', async (t) => {
    if (!mongoReady) {
      t.skip('Local MongoDB 127.0.0.1:27017 is not running');
      return;
    }

    const retrievalService = require('../src/rag/retrievalService');

    const checklistDoc = await Document.create({
      title: '01_Admissions_Procedure_and_Intake',
      originalFilename: '01_Admissions_Procedure_and_Intake.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 2048,
      storageLocation: 'supabase://campusiq-documents/01_Admissions.pdf',
      department: 'Admissions',
      section: 'circulars',
      knowledgeBase: kb._id,
      uploadedBy: adminUser._id,
      status: 'PUBLISHED',
      currentVersion: 1,
      chunkCount: 2,
      activeIngestionRunId: 'run_4_5_checklist',
    });

    await DocumentChunk.create([
      {
        document: checklistDoc._id,
        knowledgeBase: kb._id,
        versionNumber: 1,
        ingestionRunId: 'run_4_5_checklist',
        chunkIndex: 0,
        pageNumber: 6,
        department: 'Admissions',
        text: 'DOCUMENTS REQUIRED FOR ADMISSION\n1. SSC Marks Memo\n2. Intermediate Pass Certificate\n3. Transfer Certificate (TC)\n4. TSEAMCET Rank Card & Hall Ticket',
        tokenCount: 28,
        status: 'ACTIVE',
      },
      {
        document: checklistDoc._id,
        knowledgeBase: kb._id,
        versionNumber: 1,
        ingestionRunId: 'run_4_5_checklist',
        chunkIndex: 1,
        pageNumber: 1,
        department: 'Admissions',
        text: 'Candidate counseling requires marks memo for eligibility verification.',
        tokenCount: 9,
        status: 'ACTIVE',
      },
    ]);

    // Global KB ("College Details", type='global' -> wait, default type='global') must still be searchable even when department='Computer Science'
    const scopedResult = await retrievalService.retrieveContext(
      'What documents are required for admission?',
      studentUser,
      { department: 'Computer Science' }
    );
    assert.equal(scopedResult.isSufficient, true);
    assert.ok(scopedResult.chunks.length >= 1);
    assert.match(scopedResult.chunks[0].text, /DOCUMENTS REQUIRED/i);
    // Notice transportDoc (status='READY') must STILL be excluded for student
    assert.equal(
      scopedResult.chunks.some((c) => String(c.document?._id || c.document) === String(transportDoc._id)),
      false
    );
  });

  it('7. restricts original documents and raw chat sourceReferences strictly to admin and Admissions faculty while allowing CSE faculty retrieval-only answers', async (t) => {
    if (!mongoReady) {
      t.skip('Local MongoDB 127.0.0.1:27017 is not running');
      return;
    }

    const { RAGPipeline } = require('../src/rag/ragPipeline');
    const publishedDoc = await Document.findOne({ status: 'PUBLISHED' }).lean();
    assert.ok(publishedDoc);

    const admissionsFaculty = await User.create({
      name: 'Admissions Faculty',
      email: 'admissions_fac@campusiq.test',
      password: 'Password123!',
      role: 'faculty',
      department: 'Admissions',
    });
    const cseFaculty = await User.create({
      name: 'CSE Faculty',
      email: 'cse_fac@campusiq.test',
      password: 'Password123!',
      role: 'faculty',
      department: 'CSE',
    });

    const admToken = jwt.sign({ id: admissionsFaculty._id, role: 'faculty' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const cseToken = jwt.sign({ id: cseFaculty._id, role: 'faculty' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    // Admissions faculty CAN access /api/documents & /api/portal/documents
    const admDocs = await fetch(`${baseUrl}/api/documents`, { headers: { Authorization: `Bearer ${admToken}` } });
    assert.equal(admDocs.status, 200);
    const admDocsJson = await admDocs.json();
    assert.ok(admDocsJson.count >= 1);

    const admPortalDoc = await fetch(`${baseUrl}/api/portal/documents/${publishedDoc._id}`, {
      headers: { Authorization: `Bearer ${admToken}` },
    });
    assert.equal(admPortalDoc.status, 200);

    // Non-Admissions (CSE) faculty CANNOT access original docs or /api/portal/documents (403)
    const cseListDocs = await fetch(`${baseUrl}/api/documents`, { headers: { Authorization: `Bearer ${cseToken}` } });
    assert.equal(cseListDocs.status, 200);
    const cseListJson = await cseListDocs.json();
    assert.equal(cseListJson.count, 0);

    const cseDocDetail = await fetch(`${baseUrl}/api/documents/${publishedDoc._id}`, {
      headers: { Authorization: `Bearer ${cseToken}` },
    });
    assert.equal(cseDocDetail.status, 403);

    const csePortalDocs = await fetch(`${baseUrl}/api/portal/documents`, {
      headers: { Authorization: `Bearer ${cseToken}` },
    });
    assert.equal(csePortalDocs.status, 403);

    // Chat RAG: both receive grounded answer, but ONLY Admissions faculty sees sourceReferences
    const pipeline = new RAGPipeline();
    const admChat = await pipeline.executePipeline({
      query: 'What documents are required for admission?',
      user: admissionsFaculty,
    });
    const cseChat = await pipeline.executePipeline({
      query: 'What documents are required for admission?',
      user: cseFaculty,
    });
    assert.equal(admChat.answerStatus, 'GROUNDED');
    assert.ok(admChat.sourceReferences.length >= 1);
    assert.equal(cseChat.answerStatus, 'GROUNDED');
    assert.equal(cseChat.sourceReferences.length, 0);
    assert.equal(/\[Source\s*\d+/i.test(cseChat.answer), false);
  });
});
