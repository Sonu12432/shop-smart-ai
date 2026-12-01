// Unit tests with a fake fetch (no network, no database):  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { embedTexts, embedQuery, embeddingTag, toVectorLiteral } from '../src/lib/embeddings.js';

config.geminiKey = 'test-key';
config.geminiRetryDelayMs = 1;
const DIMS = config.embeddingDims;
const vec = (seed = 1, n = DIMS) => Array.from({ length: n }, (_, i) => Math.sin(seed + i) + 0.1);
const okBody = (vectors, key = 'embeddings') => ({ ok: true, status: 200, json: async () => (key === 'embeddings' ? { embeddings: vectors.map((values) => ({ values })) } : { embedding: { values: vectors[0] } }) });
const fail = (status) => ({ ok: false, status, text: async () => `{"error":"${status}"}` });
const stub = (fn) => { const calls = []; globalThis.fetch = async (url, opts) => { calls.push({ url, headers: opts.headers, body: JSON.parse(opts.body) }); return fn(calls.length, calls.at(-1)); }; return calls; };
const norm = (v) => Math.sqrt(v.reduce((s, x) => s + x * x, 0));

test('request shape: batchEmbedContents, key header, model path, task type, size, title', async () => {
  const calls = stub((_, c) => okBody(c.body.requests.map((_, i) => vec(i))));
  await embedTexts(['alpha', 'beta'], { taskType: 'RETRIEVAL_DOCUMENT', titles: ['A title', 'B title'] });
  const c = calls[0];
  assert.match(c.url, /models\/gemini-embedding-001:batchEmbedContents$/);
  assert.equal(c.headers['x-goog-api-key'], 'test-key');
  assert.deepEqual(c.body.requests[0], { model: 'models/gemini-embedding-001', content: { parts: [{ text: 'alpha' }] }, taskType: 'RETRIEVAL_DOCUMENT', outputDimensionality: DIMS, title: 'A title' });
  assert.equal(c.body.requests[1].title, 'B title');
});

test('queries use RETRIEVAL_QUERY and never send a title', async () => {
  const calls = stub(() => okBody([vec()]));
  await embedQuery('money back');
  assert.equal(calls[0].body.requests[0].taskType, 'RETRIEVAL_QUERY');
  assert.equal('title' in calls[0].body.requests[0], false);
});

test('more than 50 texts are split into several calls, order preserved', async () => {
  const calls = stub((_, c) => okBody(c.body.requests.map((r) => vec(r.content.parts[0].text.length))));
  const texts = Array.from({ length: 120 }, (_, i) => 'x'.repeat(i + 1));
  const out = await embedTexts(texts);
  assert.deepEqual(calls.map((c) => c.body.requests.length), [50, 50, 20]);
  assert.equal(out.length, 120);
  // vector i was built from text length i+1, so order is preserved if normalised(vec(i+1)) matches
  const expected = vec(120); const n = norm(expected);
  assert.ok(Math.abs(out[119][0] - expected[0] / n) < 1e-12);
});

test('vectors come back unit length', async () => {
  stub(() => okBody([vec(3), vec(4)]));
  for (const v of await embedTexts(['a', 'b'])) assert.ok(Math.abs(norm(v) - 1) < 1e-9);
});

test('accepts the single-embedding response shape too', async () => {
  stub(() => okBody([vec()], 'embedding'));
  assert.equal((await embedTexts(['a'])).length, 1);
});

test('wrong dimension (API ignored the requested size) is rejected with an explanation', async () => {
  stub(() => okBody([vec(1, 3072)]));
  await assert.rejects(embedTexts(['a']), /3072 dimensions but the database column expects 768/);
});

test('NaN, all-zero, missing and miscounted vectors are rejected', async () => {
  stub(() => okBody([[...vec().slice(1), NaN]])); await assert.rejects(embedTexts(['a']), /non-numeric/);
  stub(() => okBody([new Array(DIMS).fill(0)])); await assert.rejects(embedTexts(['a']), /all zeros/);
  stub(() => ({ ok: true, status: 200, json: async () => ({ embeddings: [{}] }) })); await assert.rejects(embedTexts(['a']), /missing/);
  stub(() => okBody([vec()])); await assert.rejects(embedTexts(['a', 'b']), /Asked for 2 embeddings, received 1/);
});

test('retries once on 503, then succeeds', async () => {
  const calls = stub((n) => (n === 1 ? fail(503) : okBody([vec()])));
  assert.equal((await embedTexts(['a'])).length, 1);
  assert.equal(calls.length, 2);
});

test('gives up after one retry', async () => {
  const calls = stub(() => fail(503));
  await assert.rejects(embedTexts(['a']), /503/);
  assert.equal(calls.length, 2);
});

test('400/401/404 are not retried and the API message is surfaced', async () => {
  for (const status of [400, 401, 404]) {
    const calls = stub(() => fail(status));
    await assert.rejects(embedTexts(['a']), new RegExp(`Embeddings API ${status}`));
    assert.equal(calls.length, 1);
  }
});

test('no API key -> clear error, no network call', async () => {
  const calls = stub(() => okBody([vec()]));
  config.geminiKey = '';
  await assert.rejects(embedTexts(['a']), /GEMINI_API_KEY is not set/);
  assert.equal(calls.length, 0);
  config.geminiKey = 'test-key';
});

test('helpers', () => {
  assert.equal(embeddingTag(), 'gemini-embedding-001:768');
  assert.equal(toVectorLiteral([0.5, -1, 2e-7]), '[0.5,-1,2e-7]');
});