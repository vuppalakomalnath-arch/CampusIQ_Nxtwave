const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { createClient } = require('@supabase/supabase-js');
const env = require('../config/env');

class StorageService {
  constructor(options = {}) {
    this.provider = options.provider || env.DOCUMENT_STORAGE_PROVIDER || 'local';
    this.uploadDir = options.uploadDir || env.STORAGE_LOCAL_PATH;
    this.supabaseUrl = options.supabaseUrl ?? env.SUPABASE_URL;
    this.supabaseServiceRoleKey = options.supabaseServiceRoleKey ?? env.SUPABASE_SERVICE_ROLE_KEY;
    this.bucket = options.bucket || env.SUPABASE_STORAGE_BUCKET || 'campusiq-documents';
    this._supabaseClient = options.supabaseClient || null;

    if (this.provider === 'local') {
      this.ensureUploadDir();
    }
  }

  ensureUploadDir() {
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  isSupabaseLocation(storageLocation) {
    return typeof storageLocation === 'string' && storageLocation.startsWith('supabase://');
  }

  getSupabaseClient() {
    if (this._supabaseClient) return this._supabaseClient;
    if (!this.supabaseUrl || !this.supabaseServiceRoleKey) {
      const err = new Error('Supabase Storage is not configured (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY)');
      err.statusCode = 500;
      throw err;
    }
    this._supabaseClient = createClient(this.supabaseUrl, this.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    return this._supabaseClient;
  }

  parseSupabaseKey(storageLocation) {
    if (!this.isSupabaseLocation(storageLocation)) {
      const err = new Error('Invalid Supabase storage location');
      err.statusCode = 400;
      throw err;
    }
    const rawKey = storageLocation.slice('supabase://'.length);
    if (
      !rawKey ||
      rawKey.startsWith('/') ||
      rawKey.includes('\\') ||
      rawKey.split('/').some((seg) => seg === '..' || seg === '.' || seg === '')
    ) {
      const err = new Error('Access denied: invalid file path');
      err.statusCode = 403;
      throw err;
    }
    return rawKey;
  }

  async saveFile(file) {
    if (!file) {
      const err = new Error('No file provided to storage service');
      err.statusCode = 400;
      throw err;
    }

    if (this.provider === 'supabase') {
      const client = this.getSupabaseClient();
      const rawExt = path.extname(file.originalname || file.filename || '').toLowerCase();
      const safeExt = /^\.[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : '';
      const objectKey = `documents/${Date.now()}-${crypto.randomUUID()}${safeExt}`;

      let buffer = file.buffer;
      if (!buffer && file.path) {
        buffer = fs.readFileSync(file.path);
      }
      if (!buffer) {
        const err = new Error('Uploaded file buffer is missing');
        err.statusCode = 400;
        throw err;
      }

      try {
        const { error } = await client.storage.from(this.bucket).upload(objectKey, buffer, {
          contentType: file.mimetype || 'application/octet-stream',
          upsert: false,
        });
        if (error) {
          const uploadErr = new Error(`Failed to store document in Supabase Storage: ${error.message}`);
          uploadErr.statusCode = 502;
          throw uploadErr;
        }
      } finally {
        if (file.path && fs.existsSync(file.path)) {
          try {
            fs.unlinkSync(file.path);
          } catch {
            // ignore temp cleanup warning
          }
        }
      }

      return {
        storageLocation: `supabase://${objectKey}`,
        filename: objectKey,
        size: file.size ?? buffer.length,
        mimeType: file.mimetype,
      };
    }

    this.ensureUploadDir();
    // File is already saved to dest by multer diskStorage
    return {
      storageLocation: file.path,
      filename: file.filename,
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  resolveSafePath(storageLocation) {
    if (!storageLocation || typeof storageLocation !== 'string') {
      const err = new Error('Invalid storage location');
      err.statusCode = 400;
      throw err;
    }

    const baseDir = path.resolve(this.uploadDir);
    const resolvedPath = path.resolve(baseDir, storageLocation);
    const relative = path.relative(baseDir, resolvedPath);

    if (!relative || relative === '.' || relative.startsWith('..') || path.isAbsolute(relative)) {
      const err = new Error('Access denied: invalid file path');
      err.statusCode = 403;
      throw err;
    }

    return resolvedPath;
  }

  async getFileBuffer(storageLocation) {
    if (this.isSupabaseLocation(storageLocation)) {
      const objectKey = this.parseSupabaseKey(storageLocation);
      const client = this.getSupabaseClient();
      const { data, error } = await client.storage.from(this.bucket).download(objectKey);
      if (error || !data) {
        const err = new Error('Requested file is not available');
        err.statusCode = 404;
        throw err;
      }
      const arrayBuf = await data.arrayBuffer();
      return Buffer.from(arrayBuf);
    }

    const resolvedPath = this.resolveSafePath(storageLocation);
    if (!fs.existsSync(resolvedPath)) {
      const err = new Error('Requested file is not available');
      err.statusCode = 404;
      throw err;
    }
    return fs.readFileSync(resolvedPath);
  }

  async getFileStream(storageLocation) {
    if (this.isSupabaseLocation(storageLocation)) {
      const objectKey = this.parseSupabaseKey(storageLocation);
      const client = this.getSupabaseClient();
      const { data, error } = await client.storage.from(this.bucket).download(objectKey);
      if (error || !data) {
        const err = new Error('Requested file is not available');
        err.statusCode = 404;
        throw err;
      }
      if (typeof data.stream === 'function' && typeof Readable.fromWeb === 'function') {
        return Readable.fromWeb(data.stream());
      }
      const buffer = Buffer.from(await data.arrayBuffer());
      return Readable.from(buffer);
    }

    const resolvedPath = this.resolveSafePath(storageLocation);
    if (!fs.existsSync(resolvedPath)) {
      const err = new Error('Requested file is not available');
      err.statusCode = 404;
      throw err;
    }
    return fs.createReadStream(resolvedPath);
  }

  async deleteFile(storageLocation) {
    try {
      if (this.isSupabaseLocation(storageLocation)) {
        const objectKey = this.parseSupabaseKey(storageLocation);
        const client = this.getSupabaseClient();
        const { error } = await client.storage.from(this.bucket).remove([objectKey]);
        return !error;
      }

      const resolvedPath = this.resolveSafePath(storageLocation);
      if (fs.existsSync(resolvedPath)) {
        fs.unlinkSync(resolvedPath);
        return true;
      }
    } catch (err) {
      console.warn(`[Storage] Warning: Failed to delete file:`, err.message);
    }
    return false;
  }
}

module.exports = new StorageService();
module.exports.StorageService = StorageService;
