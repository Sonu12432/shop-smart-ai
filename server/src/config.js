import 'dotenv/config';
import dns from 'node:dns';

// Some networks' DNS servers refuse lookups; public DNS avoids that (override with DNS_SERVERS).
dns.setServers((process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()));

const e = process.env;

if (!e.JWT_SECRET) {
  console.warn('⚠ JWT_SECRET is not set - using an insecure default. Set a long random value (always in production).');
}

export const config = {
  port: Number(e.PORT) || 5000,
  jwtSecret: e.JWT_SECRET || 'dev-secret',
  geminiKey: e.GEMINI_API_KEY || '',
  geminiModel: e.GEMINI_MODEL || 'gemini-3.8-flash',
  // Tried in order if the main model is overloaded (503) or unavailable (404).
  geminiFallbackModels: (e.GEMINI_FALLBACK_MODELS || 'gemini-3.6-flash,gemini-3.5-flash-lite')
    .split(',').map((m) => m.trim()).filter(Boolean),
  geminiRetryDelayMs: Number(e.GEMINI_RETRY_DELAY_MS) || 700,
  // Embeddings. The vector(768) column in db/schema.sql must match embeddingDims. Vectors made by
  // different models (or sizes) are NOT comparable, so there is deliberately no fallback model here.
  embeddingModel: e.EMBEDDING_MODEL || 'gemini-embedding-001',
  embeddingDims: Number(e.EMBEDDING_DIMS) || 768,
  // Hybrid search ignores a section whose embedding is farther than this (cosine distance 0 = same,
  // 1 = unrelated) unless the keywords also matched it. A starting value: calibrate it with the
  // evaluation (Task 12) once real embeddings exist.
  ragMaxDistance: Number(e.RAG_MAX_DISTANCE) || 0.7,
};

// Postgres (Supabase). Two ways to configure (DATABASE_URL wins if both are set):
//   1) DATABASE_URL=postgresql://user:password@host:5432/db   (password must be URL-encoded)
//   2) DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME      (no encoding needed)
const PLACEHOLDER = /YOUR-DATABASE-PASSWORD|YOUR_PASSWORD|REPLACE/i;

export const dbSettings = () =>
  e.DATABASE_URL
    ? { connectionString: e.DATABASE_URL }
    : { host: e.DB_HOST, port: Number(e.DB_PORT) || 5432, user: e.DB_USER, password: e.DB_PASSWORD, database: e.DB_NAME || 'postgres' };

export const dbConfigured = () =>
  e.DATABASE_URL
    ? !PLACEHOLDER.test(e.DATABASE_URL)
    : Boolean(e.DB_HOST && e.DB_USER && e.DB_PASSWORD) && !PLACEHOLDER.test(e.DB_PASSWORD);