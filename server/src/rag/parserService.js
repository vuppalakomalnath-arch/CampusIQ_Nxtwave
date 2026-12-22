const fs = require('fs');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const storageService = require('../services/storageService');

class ParserService {
  normalizeText(text = '') {
    return String(text)
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async parseFile(filePath, mimeType, originalFilename = '') {
    const ext = (originalFilename.split('.').pop() || '').toLowerCase();

    if (mimeType === 'application/pdf' || ext === 'pdf') {
      return await this.parsePDF(filePath);
    } else if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      ext === 'docx'
    ) {
      return await this.parseDOCX(filePath);
    } else if (
      mimeType === 'text/plain' ||
      mimeType === 'text/markdown' ||
      ext === 'txt' ||
      ext === 'md'
    ) {
      return await this.parseText(filePath);
    } else {
      try {
        return await this.parseText(filePath);
      } catch (err) {
        throw new Error(`Unsupported document format: ${mimeType || ext}`);
      }
    }
  }

  async readSourceBuffer(filePath) {
    if (storageService.isSupabaseLocation(filePath)) {
      return await storageService.getFileBuffer(filePath);
    }
    return fs.readFileSync(filePath);
  }

  async parsePDF(filePath) {
    const dataBuffer = await this.readSourceBuffer(filePath);
    return await this.parsePDFBuffer(dataBuffer);
  }

  async parsePDFBuffer(dataBuffer) {
    try {
      const pages = [];
      let sequentialPage = 0;

      const pagerender = async (pageData) => {
        sequentialPage += 1;
        const pageNumber =
          typeof pageData.pageIndex === 'number'
            ? pageData.pageIndex + 1
            : typeof pageData.pageNumber === 'number'
            ? pageData.pageNumber
            : sequentialPage;

        const textContent = await pageData.getTextContent({
          normalizeWhitespace: false,
          disableCombineTextItems: false,
        });

        let lastY = null;
        let pageText = '';
        for (const item of textContent.items) {
          const y = item.transform ? item.transform[5] : null;
          if (lastY === y || lastY === null) {
            pageText += item.str;
          } else {
            pageText += '\n' + item.str;
          }
          lastY = y;
        }

        const normalizedPageText = this.normalizeText(pageText);
        pages.push({
          pageNumber,
          text: normalizedPageText,
        });

        return normalizedPageText;
      };

      // Convert Node Buffer to a plain Uint8Array so pdf.js v1.10 is unaffected by Mongoose/BSON Buffer extensions
      const pdfBytes = new Uint8Array(dataBuffer);
      const data = await pdfParse(pdfBytes, { pagerender });
      const sortedPages = pages.sort((a, b) => a.pageNumber - b.pageNumber);
      const combinedText = sortedPages
        .map((p) => p.text)
        .filter(Boolean)
        .join('\n\n')
        .trim() || this.normalizeText(data.text || '');

      const pageCount = data.numpages || sortedPages.length || 1;
      const finalPages =
        sortedPages.length > 0
          ? sortedPages
          : combinedText
          ? [{ pageNumber: 1, text: combinedText }]
          : [];

      return {
        text: combinedText,
        pages: finalPages,
        pageCount,
        charCount: combinedText.length,
        wordCount: combinedText ? combinedText.split(/\s+/).length : 0,
        isSufficient: combinedText.length > 50,
      };
    } catch (err) {
      console.warn(`[Parser] PDF parse failed, may require OCR: ${err.message}`);
      return {
        text: '',
        pages: [],
        pageCount: 1,
        charCount: 0,
        wordCount: 0,
        isSufficient: false,
      };
    }
  }

  async parseDOCX(filePath) {
    const dataBuffer = await this.readSourceBuffer(filePath);
    const result = await mammoth.extractRawText({ buffer: dataBuffer });
    const text = this.normalizeText(result.value || '');
    return {
      text,
      pages: text ? [{ pageNumber: 1, text }] : [],
      pageCount: 1,
      charCount: text.length,
      wordCount: text ? text.split(/\s+/).length : 0,
      isSufficient: text.length > 20,
    };
  }

  async parseText(filePath) {
    const dataBuffer = await this.readSourceBuffer(filePath);
    const text = this.normalizeText(dataBuffer.toString('utf8'));
    return {
      text,
      pages: text ? [{ pageNumber: 1, text }] : [],
      pageCount: 1,
      charCount: text.length,
      wordCount: text ? text.split(/\s+/).length : 0,
      isSufficient: text.length > 5,
    };
  }
}

module.exports = new ParserService();
module.exports.ParserService = ParserService;
