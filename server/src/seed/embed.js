// Fills knowledge_chunks.embedding using Gemini.
//   npm run embed                         embed rows that are missing a vector or were made by another model/size
//   npm run embed -- --all                re-embed everything
//   npm run embed -- --query "money back" show the 3 policy sections nearest to a question
import { dbConfigured } from '../config.js';
import { pool, query } from '../db.js';
import { geminiEnabled } from '../lib/gemini.js';
import { embedTexts, embedQuery, embeddingTag, toVectorLiteral } from '../lib/embeddings.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const queryArg = args.includes('--query') ? args[args.indexOf('--query') + 1] : null;

async function nearest(text, k = 3) {
  const vec = await embedQuery(text);
  const { rows } = await query(
    `select document, section, embedding <=> $1::vector as distance
     from knowledge_chunks where embedding is not null order by distance limit $2`,
    [toVectorLiteral(vec), k]
  );
  console.log(`\n"${text}" -> nearest policy sections (smaller distance = closer in meaning):`);
  rows.forEach((r, i) => console.log(`  ${i + 1}. ${r.document} > ${r.section}   distance ${r.distance.toFixed(3)}`));
}

async function main() {
  if (!dbConfigured()) throw new Error('Database settings missing (see server/.env)');
  if (!geminiEnabled()) throw new Error('GEMINI_API_KEY is not set in server/.env');

  if (queryArg) return nearest(queryArg);

  const tag = embeddingTag();
  const { rows: pending } = await query(
    `select id, document, section, content from knowledge_chunks
     where $1::boolean or embedding is null or embedded_model is distinct from $2
     order by id`,
    [flag('--all'), tag]
  );
  if (!pending.length) {
    console.log(`Nothing to embed: every policy section already has a ${tag} vector.`);
    return;
  }
  console.log(`Embedding ${pending.length} policy section(s) with ${tag} ...`);

  const vectors = await embedTexts(
    pending.map((c) => `${c.document}: ${c.section}. ${c.content}`),
    { taskType: 'RETRIEVAL_DOCUMENT', titles: pending.map((c) => `${c.document} - ${c.section}`) }
  );

  // One statement updates every row. The vector(768) column rejects a wrong-sized vector (second safety net).
  await query(
    `update knowledge_chunks k set embedding = v.e::vector, embedded_model = $3
     from unnest($1::bigint[], $2::text[]) as v(id, e) where k.id = v.id`,
    [pending.map((c) => c.id), vectors.map(toVectorLiteral), tag]
  );
  const { rows: [c] } = await query(
    'select count(*) as total, count(embedding) as embedded, min(vector_dims(embedding)) as dims from knowledge_chunks'
  );
  console.log(`Done: ${c.embedded}/${c.total} sections embedded, ${c.dims} dimensions each.`);

  // Proof that it works: questions that share almost no words with the policy text.
  for (const q of ['money back for my order', 'how long until I get paid', 'can I send my laptop back']) await nearest(q);
}

try {
  await main();
} catch (err) {
  console.error('\n✖ Embedding failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}