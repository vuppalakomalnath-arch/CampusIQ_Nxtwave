const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('jsonwebtoken');

// Configure isolated test environment before loading app/env
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/campusiq_test';
process.env.JWT_SECRET = 'test_only_strong_jwt_secret_key_1234567890';
process.env.REDIS_URL = 'redis://127.0.0.1:6379';

const app = require('../src/app');
const { validateEnv } = require('../src/config/env');
const User = require('../src/models/User');
const Document = require('../src/models/Document');
const storageService = require('../src/services/storageService');
const chatService = require('../src/services/chatService');

function startTestServer() {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function makeToken(id, role) {
  return jwt.sign({ id, role }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

describe('Phase 1 Security Hardening Regression Suite', () => {
  let server;
  let baseUrl;
  let testUploadFile;
  const originals = {};

  before(async () => {
    const started = await startTestServer();
    server = started.server;
    baseUrl = started.baseUrl;

    storageService.ensureUploadDir();
    testUploadFile = path.join(storageService.uploadDir, `test-doc-${Date.now()}.txt`);
    fs.writeFileSync(testUploadFile, 'Official college circular test content.', 'utf8');
  });

  after(async () => {
    if (testUploadFile && fs.existsSync(testUploadFile)) {
      fs.unlinkSync(testUploadFile);
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  beforeEach(() => {
    originals.userFindOne = User.findOne;
    originals.userCreate = User.create;
    originals.userFindById = User.findById;
    originals.docFindById = Document.findById;
    originals.processChatMessage = chatService.processChatMessage;
  });

  afterEach(() => {
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    User.findById = originals.userFindById;
    Document.findById = originals.docFindById;
    chatService.processChatMessage = originals.processChatMessage;
  });

  describe('1. Environment & JWT Configuration Validation', () => {
    it('fails when MONGODB_URI or JWT_SECRET is missing', () => {
      assert.throws(() => validateEnv({}), /MONGODB_URI/);
      assert.throws(
        () => validateEnv({ MONGODB_URI: 'mongodb://127.0.0.1:27017/db' }),
        /JWT_SECRET/
      );
    });

    it('rejects insecure placeholder JWT_SECRET values', () => {
      assert.throws(
        () =>
          validateEnv({
            MONGODB_URI: 'mongodb://127.0.0.1:27017/db',
            JWT_SECRET: 'campusiq_jwt_secret_dev_key_2026',
          }),
        /insecure placeholder/
      );
    });

    it('enforces minimum 32-char JWT_SECRET in production', () => {
      assert.throws(
        () =>
          validateEnv({
            NODE_ENV: 'production',
            MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
            JWT_SECRET: 'too_short_secret',
          }),
        /at least 32 characters/
      );

      const valid = validateEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/db',
        JWT_SECRET: 'a_very_strong_random_secret_key_with_32_plus_chars',
      });
      assert.equal(valid.NODE_ENV, 'production');
    });
  });

  describe('2. Public Registration Role Escalation & Validation', () => {
    it('forces role="student" even when payload requests role="admin"', async () => {
      let createdPayload = null;
      User.findOne = async () => null;
      User.create = async (data) => {
        createdPayload = data;
        return { _id: '507f1f77bcf86cd799439011', ...data, voicePreferences: {} };
      };

      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Attacker',
          email: 'attacker@campusiq.edu',
          password: 'Password123!',
          role: 'admin',
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 201);
      assert.equal(createdPayload.role, 'student');
      assert.equal(body.data.user.role, 'student');
    });

    it('forces role="student" even when payload requests role="faculty"', async () => {
      let createdPayload = null;
      User.findOne = async () => null;
      User.create = async (data) => {
        createdPayload = data;
        return { _id: '507f1f77bcf86cd799439012', ...data, voicePreferences: {} };
      };

      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'User Two',
          email: 'user2@campusiq.edu',
          password: 'Password123!',
          role: 'faculty',
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 201);
      assert.equal(createdPayload.role, 'student');
      assert.equal(body.data.user.role, 'student');
    });

    it('rejects invalid registration data with HTTP 400', async () => {
      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '',
          email: 'not-an-email',
          password: '123',
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 400);
      assert.equal(body.success, false);
      assert.ok(Array.isArray(body.errors) && body.errors.length > 0);
    });

    it('allows normal student registration', async () => {
      User.findOne = async () => null;
      User.create = async (data) => ({
        _id: '507f1f77bcf86cd799439013',
        ...data,
        voicePreferences: {},
      });

      const res = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Normal Student',
          email: 'student.new@campusiq.edu',
          password: 'Password123!',
          department: 'Computer Science',
        }),
      });

      const body = await res.json();
      assert.equal(res.status, 201);
      assert.equal(body.success, true);
      assert.equal(body.data.user.role, 'student');
      assert.ok(body.data.token);
    });
  });

  describe('3. Secure Document Storage & Access Control', () => {
    const mockUsers = {
      student: { _id: '507f1f77bcf86cd799439021', role: 'student', name: 'Student' },
      faculty: { _id: '507f1f77bcf86cd799439022', role: 'faculty', name: 'Faculty' },
      admin: { _id: '507f1f77bcf86cd799439023', role: 'admin', name: 'Admin' },
    };

    function stubAuthUser(user) {
      User.findById = () => ({
        select: async () => user,
      });
    }

    function stubDocument(doc) {
      Document.findById = () => ({
        populate: async () => doc,
      });
    }

    it('does not expose /uploads statically', async () => {
      const filename = path.basename(testUploadFile);
      const res = await fetch(`${baseUrl}/uploads/${filename}`);
      assert.equal(res.status, 404);
    });

    it('rejects unauthenticated document file access with 401', async () => {
      const res = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439099/file`);
      assert.equal(res.status, 401);
    });

    it('denies student access to original document files while allowing authorized faculty in active KB', async () => {
      stubAuthUser(mockUsers.student);
      stubDocument({
        _id: '507f1f77bcf86cd799439099',
        originalFilename: 'circular.txt',
        mimeType: 'text/plain',
        status: 'PUBLISHED',
        storageLocation: testUploadFile,
        knowledgeBase: { status: 'active', allowedRoles: ['student', 'faculty', 'admin'] },
      });

      const studentTok = makeToken(mockUsers.student._id, 'student');
      const studentRes = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439099/file`, {
        headers: { Authorization: `Bearer ${studentTok}` },
      });
      assert.equal(studentRes.status, 403);

      stubAuthUser(mockUsers.faculty);
      const facultyTok = makeToken(mockUsers.faculty._id, 'faculty');
      const res = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439099/file`, {
        headers: { Authorization: `Bearer ${facultyTok}` },
      });
      const text = await res.text();
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.match(text, /Official college circular test content/);
    });

    it('denies student access to unpublished (UPLOADED/ARCHIVED) documents', async () => {
      stubAuthUser(mockUsers.student);
      stubDocument({
        _id: '507f1f77bcf86cd799439098',
        originalFilename: 'draft.txt',
        mimeType: 'text/plain',
        status: 'UPLOADED',
        storageLocation: testUploadFile,
        knowledgeBase: { status: 'active', allowedRoles: ['student', 'faculty', 'admin'] },
      });

      const token = makeToken(mockUsers.student._id, 'student');
      const res = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439098/file`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 403);
    });

    it('denies student access to restricted KB documents', async () => {
      stubAuthUser(mockUsers.student);
      stubDocument({
        _id: '507f1f77bcf86cd799439097',
        originalFilename: 'faculty-only.txt',
        mimeType: 'text/plain',
        status: 'READY',
        storageLocation: testUploadFile,
        knowledgeBase: { status: 'active', allowedRoles: ['admin', 'faculty'] },
      });

      const token = makeToken(mockUsers.student._id, 'student');
      const res = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439097/file`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 403);
    });

    it('allows authorized management access to restricted documents', async () => {
      stubAuthUser(mockUsers.admin);
      stubDocument({
        _id: '507f1f77bcf86cd799439097',
        originalFilename: 'faculty-only.txt',
        mimeType: 'text/plain',
        status: 'UPLOADED',
        storageLocation: testUploadFile,
        knowledgeBase: { status: 'active', allowedRoles: ['admin'] },
      });

      const token = makeToken(mockUsers.admin._id, 'admin');
      const res = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439097/file`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 200);
    });

    it('denies student from administrative document endpoints', async () => {
      stubAuthUser(mockUsers.student);
      const token = makeToken(mockUsers.student._id, 'student');

      const listRes = await fetch(`${baseUrl}/api/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(listRes.status, 403);

      const delRes = await fetch(`${baseUrl}/api/documents/507f1f77bcf86cd799439097`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(delRes.status, 403);
    });

    it('blocks path traversal in storageService', () => {
      assert.throws(() => storageService.resolveSafePath('../../etc/passwd'), /Access denied/);
      assert.throws(() => storageService.resolveSafePath('../../../.env'), /Access denied/);
    });
  });

  describe('4. Chat Rate Limiting (Standard & Streaming)', () => {
    it('enforces chatLimiter on both POST /api/chat and GET /api/chat/stream', async () => {
      const student = { _id: '507f1f77bcf86cd799439031', role: 'student', name: 'Rate Test' };
      User.findById = () => ({
        select: async () => student,
      });

      chatService.processChatMessage = async ({ onChunk }) => {
        if (onChunk) onChunk('ok');
        return {
          conversationId: '507f1f77bcf86cd799439040',
          userMessage: { _id: 'u1', role: 'user', content: 'hi' },
          assistantMessage: { _id: 'a1', role: 'assistant', content: 'ok' },
        };
      };

      const token = makeToken(student._id, 'student');

      // Exhaust the shared 20 req/min IP limit across both endpoints
      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${baseUrl}/api/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ message: 'hello' }),
        });
        assert.equal(res.status, 200);
      }

      for (let i = 0; i < 10; i++) {
        const res = await fetch(`${baseUrl}/api/chat/stream?message=hello`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(res.status, 200);
        await res.text();
      }

      // 21st request on /api/chat/stream must be rate-limited before SSE starts
      const streamLimited = await fetch(`${baseUrl}/api/chat/stream?message=hello`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(streamLimited.status, 429);
      const streamErr = await streamLimited.json();
      assert.equal(streamErr.success, false);

      // And /api/chat must also be rate-limited
      const postLimited = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: 'hello' }),
      });
      assert.equal(postLimited.status, 429);
    });
  });
});
