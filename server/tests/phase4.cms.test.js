const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_phase4_cms_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';

const app = require('../src/app');
const User = require('../src/models/User');
const KnowledgeBase = require('../src/models/KnowledgeBase');
const Document = require('../src/models/Document');
const DocumentChunk = require('../src/models/DocumentChunk');
const PortalEntry = require('../src/models/PortalEntry');
const AuditLog = require('../src/models/AuditLog');
const QueryAnalytics = require('../src/models/QueryAnalytics');
const retrievalService = require('../src/rag/retrievalService');
const providerFactory = require('../src/ai/providerFactory');
const { RAGPipeline } = require('../src/rag/ragPipeline');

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

describe('Phase 4 Admin CMS, Governance, User Provisioning & RAG Sync Suite', () => {
  let mongoReady = false;
  let server;
  let baseUrl;
  let adminToken;
  let facultyToken;
  let studentToken;
  let adminUser;
  let facultyUser;
  let studentUser;
  let activeKb;
  let docRecord;

  before(async () => {
    const launched = await startTestServer();
    server = launched.server;
    baseUrl = launched.baseUrl;

    mongoReady = await isLocalMongoAvailable();
    if (!mongoReady) return;

    await mongoose.connect(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();

    adminUser = await User.create({
      name: 'CMS Admin',
      email: 'cms_admin@campusiq.test',
      password: 'Password123!',
      role: 'admin',
      department: 'Administration',
    });
    facultyUser = await User.create({
      name: 'CMS Faculty',
      email: 'cms_faculty@campusiq.test',
      password: 'Password123!',
      role: 'faculty',
      department: 'CSE',
    });
    studentUser = await User.create({
      name: 'CMS Student',
      email: 'cms_student@campusiq.test',
      password: 'Password123!',
      role: 'student',
      department: 'CSE',
    });

    adminToken = jwt.sign({ id: adminUser._id, role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    facultyToken = jwt.sign({ id: facultyUser._id, role: 'faculty' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    studentToken = jwt.sign({ id: studentUser._id, role: 'student' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    activeKb = await KnowledgeBase.create({
      name: 'Campus Rules',
      slug: 'campus-rules-p4',
      department: 'Hostel',
      allowedRoles: ['student', 'faculty', 'admin'],
      status: 'active',
    });

    docRecord = await Document.create({
      title: 'Archived Campus Policy Doc',
      description: 'Official policy manual',
      originalFilename: 'policy.txt',
      storageLocation: 'uploads/policy-test.txt',
      mimeType: 'text/plain',
      knowledgeBase: activeKb._id,
      department: 'Hostel',
      section: 'hostel',
      status: 'ARCHIVED',
      currentVersion: 1,
      activeIngestionRunId: 'run-p4-1',
      chunkCount: 1,
      createdBy: adminUser._id,
    });

    await DocumentChunk.create({
      document: docRecord._id,
      knowledgeBase: activeKb._id,
      versionNumber: 1,
      department: 'Hostel',
      text: 'Hostel quiet hours begin at 10:30 PM nightly.',
      pageNumber: 1,
      pageRange: '1',
      chunkIndex: 0,
      embedding: new Array(768).fill(0.05),
      embeddingDimension: 768,
      embeddingModel: 'gemini-embedding-001',
      embeddingProvider: 'gemini',
      isSemanticEmbedding: true,
      ingestionRunId: 'run-p4-1',
      status: 'ARCHIVED',
    });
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

  it('1. blocks students and faculty from all Admin CMS, review queue, audit log, and user provisioning endpoints (403)', async (t) => {
    if (!mongoReady) return t.skip('Local MongoDB not running');

    for (const [method, endpoint] of [
      ['GET', '/api/admin/dashboard'],
      ['GET', '/api/admin/review-queue'],
      ['GET', '/api/admin/audit-logs'],
      ['POST', '/api/admin/portal-entries'],
      ['GET', '/api/admin/users'],
      ['POST', '/api/admin/users'],
    ]) {
      const sRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(sRes.status, 403, `Student should get 403 on ${method} ${endpoint}`);

      const fRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${facultyToken}` },
      });
      assert.equal(fRes.status, 403, `Faculty should get 403 on ${method} ${endpoint}`);
    }
  });

  it('2. enforces PortalEntry DRAFT -> IN_REVIEW -> PUBLISHED -> Pending Revision -> ARCHIVED -> RESTORED lifecycle without overwriting live published info', async (t) => {
    if (!mongoReady) return t.skip('Local MongoDB not running');

    // Create draft (even if payload attempts status: 'PUBLISHED', server forces DRAFT)
    const createRes = await fetch(`${baseUrl}/api/admin/portal-entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        section: 'transport',
        category: 'Bus Route',
        title: 'Route 12A Express',
        summary: 'Morning shuttle via City Center',
        content: 'Departs City Center at 7:30 AM sharp.',
        department: 'Transport',
        status: 'PUBLISHED',
        metadata: {
          routeNumber: '12A',
          stops: ['City Center (7:30 AM)', 'Main Gate (8:15 AM)'],
          contact: 'transport@campusiq.edu',
        },
      }),
    });
    const created = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.equal(created.data.status, 'DRAFT');
    const entryId = created.data._id;

    // Draft must NOT appear to students
    const studBefore = await fetch(`${baseUrl}/api/portal/sections/transport`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal((await studBefore.json()).data.entries.length, 0);

    // Submit for review -> appears in review queue
    const revRes = await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal((await revRes.json()).data.status, 'IN_REVIEW');

    const queueRes = await fetch(`${baseUrl}/api/admin/review-queue`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const queueData = (await queueRes.json()).data;
    assert.equal(queueData.portalEntries.length, 1);

    // Publish -> becomes visible to students
    const pubRes = await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal((await pubRes.json()).data.status, 'PUBLISHED');

    const studAfterPub = await fetch(`${baseUrl}/api/portal/sections/transport`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    const studEntries = (await studAfterPub.json()).data.entries;
    assert.equal(studEntries.length, 1);
    assert.equal(studEntries[0].title, 'Route 12A Express');

    // Editing a PUBLISHED entry must stage pendingRevision WITHOUT changing student-visible live title
    const editRes = await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: 'Route 12A Revised Schedule',
        content: 'Updated departure at 7:20 AM.',
      }),
    });
    const editBody = await editRes.json();
    assert.equal(editRes.status, 200);
    assert.equal(editBody.data.title, 'Route 12A Express');
    assert.equal(editBody.data.pendingRevision.title, 'Route 12A Revised Schedule');
    assert.equal(editBody.data.pendingRevision.status, 'DRAFT');

    // Student STILL sees original approved title
    const studDuringRev = await fetch(`${baseUrl}/api/portal/sections/transport`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal((await studDuringRev.json()).data.entries[0].title, 'Route 12A Express');

    // Approve pending revision -> student now sees revised title & revision=2
    await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}/review`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const approveRev = await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const approvedData = (await approveRev.json()).data;
    assert.equal(approvedData.title, 'Route 12A Revised Schedule');
    assert.equal(approvedData.revision, 2);
    assert.equal(approvedData.pendingRevision, null);

    // Archive -> disappears from student view; Restore -> returns as DRAFT (still hidden until re-published)
    await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}/archive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const studAfterArchive = await fetch(`${baseUrl}/api/portal/sections/transport`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal((await studAfterArchive.json()).data.entries.length, 0);

    const restRes = await fetch(`${baseUrl}/api/admin/portal-entries/${entryId}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal((await restRes.json()).data.status, 'DRAFT');
  });

  it('3. synchronizes Document & PortalEntry publication state with student RAG retrieval and excludes archived items immediately', async (t) => {
    if (!mongoReady) return t.skip('Local MongoDB not running');

    // 1) Archived document should NOT be retrieved for students
    const whileArchived = await retrievalService.retrieveContext('hostel quiet hours 10:30 PM', studentUser);
    assert.equal(whileArchived.chunks.length, 0);

    // 2) Restore archived doc -> READY (chunks ACTIVE, doc READY) -> still excluded for students until PUBLISHED
    const restRes = await fetch(`${baseUrl}/api/documents/${docRecord._id}/restore`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(restRes.status, 200);
    assert.equal((await restRes.json()).data.status, 'READY');

    const whileReady = await retrievalService.retrieveContext('hostel quiet hours 10:30 PM', studentUser);
    assert.equal(whileReady.chunks.length, 0);

    // 3) Publish document -> now retrieved for students!
    const pubDocRes = await fetch(`${baseUrl}/api/documents/${docRecord._id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(pubDocRes.status, 200);

    const afterDocPub = await retrievalService.retrieveContext('hostel quiet hours 10:30 PM', studentUser);
    assert.ok(afterDocPub.chunks.length >= 1);
    assert.match(afterDocPub.chunks[0].text, /10:30 PM/);

    // 4) Published PortalEntry (without needing a PDF!) also feeds student RAG cleanly and preserves privacy
    const portalCreate = await fetch(`${baseUrl}/api/admin/portal-entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        section: 'library',
        category: 'Operating Hours',
        title: 'Central Library Extended Exam Hours',
        summary: 'Library stays open until midnight during exams.',
        content: 'Central Library operates Mon-Sun from 8:00 AM to 12:00 AM during semester examinations.',
        department: 'Library',
        metadata: { hours: '8:00 AM - 12:00 AM' },
      }),
    });
    const libEntry = (await portalCreate.json()).data;

    // Draft PortalEntry excluded (must not be returned in retrieval candidates)
    const draftRag = await retrievalService.retrieveContext('Central Library Extended Exam Hours midnight', studentUser);
    assert.equal(
      draftRag.chunks.some((c) => c.metadata?.sourceType === 'portal_entry' || c.heading === 'Central Library Extended Exam Hours'),
      false
    );

    // Publish PortalEntry -> retrieved & student RAG pipeline answers cleanly without citations/sources
    await fetch(`${baseUrl}/api/admin/portal-entries/${libEntry._id}/publish`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const origProviderGet = providerFactory.getProvider;
    const origAnalytics = QueryAnalytics.create;
    try {
      QueryAnalytics.create = async () => ({});
      providerFactory.getProvider = () => ({
        generateAnswer: async () => ({
          content: 'The Central Library operates from 8:00 AM to 12:00 AM during exams [Source 1].',
          provider: 'mock',
          model: 'mock',
          tokensUsed: 15,
        }),
      });

      const pipeline = new RAGPipeline();
      const studentAnswer = await pipeline.executePipeline({
        query: 'Central Library Extended Exam Hours midnight',
        user: studentUser,
      });
      assert.equal(studentAnswer.answerStatus, 'GROUNDED');
      assert.doesNotMatch(studentAnswer.answer, /\[Source/i);
      assert.equal(studentAnswer.sourceReferences.length, 0);
    } finally {
      providerFactory.getProvider = origProviderGet;
      QueryAnalytics.create = origAnalytics;
    }

    // 5) Unpublish / Archive removes both immediately from RAG
    await fetch(`${baseUrl}/api/admin/portal-entries/${libEntry._id}/archive`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    await fetch(`${baseUrl}/api/documents/${docRecord._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    const afterRemoval = await retrievalService.retrieveContext('hostel quiet hours 10:30 PM', studentUser);
    assert.equal(afterRemoval.chunks.length, 0);
  });

  it('4. provisions faculty/admin accounts securely, enforces deactivation, and records AuditLog + dashboard metrics', async (t) => {
    if (!mongoReady) return t.skip('Local MongoDB not running');

    // Provision a faculty account as admin
    const provRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Dr. Faculty New',
        email: 'new_faculty@campusiq.test',
        password: 'Password123!',
        role: 'faculty',
        department: 'ECE',
      }),
    });
    const provBody = await provRes.json();
    assert.equal(provRes.status, 201);
    assert.equal(provBody.data.role, 'faculty');
    assert.equal(provBody.data.password, undefined);
    const provisionedId = provBody.data._id;

    // Self-deactivation or self-demotion rejected (400)
    const selfDeact = await fetch(`${baseUrl}/api/admin/users/${adminUser._id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(selfDeact.status, 400);

    // Deactivate provisioned user -> login rejected with 403
    const deactRes = await fetch(`${baseUrl}/api/admin/users/${provisionedId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(deactRes.status, 200);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'new_faculty@campusiq.test', password: 'Password123!' }),
    });
    assert.equal(loginRes.status, 403);

    // Verify Admin dashboard stats and AuditLog history reflect actions
    const dashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const dashData = (await dashRes.json()).data;
    assert.ok(dashData.documents.total >= 1);
    assert.ok(dashData.users.total >= 4);
    assert.ok(dashData.recentActivity.length >= 3);

    const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs?limit=20`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const auditBody = await auditRes.json();
    assert.equal(auditRes.status, 200);
    assert.ok(auditBody.data.items.some((a) => a.action === 'USER_PROVISIONED'));
    assert.ok(auditBody.data.items.some((a) => a.action === 'REVISION_PUBLISHED'));
  });
});
