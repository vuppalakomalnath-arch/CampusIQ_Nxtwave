const { GoogleGenerativeAI } = require('@google/generative-ai');
const axios = require('axios');
const aiConfig = require('../config/ai');

class EmbeddingService {
  constructor() {
    this.provider = aiConfig.embeddings.provider;
    this.model = aiConfig.embeddings.model || 'gemini-embedding-001';
    this.dimension = aiConfig.embeddings.dimension || 768;

    if (aiConfig.gemini.apiKey) {
      this.gemini = new GoogleGenerativeAI(aiConfig.gemini.apiKey);
    }
  }

  resolveGeminiEmbeddingModel(requestedModel) {
    if (!requestedModel || requestedModel === 'text-embedding-004' || requestedModel === 'embedding-001') {
      return 'gemini-embedding-001';
    }
    return requestedModel;
  }

  validateVector(vector, expectedDimension = this.dimension) {
    if (!Array.isArray(vector)) {
      return { valid: false, reason: 'Embedding must be an array' };
    }
    if (vector.length !== expectedDimension) {
      return {
        valid: false,
        reason: `Embedding dimension mismatch: expected ${expectedDimension}, received ${vector.length}`,
      };
    }
    for (let i = 0; i < vector.length; i++) {
      if (typeof vector[i] !== 'number' || !Number.isFinite(vector[i])) {
        return { valid: false, reason: `Embedding contains non-finite value at index ${i}` };
      }
    }
    return { valid: true };
  }

  async embedText(text, options = {}) {
    if (!text || typeof text !== 'string' || !text.trim()) {
      throw new Error('Valid non-empty text string is required for embedding generation');
    }

    const startTime = Date.now();
    const cleanedText = text.replace(/\s+/g, ' ').trim();
    const preferredProvider = options.provider || this.provider;

    // Explicit offline/mock mode (never disguised as real semantic embedding)
    if (preferredProvider === 'mock') {
      const vector = this.generateDeterministicVector(cleanedText, this.dimension);
      return {
        vector,
        dimension: this.dimension,
        provider: 'mock',
        model: 'deterministic-hash-768',
        isSemantic: false,
        fallbackReason: 'Explicit mock embedding provider configured',
        latencyMs: Date.now() - startTime,
      };
    }

    let lastError = null;

    // 1. Canonical provider: Google Gemini (768 dimensions via outputDimensionality)
    if (this.gemini && preferredProvider === 'gemini') {
      try {
        const modelName = this.resolveGeminiEmbeddingModel(options.model || this.model);
        const model = this.gemini.getGenerativeModel({ model: modelName });
        const result = await model.embedContent({
          content: { role: 'user', parts: [{ text: cleanedText }] },
          outputDimensionality: this.dimension,
        });
        const values = result?.embedding?.values;
        const check = this.validateVector(values, this.dimension);
        if (!check.valid) {
          throw new Error(check.reason);
        }
        return {
          vector: values,
          dimension: this.dimension,
          provider: 'gemini',
          model: modelName,
          isSemantic: true,
          fallbackReason: null,
          latencyMs: Date.now() - startTime,
        };
      } catch (err) {
        lastError = err.message;
        if (!this.warnedGemini) {
          console.warn(`[Embedding] Gemini embedding unavailable: ${err.message}`);
          this.warnedGemini = true;
        }
      }
    }

    // 2. Optional OpenRouter provider (strictly rejects incompatible dimensions; never truncates/pads)
    if (aiConfig.openRouter.apiKey && preferredProvider === 'openrouter') {
      try {
        const modelName = options.model || this.model;
        const response = await axios.post(
          `${aiConfig.openRouter.baseURL}/embeddings`,
          {
            model: modelName,
            input: cleanedText,
          },
          {
            headers: {
              Authorization: `Bearer ${aiConfig.openRouter.apiKey}`,
              'Content-Type': 'application/json',
            },
            timeout: 10000,
          }
        );
        const values = response.data?.data?.[0]?.embedding;
        const check = this.validateVector(values, this.dimension);
        if (!check.valid) {
          throw new Error(check.reason);
        }
        return {
          vector: values,
          dimension: this.dimension,
          provider: 'openrouter',
          model: modelName,
          isSemantic: true,
          fallbackReason: null,
          latencyMs: Date.now() - startTime,
        };
      } catch (err) {
        lastError = err.message;
        console.warn(`[Embedding] OpenRouter embedding rejected/failed: ${err.message}`);
      }
    }

    if (!lastError) {
      lastError = `Semantic embedding provider '${preferredProvider}' is not configured or has no API key`;
    }

    // Never silently return a pseudo-embedding when semantic embedding is required
    if (options.requireSemantic) {
      const error = new Error(`Semantic embedding unavailable: ${lastError}`);
      error.code = 'EMBEDDING_UNAVAILABLE';
      throw error;
    }

    return {
      vector: null,
      dimension: this.dimension,
      provider: preferredProvider,
      model: this.model,
      isSemantic: false,
      fallbackReason: lastError,
      latencyMs: Date.now() - startTime,
    };
  }

  async generateEmbedding(text, options = {}) {
    const result = await this.embedText(text, options);
    return result.vector;
  }

  async generateBatchEmbeddings(texts, options = {}) {
    const results = [];
    for (const text of texts) {
      results.push(await this.embedText(text, options));
    }
    return results;
  }

  generateDeterministicVector(text, dimension = 768) {
    const vector = new Array(dimension).fill(0);
    const words = text.toLowerCase().split(/\W+/).filter(Boolean);

    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      let hash = 0;
      for (let j = 0; j < word.length; j++) {
        hash = (hash << 5) - hash + word.charCodeAt(j);
        hash |= 0;
      }
      const index = Math.abs(hash) % dimension;
      vector[index] += 1 / (i + 1);
    }

    let norm = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
    if (norm === 0) norm = 1;
    return vector.map((val) => val / norm);
  }
}

module.exports = new EmbeddingService();
module.exports.EmbeddingService = EmbeddingService;
