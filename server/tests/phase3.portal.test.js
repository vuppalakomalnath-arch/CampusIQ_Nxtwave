const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_phase3_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';

const app = require('../src/app');
const User = require('../src/models/User');
const KnowledgeBase = require('../src/models/KnowledgeBase');
const Document = require('../src/models/Document');
const PortalEntry = require('../src/models/PortalEntry');
const storageService = require('../src/services/storageService');

function isLocalMongoAvailable() {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: '127.0.0.1', port: 27017, timeout: 1000 });
    sock.on('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.on('error', () => resolve(false));
    sock.on('timeout', () => {
      sock.destroy();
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

describe('Phase 3 Student Portal API & Authorization Suite', () => {
  let server;
  let baseUrl;
  let mongoReady = false;
  let studentToken;
  let adminToken;
  let testFile;

  let readyDocId;
  let archivedDocId;
  let restrictedDocId;

  before(async () => {
    const started = await startTestServer();
    server = started.server;
    baseUrl = started.baseUrl;

    mongoReady = await isLocalMongoAvailable();
    if (!mongoReady) return;

    await mongoose.connect(process.env.MONGODB_URI);
    await mongoose.connection.dropDatabase();

    storageService.ensureUploadDir();
    testFile = path.join(storageService.uploadDir, `phase3-portal-${Date.now()}.txt`);
    fs.writeFileSync(testFile, 'Official Hostel Notice: Gate closes at 10:00 PM.', 'utf8');

    const student = await User.create({
      name: 'Portal Student',
      email: 'portal.student@campusiq.edu',
      password: 'Password123!',
      role: 'student',
      department: 'Computer Science',
    });
    const admin = await User.create({
      name: 'Portal Admin',
      email: 'portal.admin@campusiq.edu',
      password: 'Password123!',
      role: 'admin',
      department: 'Administration',
    });

    studentToken = jwt.sign({ id: student._id.toString(), role: 'student' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    adminToken = jwt.sign({ id: admin._id.toString(), role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '1h' });

    const kbHostel = await KnowledgeBase.create({
      name: 'Hostel & Campus Life',
      slug: 'hostel-portal-test',
      department: 'Hostel',
      allowedRoles: ['student', 'faculty', 'admin'],
      status: 'active',
      documentCount: 1,
    });
    const kbAdmin = await KnowledgeBase.create({
      name: 'Internal Admin Policies',
      slug: 'admin-portal-test',
      department: 'Administration',
      allowedRoles: ['admin'],
      status: 'active',
      documentCount: 1,
    });

    const readyDoc = await Document.create({
      title: 'Hostel Gate Curfew Circular',
      originalFilename: path.basename(testFile),
      storageLocation: testFile,
      mimeType: 'text/plain',
      knowledgeBase: kbHostel._id,
      department: 'Hostel',
      status: 'PUBLISHED',
      summary: 'Official curfew timings for campus hostels.',
    });
    const archivedDoc = await Document.create({
      title: 'Archived Old Hostel Notice',
      originalFilename: path.basename(testFile),
      storageLocation: testFile,
      mimeType: 'text/plain',
      knowledgeBase: kbHostel._id,
      department: 'Hostel',
      status: 'ARCHIVED',
    });
    const restrictedDoc = await Document.create({
      title: 'Confidential Admin Memo',
      originalFilename: path.basename(testFile),
      storageLocation: testFile,
      mimeType: 'text/plain',
      knowledgeBase: kbAdmin._id,
      department: 'Administration',
      status: 'READY',
    });

    readyDocId = readyDoc._id.toString();
    archivedDocId = archivedDoc._id.toString();
    restrictedDocId = restrictedDoc._id.toString();

    await PortalEntry.create([
      {
        section: 'circulars',
        category: 'Academic',
        title: 'Published Semester Academic Calendar',
        summary: 'Verified semester schedule for 2026.',
        content: 'Classes begin August 10, 2026.',
        department: 'Academics',
        status: 'PUBLISHED',
        allowedRoles: ['student', 'faculty', 'admin'],
        publishedAt: new Date(),
        document: readyDoc._id,
        knowledgeBase: kbHostel._id,
      },
      {
        section: 'circulars',
        category: 'Academic',
        title: 'Unpublished Draft Circular',
        summary: 'Should never be visible to students.',
        status: 'DRAFT',
        allowedRoles: ['student', 'admin'],
      },
      {
        section: 'circulars',
        category: 'Administrative',
        title: 'Admin Only Circular',
        summary: 'Restricted circular.',
        status: 'PUBLISHED',
        allowedRoles: ['admin'],
      },
      {
        section: 'hostel',
        category: 'Rules & Guidelines',
        title: 'Hostel Gate Curfew Policy',
        summary: 'Weekday and weekend gate rules.',
        content: '10:00 PM weekdays.',
        department: 'Hostel',
        status: 'PUBLISHED',
        allowedRoles: ['student', 'admin'],
        metadata: { block: 'Block A', wardenContact: 'warden@campusiq.edu' },
        document: archivedDoc._id, // linked archived doc should be sanitized to null for students!
      },
    ]);
  });

  after(async () => {
    if (testFile && fs.existsSync(testFile)) {
      fs.unlinkSync(testFile);
    }
    if (mongoReady && mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  describe('1. Portal Input Validation & Authentication', () => {
    it('rejects unauthenticated requests to all student portal endpoints with 401', async () => {
      for (const route of ['/api/portal/dashboard', '/api/portal/sections/hostel', '/api/portal/documents']) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.equal(res.status, 401);
      }
    });

    it('validates section, pagination, and MongoId parameters with HTTP 400', async (t) => {
      if (!mongoReady) return t.skip('Local MongoDB not running');

      const badSection = await fetch(`${baseUrl}/api/portal/sections/unknown_section`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(badSection.status, 400);

      const badLimit = await fetch(`${baseUrl}/api/portal/documents?limit=500`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(badLimit.status, 400);

      const badId = await fetch(`${baseUrl}/api/portal/documents/not-a-valid-id`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(badId.status, 400);
    });
  });

  describe('2. Real Local MongoDB Portal Data & Authorization', () => {
    it('returns published student-authorized dashboard summary without drafts or restricted docs', async (t) => {
      if (!mongoReady) return t.skip('Local MongoDB not running');

      const res = await fetch(`${baseUrl}/api/portal/dashboard`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      const body = await res.json();
      assert.equal(res.status, 200);
      assert.equal(body.data.stats.publishedDocumentCount, undefined);
      assert.equal(body.data.stats.activeCircularCount, 1);
      assert.equal(body.data.recentCirculars.length, 1);
      assert.equal(body.data.recentCirculars[0].title, 'Published Semester Academic Calendar');
      assert.equal(body.data.recentDocuments.length, 0);
      assert.equal(body.data.knowledgeBases.length, 0);
    });

    it('filters out DRAFT, ARCHIVED, and role-restricted entries on /api/portal/sections/:section', async (t) => {
      if (!mongoReady) return t.skip('Local MongoDB not running');

      const circRes = await fetch(`${baseUrl}/api/portal/sections/circulars?search=Calendar&category=Academic`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      const circBody = await circRes.json();
      assert.equal(circRes.status, 200);
      assert.equal(circBody.data.entries.length, 1);
      assert.equal(circBody.data.entries[0].title, 'Published Semester Academic Calendar');
      assert.equal(circBody.data.entries[0].document, null);
      assert.equal(circBody.data.documents.length, 0);

      // Hostel entry linked to an ARCHIVED document must sanitize document link to null for student
      const hostelRes = await fetch(`${baseUrl}/api/portal/sections/hostel`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      const hostelBody = await hostelRes.json();
      assert.equal(hostelRes.status, 200);
      assert.equal(hostelBody.data.entries.length, 1);
      assert.equal(hostelBody.data.entries[0].document, null);
    });

    it('blocks student access to /api/portal/documents* and /api/documents/:id/file while preserving admin access', async (t) => {
      if (!mongoReady) return t.skip('Local MongoDB not running');

      // Student cannot browse portal document metadata or download original files (even PUBLISHED ones)
      const studList = await fetch(`${baseUrl}/api/portal/documents`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(studList.status, 403);

      const studMeta = await fetch(`${baseUrl}/api/portal/documents/${readyDocId}`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(studMeta.status, 403);

      const studFile = await fetch(`${baseUrl}/api/documents/${readyDocId}/file`, {
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(studFile.status, 403);

      // Admin retains full metadata & file access
      const adminMeta = await fetch(`${baseUrl}/api/portal/documents/${restrictedDocId}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(adminMeta.status, 200);

      const adminFile = await fetch(`${baseUrl}/api/documents/${readyDocId}/file`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(adminFile.status, 200);
      assert.match(await adminFile.text(), /Gate closes at 10:00 PM/);
    });
  });
});
