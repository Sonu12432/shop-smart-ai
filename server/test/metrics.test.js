import test from 'node:test';
import assert from 'node:assert/strict';
import { rankOfFirstRelevant, hitsAt, mrr, pct, summarize } from '../eval/metrics.js';
import questions from '../eval/questions.json' with { type: 'json' };

test('rankOfFirstRelevant is 1-based and null when nothing relevant is retrieved', () => {
  assert.equal(rankOfFirstRelevant(['a', 'b', 'c'], ['a']), 1);
  assert.equal(rankOfFirstRelevant(['a', 'b', 'c'], ['c', 'b']), 2); // any acceptable answer counts; best position wins
  assert.equal(rankOfFirstRelevant(['a', 'b'], ['z']), null);
  assert.equal(rankOfFirstRelevant([], ['a']), null);
});

test('hitsAt counts questions answered within the top k', () => {
  const ranks = [1, 2, 3, 5, null];
  assert.deepEqual([hitsAt(ranks, 1), hitsAt(ranks, 3), hitsAt(ranks, 5)], [1, 3, 4]);
});

test('mrr averages 1/rank and scores a miss as 0', () => {
  assert.equal(mrr([1, 2, null, null]), (1 + 0.5) / 4);
  assert.equal(mrr([]), 0);
  assert.equal(mrr([6], 5), 0); // found, but beyond the cutoff
});

test('summarize + pct', () => {
  assert.deepEqual(summarize([1, null]), { n: 2, hits1: 1, hits3: 1, hits5: 1, mrr: 0.5 });
  assert.equal(pct(1, 3), 33);
  assert.equal(pct(0, 0), 0);
});

test('evaluation question set is well formed', () => {
  const ids = questions.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate ids');
  for (const q of questions) {
    assert.ok(q.question.trim().length > 5, q.id);
    assert.ok(['exact', 'paraphrase', 'multi', 'out_of_scope'].includes(q.type), q.id);
    assert.equal(q.relevant.length === 0, q.type === 'out_of_scope', `${q.id}: only out_of_scope questions have no relevant section`);
    for (const label of q.relevant) assert.match(label, /^.+ > .+$/, `${q.id}: label must be "Document > Section"`);
  }
  assert.ok(questions.filter((q) => q.type === 'out_of_scope').length >= 8);
});