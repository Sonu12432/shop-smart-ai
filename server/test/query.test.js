// Pure unit tests (no database needed):  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWhere, buildOrderBy, parseListParams, SORTS } from '../src/lib/query.js';

test('no filters -> empty where', () => {
  assert.deepEqual(buildWhere({}), { where: '', values: [] });
});

test('category + brand use lower() and numbered parameters', () => {
  const { where, values } = buildWhere({ category: 'Electronics', brand: 'dell' });
  assert.match(where, /lower\(category\) = lower\(\$1::text\)/);
  assert.match(where, /lower\(brand\) = lower\(\$2::text\)/);
  assert.deepEqual(values, ['Electronics', 'dell']);
});

test('user input is never placed in the SQL text (SQL injection)', () => {
  const evil = "x'; drop table products;--";
  const { where, values } = buildWhere({ category: evil, q: evil });
  assert.ok(!where.toLowerCase().includes('drop'));
  assert.ok(values.includes(evil));
});

test('budget (AI) and maxPrice (sidebar) both become price <=', () => {
  assert.match(buildWhere({ budget: 1000 }).where, /price <= \$1::numeric/);
  assert.match(buildWhere({ maxPrice: '500' }).where, /price <= \$1::numeric/);
});

test('brands array is lowercased and passed as one array parameter', () => {
  const { where, values } = buildWhere({ brands: ['Dell', 'LENOVO'] });
  assert.match(where, /= any\(\$1::text\[\]\)/);
  assert.deepEqual(values, [['dell', 'lenovo']]);
});

test('invalid numbers are ignored, not turned into 0 or NaN', () => {
  assert.deepEqual(buildWhere({ maxPrice: 'abc', minRating: '' }), { where: '', values: [] });
});

test('text search: one parameter per word, LIKE wildcards escaped', () => {
  const { where, values } = buildWhere({ q: 'dell 50%_off' });
  assert.deepEqual(values, ['%dell%', '%50\\%\\_off%']);
  assert.equal((where.match(/ilike \$1/g) || []).length, 5 + 1); // 5 columns + the tags subquery
});

test('RAM and storage filters use the same expressions as the indexes', () => {
  const { where } = buildWhere({ minRamGB: 16, minStorageGB: 512 });
  assert.match(where, /\(specs->>'ramGB'\)::numeric >= \$1::numeric/);
  assert.match(where, /\(specs->>'storageGB'\)::numeric >= \$2::numeric/);
});

test('every sort has a unique tie-breaker; unknown sort falls back to featured', () => {
  for (const order of Object.values(SORTS)) assert.match(order, /product_id$/);
  assert.equal(buildOrderBy('nonsense; drop table x'), SORTS.featured);
});

test('parseListParams only keeps allow-listed keys', () => {
  const out = parseListParams({ q: 'x', stock: '0', password: 'p', category: 'Books' });
  assert.deepEqual(Object.keys(out).sort(), ['brand', 'category', 'inStock', 'maxPrice', 'minPrice', 'minRating', 'q', 'subCategory']);
  assert.equal('password' in out, false);
});