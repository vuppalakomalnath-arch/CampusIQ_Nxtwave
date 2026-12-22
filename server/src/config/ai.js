const env = require('./env');

const CANONICAL_EMBEDDING_DIMENSION = 768;

const aiConfig = {
  openRouter: {
    apiKey: env.OPENROUTER_API_KEY,
    baseURL: 'https://openrouter.ai/api/v1',
    defaultModel: env.OPENROUTER_MODEL || 'anthropic/claude-3.5-haiku',
  },
  gemini: {
    apiKey: env.GEMINI_API_KEY,
    defaultModel: env.GEMINI_MODEL || 'gemini-2.5-flash',
  },
  embeddings: {
    provider: env.EMBEDDING_PROVIDER || 'gemini',
    model: env.EMBEDDING_MODEL || 'gemini-embedding-001',
    dimension: CANONICAL_EMBEDDING_DIMENSION,
  },
  vectorIndexName: env.VECTOR_INDEX_NAME || 'college_documents_vector_index',
};

module.exports = aiConfig;
module.exports.CANONICAL_EMBEDDING_DIMENSION = CANONICAL_EMBEDDING_DIMENSION;
