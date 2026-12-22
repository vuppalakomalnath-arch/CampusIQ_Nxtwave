const { RecursiveCharacterTextSplitter } = require('@langchain/textsplitters');

class ChunkingService {
  constructor() {
    this.defaultChunkSize = 800;
    this.defaultChunkOverlap = 150;
  }

  extractHeading(chunkText, fallbackTitle = '') {
    const firstLine = (chunkText.split('\n')[0] || '').trim();
    const isHeading =
      firstLine.startsWith('#') ||
      (firstLine.length > 2 && firstLine.length < 80 && /^[A-Z0-9\s:.,&/-]+$/.test(firstLine));
    const heading = isHeading ? firstLine.replace(/^[#\s]+/, '') : fallbackTitle;
    return (heading || '').slice(0, 120);
  }

  buildChunkRecord(text, { chunkIndex, pageNumber, pageRange, metadata }) {
    const cleaned = text.trim();
    return {
      text: cleaned,
      chunkIndex,
      pageNumber,
      pageRange: pageRange || String(pageNumber),
      heading: this.extractHeading(cleaned, metadata.title || ''),
      metadata: {
        documentTitle: metadata.title || '',
        originalFilename: metadata.originalFilename || '',
        mimeType: metadata.mimeType || '',
        collectionSlug: metadata.collectionSlug || '',
        sourceUrl: metadata.sourceUrl || '',
      },
    };
  }

  async splitPages(pages = [], metadata = {}, options = {}) {
    const chunkSize = options.chunkSize || this.defaultChunkSize;
    const chunkOverlap = options.chunkOverlap || this.defaultChunkOverlap;

    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize,
      chunkOverlap,
      separators: ['\n\n\n', '\n\n', '\n', '. ', '? ', '! ', '; ', ', ', ' '],
    });

    const chunks = [];
    let chunkIndex = 0;

    for (const page of pages) {
      const pageText = (page?.text || '').trim();
      if (!pageText) continue;

      const pageNumber = Number.isInteger(page.pageNumber) && page.pageNumber > 0 ? page.pageNumber : 1;
      const docs = await splitter.createDocuments([pageText]);

      for (const doc of docs) {
        const text = (doc.pageContent || '').trim();
        if (!text) continue;
        chunks.push(
          this.buildChunkRecord(text, {
            chunkIndex,
            pageNumber,
            pageRange: String(pageNumber),
            metadata,
          })
        );
        chunkIndex += 1;
      }
    }

    return chunks;
  }

  async splitDocument(text, metadata = {}, options = {}) {
    if (Array.isArray(metadata.pages) && metadata.pages.length > 0) {
      return await this.splitPages(metadata.pages, metadata, options);
    }

    const cleaned = (text || '').trim();
    if (!cleaned) return [];

    return await this.splitPages([{ pageNumber: 1, text: cleaned }], metadata, options);
  }
}

module.exports = new ChunkingService();
module.exports.ChunkingService = ChunkingService;
