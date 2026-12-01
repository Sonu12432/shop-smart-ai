import { config } from '../config.js';
import { geminiEnabled } from './gemini.js';

// Gemini embeddings client. Turns text into a vector so that texts with similar MEANING end up
// close together (e.g. "money back" lands near "refund") even when they share no words.

const API = 'https://generativelanguage.googleapis.com/v1beta';
const BATCH = 50; // the API accepts up to 250 texts per call; small batches keep a failed call cheap to retry
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Stored next to every vector so we know what produced it (and re-embed if the model or size changes). */
export const embeddingTag = () => `${config.embeddingModel}:${config.embeddingDims}`;

/** pgvector accepts a vector as the text '[0.1,0.2,...]' */
export const toVectorLiteral = (v) => `[${v.join(',')}]`;

async function post(url, body) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return await res.json();
      const err = new Error(`Embeddings API ${res.status}: ${(await res.text()).slice(0, 300)}`);
      err.status = res.status;
      throw err;
    } catch (err) {
      lastErr = err;
      const retryable = err.name === 'TimeoutError' || RETRYABLE.has(err.status);
      if (!retryable || attempt === 1) throw err; // 400/401/403/404: retrying cannot help
      await sleep(config.geminiRetryDelayMs * (1 + Math.random()));
    }
  }
  throw lastErr;
}

function checkVector(v, i) {
  if (!Array.isArray(v)) throw new Error(`Embedding #${i} is missing from the API response`);
  if (v.length !== config.embeddingDims) {
    throw new Error(
      `Embedding #${i} has ${v.length} dimensions but the database column expects ${config.embeddingDims}. ` +
        'The API probably ignored the requested size; do NOT store it. (Check EMBEDDING_DIMS / the vector(768) column.)'
    );
  }
  if (!v.every(Number.isFinite)) throw new Error(`Embedding #${i} contains non-numeric values`);
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  if (norm === 0) throw new Error(`Embedding #${i} is all zeros`);
  // Scale to length 1. Cosine distance ignores length, but reduced-size vectors come back un-normalised
  // and unit length keeps dot-product and cosine interchangeable.
  return v.map((x) => x / norm);
}

/**
 * @param {string[]} texts
 * @param {{ taskType?: 'RETRIEVAL_DOCUMENT'|'RETRIEVAL_QUERY', titles?: string[] }} opts
 *   RETRIEVAL_DOCUMENT for the passages being stored, RETRIEVAL_QUERY for the user's question:
 *   the model embeds the two differently so that a question lands near its answer.
 * @returns {Promise<number[][]>} one unit-length vector per text, same order
 */
export async function embedTexts(texts, { taskType = 'RETRIEVAL_DOCUMENT', titles = [] } = {}) {
  if (!geminiEnabled()) throw new Error('GEMINI_API_KEY is not set');
  const out = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const slice = texts.slice(i, i + BATCH);
    const requests = slice.map((text, j) => ({
      model: `models/${config.embeddingModel}`,
      content: { parts: [{ text }] },
      taskType,
      outputDimensionality: config.embeddingDims,
      ...(taskType === 'RETRIEVAL_DOCUMENT' && titles[i + j] ? { title: titles[i + j] } : {}), // title improves document quality
    }));
    const data = await post(`${API}/models/${config.embeddingModel}:batchEmbedContents`, { requests });
    // Accept both response shapes: { embeddings: [{values}] } and a single { embedding: {values} }
    const vectors = (data.embeddings ?? (data.embedding ? [data.embedding] : [])).map((e) => e?.values);
    if (vectors.length !== slice.length) throw new Error(`Asked for ${slice.length} embeddings, received ${vectors.length}`);
    vectors.forEach((v, j) => out.push(checkVector(v, i + j)));
  }
  return out;
}

export const embedQuery = async (text) => (await embedTexts([text], { taskType: 'RETRIEVAL_QUERY' }))[0];