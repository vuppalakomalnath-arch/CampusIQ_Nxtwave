const fs = require('fs');
const path = require('path');
const env = require('../config/env');

class StorageService {
  constructor() {
    this.uploadDir = env.STORAGE_LOCAL_PATH;
    this.ensureUploadDir();
  }

  ensureUploadDir() {
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  async saveFile(file) {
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

    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      const err = new Error('Access denied: invalid file path');
      err.statusCode = 403;
      throw err;
    }

    return resolvedPath;
  }

  async getFileBuffer(storageLocation) {
    const resolvedPath = this.resolveSafePath(storageLocation);
    if (!fs.existsSync(resolvedPath)) {
      const err = new Error('Requested file is not available');
      err.statusCode = 404;
      throw err;
    }
    return fs.readFileSync(resolvedPath);
  }

  getFileStream(storageLocation) {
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
