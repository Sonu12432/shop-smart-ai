import { query } from '../db.js';
import { config } from '../config.js';
import { gemini, geminiEnabled } from './gemini.js';
import { embedQuery, embeddingTag, toVectorLiteral } from './embeddings.js';

// ---------------------------------------------------------------------------------------------
// Retrieval over the policy sections (knowledge_chunks). Three retrievers, all in PostgreSQL:
//   keyword : full-text search (stemming, GIN index)   -> finds the exact words
//   vector  : pgvector cosine distance on embeddings   -> finds the same MEANING in other words
//   hybrid  : both rankings merged with Reciprocal Rank Fusion -> what the assistant uses
// Why hybrid: vectors catch paraphrases ("money back" ~ "refund") but can blur exact terms;
// keywords catch exact terms but miss paraphrases. Each covers the other's blind spot.
// ---------------------------------------------------------------------------------------------

const COLS = 'c.id, c.document, c.section, c.version, c.category, c.content as text';
const POOL = 20;  // candidates taken from each ranking before they are merged
const RRF_K = 60; // standard Reciprocal Rank Fusion constant

// plainto_tsquery gives 'return' & 'open' & 'laptop' (ALL words required). Swapping & for | makes it
// ANY word, so a long question still matches; ts_rank_cd then puts the best-matching sections first.
const KEYWORD_QUERY = `replace(plainto_tsquery('english', $1::text)::text, '&', '|')::tsquery`;

export async function retrieveKeyword(question, k = 3) {
  const { rows } = await query(
    `with q as (select ${KEYWORD_QUERY} as tsq)
     select ${COLS}, ts_rank_cd(c.fts, q.tsq) as score
     from knowledge_chunks c, q where c.fts @@ q.tsq
     order by score desc, c.id limit $2`,
    [question, k]
  );
  return rows;
}

// --- query embedding cache: the same question is not paid for (or waited on) twice -----------
const cache = new Map();
const CACHE_MAX = 200;
export async function embedQueryCached(text) {
  const key = text.trim().toLowerCase();
  if (cache.has(key)) {
    const v = cache.get(key);
    cache.delete(key); cache.set(key, v); // refresh: most recently used goes last
    return v;
  }
  const v = await embedQuery(text);
  cache.set(key, v);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value); // evict least recently used
  return v;
}

export async function retrieveVector(question, k = 3) {
  const vec = toVectorLiteral(await embedQueryCached(question));
  // Only compare against vectors made by the CURRENT model; vectors from another model are not comparable.
  const { rows } = await query(
    `select ${COLS}, c.embedding <=> $1::vector as distance
     from knowledge_chunks c
     where c.embedding is not null and c.embedded_model = $2
     order by c.embedding <=> $1::vector limit $3`,
    [vec, embeddingTag(), k]
  );
  return rows;
}

export async function retrieveHybrid(question, k = 3) {
  const vec = toVectorLiteral(await embedQueryCached(question));
  const { rows } = await query(
    `with q as (select ${KEYWORD_QUERY} as tsq),
     kw as (
       select id, row_number() over (order by rank desc, id) as r from (
         select c.id, ts_rank_cd(c.fts, q.tsq) as rank from knowledge_chunks c, q
         where c.fts @@ q.tsq order by rank desc, c.id limit $4) t),
     vec as (
       select id, dist, row_number() over (order by dist, id) as r from (
         select c.id, c.embedding <=> $2::vector as dist from knowledge_chunks c
         where c.embedding is not null and c.embedded_model = $3
         order by c.embedding <=> $2::vector limit $4) t)
     select ${COLS}, kw.r as "kwRank", vec.r as "vecRank", vec.dist as distance,
            coalesce(1.0 / ($7::int + kw.r), 0)
          + case when vec.dist <= $5::float8 then 1.0 / ($7::int + vec.r) else 0 end as score
     from knowledge_chunks c
     left join kw  on kw.id  = c.id
     left join vec on vec.id = c.id
     -- keep a section if the keywords matched it, or the vector match is close enough in meaning
     where kw.id is not null or vec.dist <= $5::float8
     order by score desc, c.id limit $6`,
    [question, vec, embeddingTag(), POOL, config.ragMaxDistance, k, RRF_K]
  );
  return rows;
}

/** What the assistant calls. Hybrid when embeddings work; plain keyword search if they don't. */
export async function retrieve(question, { k = 3 } = {}) {
  try {
    const hits = await retrieveHybrid(question, k);
    // Honest label: if no section carries a vector rank, the vector side contributed nothing.
    return { hits, mode: hits.some((h) => h.vecRank) || !hits.length ? 'hybrid' : 'keyword' };
  } catch (err) {
    console.warn('[knowledge] vector search unavailable, using keyword search:', err.message);
    return { hits: await retrieveKeyword(question, k), mode: 'keyword' };
  }
}

export async function askKnowledge(question) {
  const { hits, mode } = await retrieve(question);
  if (!hits.length) {
    return { answer: "I couldn't find this in the approved policy documents. Please contact ShopSmart support for help.", confidence: 'LOW', sources: [], followUpRequired: true, engine: 'none', retrieval: mode };
  }
  const src = (h) => ({ document: h.document, section: h.section, version: h.version });

  if (geminiEnabled()) {
    try {
      const out = await gemini({
        system: `You are ShopSmart's policy assistant. Answer ONLY from the provided context passages. If the answer is not in the context, say you don't have that information and set followUpRequired true.
Return ONLY JSON: {"answer":string,"confidence":"HIGH"|"MEDIUM"|"LOW","usedSources":number[],"followUpRequired":boolean}
"usedSources" are the indexes of the passages you actually used. Keep the answer under 60 words.`,
        prompt: `Context passages:\n${hits.map((h, i) => `[${i}] ${h.document} / ${h.section} (v${h.version}): ${h.text}`).join('\n')}\n\nQuestion: ${question}`,
        temperature: 0.1,
      });
      const used = (out.usedSources || []).filter((i) => hits[i]);
      return {
        answer: String(out.answer || ''),
        confidence: ['HIGH', 'MEDIUM', 'LOW'].includes(out.confidence) ? out.confidence : 'MEDIUM',
        sources: (used.length ? used.map((i) => hits[i]) : hits.slice(0, 1)).map(src),
        followUpRequired: Boolean(out.followUpRequired),
        engine: 'gemini',
        retrieval: mode,
      };
    } catch (err) {
      console.warn('[knowledge] Gemini failed, returning top passage:', err.message);
    }
  }
  // No LLM: return the best passage. Confidence is MEDIUM only when BOTH retrievers ranked it.
  const top = hits[0];
  return { answer: top.text, confidence: top.kwRank && top.vecRank ? 'MEDIUM' : 'LOW', sources: [src(top)], followUpRequired: false, engine: 'fallback', retrieval: mode };
}