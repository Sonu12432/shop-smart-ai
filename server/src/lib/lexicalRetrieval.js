import { query } from '../db.js';

// The ORIGINAL retrieval from the hackathon version, kept unchanged as the baseline that the
// evaluation (Task 12) compares the new retrievers against. Not used by the live assistant any more.
// Weakness it has by design: it only matches exact (crudely stemmed) words, so "money back" cannot
// find "refund".

const STOP = new Set('a an the is are was were be can could i my me we you your do does did to of for in on at by with and or if it this that what when how which will would after before from as about'.split(' '));
const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
const tokens = (s) => String(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w)).map(stem);

export async function retrieveLexical(question, k = 3) {
  const q = tokens(question);
  const { rows: chunks } = await query('select id, document, section, version, category, content as text from knowledge_chunks');
  return chunks
    .map((c) => {
      const head = new Set(tokens(`${c.document} ${c.section} ${c.category}`));
      const body = tokens(c.text);
      let score = 0;
      for (const t of q) score += (head.has(t) ? 3 : 0) + Math.min(body.filter((b) => b === t).length, 3);
      return { ...c, score };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}