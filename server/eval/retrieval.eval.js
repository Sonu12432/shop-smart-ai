// Retrieval evaluation:   npm run eval            (summary)
//                         npm run eval -- --verbose   (also lists every miss)
//
// Runs eval/questions.json through four retrievers and reports how often the right policy section
// is in the top results:
//   lexical = the ORIGINAL hackathon matcher    keyword = Postgres full-text search
//   vector  = pgvector similarity               hybrid  = keyword + vector merged (the live assistant)
// Also sweeps the distance threshold (RAG_MAX_DISTANCE) to show how well out-of-scope questions are rejected.
// Needs: embeddings already stored (npm run embed) and GEMINI_API_KEY (to embed the questions).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, dbConfigured } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { geminiEnabled } from '../src/lib/gemini.js';
import { embeddingTag } from '../src/lib/embeddings.js';
import { retrieveLexical } from '../src/lib/lexicalRetrieval.js';
import { retrieveKeyword, retrieveVector, retrieveHybrid } from '../src/lib/knowledge.js';
import { rankOfFirstRelevant, summarize, pct } from './metrics.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const questions = JSON.parse(fs.readFileSync(path.join(here, 'questions.json'), 'utf8'));
const verbose = process.argv.includes('--verbose');
const K = 5;
const label = (h) => `${h.document} > ${h.section}`;
const METHODS = { lexical: retrieveLexical, keyword: retrieveKeyword, vector: retrieveVector, hybrid: retrieveHybrid };
const cell = (hits, n) => `${hits}/${n} (${String(pct(hits, n)).padStart(3)}%)`;
const line = (...cols) => console.log(cols.map((c, i) => String(c).padEnd(i === 0 ? 10 : 15)).join(''));

async function main() {
  if (!dbConfigured()) throw new Error('Database settings missing (see server/.env)');
  if (!geminiEnabled()) throw new Error('GEMINI_API_KEY is not set (needed to embed the questions)');

  // Guard against typos in the labels: a wrong label would silently count as a miss.
  const { rows: chunks } = await query('select document, section, embedded_model from knowledge_chunks');
  const known = new Set(chunks.map(label));
  for (const q of questions) for (const l of q.relevant) if (!known.has(l)) throw new Error(`${q.id}: unknown section "${l}"`);
  const embedded = chunks.filter((c) => c.embedded_model === embeddingTag()).length;
  if (!embedded) throw new Error(`No sections are embedded with ${embeddingTag()}. Run: npm run embed`);
  if (embedded < chunks.length) console.warn(`⚠ Only ${embedded}/${chunks.length} sections embedded; vector results will be incomplete. Run: npm run embed`);

  const inScope = questions.filter((q) => q.type !== 'out_of_scope');
  const oos = questions.filter((q) => q.type === 'out_of_scope');
  console.log(`\nRetrieval evaluation: ${inScope.length} answerable + ${oos.length} out-of-scope questions, ${chunks.length} policy sections`);
  console.log(`Embeddings: ${embeddingTag()} | hybrid distance guard: ${config.ragMaxDistance} | cutoff k=${K}\n`);

  // ---- 1) ranking quality -------------------------------------------------------------------
  const ranks = {}; // method -> [{ q, rank }]
  for (const [name, fn] of Object.entries(METHODS)) {
    ranks[name] = [];
    for (const q of inScope) ranks[name].push({ q, rank: rankOfFirstRelevant((await fn(q.question, K)).map(label), q.relevant) });
  }
  const n = inScope.length;
  console.log('Is the right section among the top results? (all answerable questions)');
  line('method', 'in top 1', 'in top 3', 'in top 5', 'MRR');
  const summary = {};
  for (const name of Object.keys(METHODS)) {
    const s = summarize(ranks[name].map((r) => r.rank));
    summary[name] = s;
    line(name, cell(s.hits1, n), cell(s.hits3, n), cell(s.hits5, n), s.mrr.toFixed(3));
  }

  console.log('\nBy question type (in top 3):');
  const types = ['exact', 'paraphrase', 'multi'];
  line('method', ...types.map((t) => `${t} (${inScope.filter((q) => q.type === t).length})`));
  const byType = {};
  for (const name of Object.keys(METHODS)) {
    byType[name] = {};
    const cols = types.map((t) => {
      const rs = ranks[name].filter((r) => r.q.type === t).map((r) => r.rank);
      const s = summarize(rs);
      byType[name][t] = s;
      return cell(s.hits3, s.n);
    });
    line(name, ...cols);
  }

  if (verbose) {
    console.log('\nQuestions NOT answered within the top 3:');
    for (const name of Object.keys(METHODS)) {
      const misses = ranks[name].filter((r) => r.rank === null || r.rank > 3);
      console.log(`  ${name}: ${misses.length ? misses.map((r) => `${r.q.id}${r.rank ? `(rank ${r.rank})` : ''}`).join(', ') : 'none'}`);
    }
  }

  // ---- 2) out-of-scope rejection + threshold sweep --------------------------------------------
  console.log('\nOut-of-scope questions: nearest vector distance (smaller = more similar; 0 = identical meaning)');
  const vecTop = [];
  for (const q of oos) { const [top] = await retrieveVector(q.question, 1); vecTop.push({ q, d: top?.distance }); }
  const inTop = [];
  for (const q of inScope) { // distance of the best relevant section, for comparison
    const hits = await retrieveVector(q.question, K);
    const rel = hits.find((h) => q.relevant.includes(label(h)));
    if (rel) inTop.push(rel.distance);
  }
  inTop.sort((a, b) => a - b);
  const quant = (a, p) => a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))];
  console.log(`  answerable questions, distance to the RIGHT section: min ${inTop[0]?.toFixed(3)}  median ${quant(inTop, 0.5)?.toFixed(3)}  max ${inTop.at(-1)?.toFixed(3)}`);
  console.log(`  out-of-scope questions, distance to the NEAREST section: min ${Math.min(...vecTop.map((v) => v.d)).toFixed(3)}  max ${Math.max(...vecTop.map((v) => v.d)).toFixed(3)}`);
  if (verbose) vecTop.sort((a, b) => a.d - b.d).forEach((v) => console.log(`     ${v.d.toFixed(3)}  ${v.q.id}  ${v.q.question}`));

  console.log('\nThreshold sweep (hybrid, top 3): higher = more answers but more wrong ones accepted');
  line('threshold', 'answerable ok', 'out-of-scope refused');
  const original = config.ragMaxDistance;
  const sweep = [];
  for (const t of [0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8]) {
    config.ragMaxDistance = t;
    let ok = 0, refused = 0;
    for (const q of inScope) if (rankOfFirstRelevant((await retrieveHybrid(q.question, 3)).map(label), q.relevant)) ok++;
    for (const q of oos) if (!(await retrieveHybrid(q.question, 3)).length) refused++;
    sweep.push({ threshold: t, answerableOk: ok, outOfScopeRefused: refused });
    line(`${t}${t === original ? ' *' : ''}`, cell(ok, n), cell(refused, oos.length));
  }
  config.ragMaxDistance = original;
  console.log('  (* = current setting. Keyword matches are never filtered, so some out-of-scope questions are accepted\n   through shared words like "return" or "order"; the sweep shows what the threshold alone can and cannot do.)');

  // ---- 3) save results so the numbers are reproducible ---------------------------------------
  const out = { generatedAt: new Date().toISOString(), embeddings: embeddingTag(), hybridMaxDistance: original, k: K, counts: { answerable: n, outOfScope: oos.length, sections: chunks.length }, summary, byType, sweep };
  fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(out, null, 2) + '\n');
  console.log('\nSaved eval/results.json');
}

try { await main(); } catch (err) { console.error('\n✖ Evaluation failed:', err.message); process.exitCode = 1; } finally { await pool.end(); }