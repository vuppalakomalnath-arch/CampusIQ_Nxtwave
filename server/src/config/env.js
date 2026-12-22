const path = require('path');
const dotenv = require('dotenv');

// Load environment variables from .env file without overriding already-set env vars
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const INSECURE_JWT_PLACEHOLDERS = new Set([
  'your_jwt_secret_key_here',
  'your_secure_jwt_secret_key_here',
  'campusiq_jwt_secret_dev_key_2026',
  'changeme',
  'secret',
  'jwt_secret',
]);

function validateEnv(source = process.env) {
  const errors = [];
  const nodeEnv = (source.NODE_ENV || 'development').trim();

  const mongoUri = typeof source.MONGODB_URI === 'string' ? source.MONGODB_URI.trim() : '';
  if (!mongoUri || (!mongoUri.startsWith('mongodb://') && !mongoUri.startsWith('mongodb+srv://'))) {
    errors.push('MONGODB_URI must be set to a valid mongodb:// or mongodb+srv:// connection string');
  }

  const jwtSecret = typeof source.JWT_SECRET === 'string' ? source.JWT_SECRET.trim() : '';
  if (!jwtSecret) {
    errors.push('JWT_SECRET is required and cannot be empty');
  } else if (INSECURE_JWT_PLACEHOLDERS.has(jwtSecret.toLowerCase())) {
    errors.push('JWT_SECRET uses an insecure placeholder value');
  } else if (nodeEnv === 'production' && jwtSecret.length < 32) {
    errors.push('JWT_SECRET must be at least 32 characters in production');
  }

  if (source.PORT !== undefined && source.PORT !== '') {
    const parsedPort = Number(source.PORT);
    if (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535) {
      errors.push('PORT must be a valid TCP port number (1-65535)');
    }
  }

  const storageProvider = (source.DOCUMENT_STORAGE_PROVIDER || 'local').trim().toLowerCase();
  if (!['local', 'supabase'].includes(storageProvider)) {
    errors.push('DOCUMENT_STORAGE_PROVIDER must be either "local" or "supabase"');
  }

  const supabaseUrl = typeof source.SUPABASE_URL === 'string' ? source.SUPABASE_URL.trim() : '';
  const supabaseServiceRoleKey =
    typeof source.SUPABASE_SERVICE_ROLE_KEY === 'string' ? source.SUPABASE_SERVICE_ROLE_KEY.trim() : '';
  const supabaseStorageBucket =
    (typeof source.SUPABASE_STORAGE_BUCKET === 'string' && source.SUPABASE_STORAGE_BUCKET.trim()) ||
    'campusiq-documents';

  if (storageProvider === 'supabase') {
    if (!supabaseUrl || !supabaseUrl.startsWith('https://')) {
      errors.push('SUPABASE_URL must be set to a valid https:// URL when DOCUMENT_STORAGE_PROVIDER=supabase');
    }
    if (!supabaseServiceRoleKey) {
      errors.push('SUPABASE_SERVICE_ROLE_KEY is required when DOCUMENT_STORAGE_PROVIDER=supabase');
    }
  }

  if (errors.length > 0) {
    throw new Error(`[Config Error] Invalid environment configuration:\n - ${errors.join('\n - ')}`);
  }

  return {
    NODE_ENV: nodeEnv,
    PORT: parseInt(source.PORT || '5000', 10),
    CLIENT_URL: source.CLIENT_URL || 'http://localhost:3000',

    // Database
    MONGODB_URI: mongoUri,
    JWT_SECRET: jwtSecret,
    JWT_EXPIRES_IN: source.JWT_EXPIRES_IN || '7d',

    // AI Keys & Providers
    OPENROUTER_API_KEY: source.OPENROUTER_API_KEY || '',
    OPENROUTER_MODEL: source.OPENROUTER_MODEL || 'anthropic/claude-3.5-haiku',

    GEMINI_API_KEY: source.GEMINI_API_KEY || '',
    GEMINI_MODEL: source.GEMINI_MODEL || 'gemini-2.5-flash',

    // Embeddings
    EMBEDDING_PROVIDER: source.EMBEDDING_PROVIDER || 'gemini',
    EMBEDDING_MODEL: source.EMBEDDING_MODEL || 'gemini-embedding-001',

    // Vector Search Index
    VECTOR_INDEX_NAME: source.VECTOR_INDEX_NAME || 'college_documents_vector_index',

    // Redis / Queue
    REDIS_URL: source.REDIS_URL || 'redis://127.0.0.1:6379',

    // Storage
    DOCUMENT_STORAGE_PROVIDER: storageProvider,
    STORAGE_LOCAL_PATH: path.resolve(__dirname, '../../uploads'),
    MAX_UPLOAD_SIZE_MB: parseInt(source.MAX_UPLOAD_SIZE_MB || '20', 10),
    SUPABASE_URL: supabaseUrl,
    SUPABASE_SERVICE_ROLE_KEY: supabaseServiceRoleKey,
    SUPABASE_STORAGE_BUCKET: supabaseStorageBucket,

    // RAG Thresholds
    SIMILARITY_THRESHOLD_HIGH: parseFloat(source.SIMILARITY_THRESHOLD_HIGH || '0.75'),
    SIMILARITY_THRESHOLD_MED: parseFloat(source.SIMILARITY_THRESHOLD_MED || '0.50'),
    SIMILARITY_THRESHOLD_LOW: parseFloat(source.SIMILARITY_THRESHOLD_LOW || '0.30'),
    MAX_RETRIEVED_CHUNKS: parseInt(source.MAX_RETRIEVED_CHUNKS || '6', 10),
  };
}

const env = validateEnv(process.env);

module.exports = env;
module.exports.validateEnv = validateEnv;
