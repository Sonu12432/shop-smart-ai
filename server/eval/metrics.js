// Pure metric helpers (unit-tested in test/metrics.test.js).

/** 1-based position of the first retrieved label that counts as relevant, or null if none did. */
export const rankOfFirstRelevant = (labels, relevant) => {
  const i = labels.findIndex((l) => relevant.includes(l));
  return i === -1 ? null : i + 1;
};

/** How many questions had a relevant result within the top k. */
export const hitsAt = (ranks, k) => ranks.filter((r) => r !== null && r <= k).length;

/** Mean Reciprocal Rank: rank 1 = 1, rank 2 = 0.5, rank 3 = 0.33 ..., not found = 0. */
export const mrr = (ranks, k = 5) => (ranks.length ? ranks.reduce((s, r) => s + (r !== null && r <= k ? 1 / r : 0), 0) / ranks.length : 0);

export const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);

export const summarize = (ranks) => ({ n: ranks.length, hits1: hitsAt(ranks, 1), hits3: hitsAt(ranks, 3), hits5: hitsAt(ranks, 5), mrr: mrr(ranks, 5) });