/*
import { Router } from 'express';
import { Product } from '../models.js';
import { buildFilter, parseListParams, SORTS } from '../lib/query.js';

const r = Router();

r.get('/meta', async (_req, res) => {
  const rows = await Product.aggregate([{ $group: { _id: { c: '$category', s: '$subCategory' }, n: { $sum: 1 } } }]);
  const tree = {};
  for (const { _id, n } of rows) {
    tree[_id.c] ||= { name: _id.c, count: 0, subs: [] };
    tree[_id.c].count += n;
    tree[_id.c].subs.push({ name: _id.s, count: n });
  }
  const brands = await Product.distinct('brand');
  const [range] = await Product.aggregate([{ $group: { _id: null, min: { $min: '$price' }, max: { $max: '$price' } } }]);
  res.json({ categories: Object.values(tree), brands: brands.sort(), priceMin: range?.min ?? 0, priceMax: range?.max ?? 2000 });
});

r.get('/compare', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 4);
  res.json({ items: await Product.find({ productId: { $in: ids } }).lean() });
});

r.get('/', async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 12));
  const sort = SORTS[req.query.sort] || SORTS.featured;
  const filter = buildFilter(parseListParams(req.query));
  const [items, total] = await Promise.all([
    Product.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Product.countDocuments(filter),
  ]);
  res.json({ items, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

r.get('/:productId', async (req, res) => {
  const p = await Product.findOne({ productId: req.params.productId }).lean();
  if (!p) return res.status(404).json({ error: 'Product not found' });
  res.json(p);
});

export default r;
*/


import { Router } from 'express';
import { query } from '../db.js';
import { buildWhere, buildOrderBy, parseListParams } from '../lib/query.js';
import { PRODUCT_COLS } from '../lib/productColumns.js';

const r = Router();

// Sidebar data: category tree with counts, brand list, price range.
// (Replaces the Mongo aggregation pipeline with plain GROUP BY queries.)
r.get('/meta', async (_req, res) => {
  const [cats, brands, range] = await Promise.all([
    query(`select category, sub_category, count(*) as n from products
           group by category, sub_category order by category, sub_category`),
    query('select brand from products group by brand order by lower(brand)'),
    query('select min(price) as min, max(price) as max from products'),
  ]);

  const tree = {};
  for (const { category, sub_category, n } of cats.rows) {
    tree[category] ||= { name: category, count: 0, subs: [] };
    tree[category].count += n;
    tree[category].subs.push({ name: sub_category, count: n });
  }
  res.json({
    categories: Object.values(tree),
    brands: brands.rows.map((b) => b.brand),
    priceMin: range.rows[0].min ?? 0,
    priceMax: range.rows[0].max ?? 2000,
  });
});

// /compare?ids=LAP101,LAP102 -> returned in the order requested (array_position)
r.get('/compare', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 4);
  const { rows } = await query(
    `select ${PRODUCT_COLS} from products
     where product_id = any($1::text[]) order by array_position($1::text[], product_id)`,
    [ids]
  );
  res.json({ items: rows });
});

// Main catalog: filter + sort + paginate
r.get('/', async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 12));
  const { where, values } = buildWhere(parseListParams(req.query));
  const n = values.length;

  const [items, count] = await Promise.all([
    query(
      `select ${PRODUCT_COLS} from products ${where}
       order by ${buildOrderBy(req.query.sort)}      -- whitelisted, safe to interpolate
       limit $${n + 1} offset $${n + 2}`,
      [...values, limit, (page - 1) * limit]
    ),
    query(`select count(*) as n from products ${where}`, values),
  ]);

  const total = count.rows[0].n;
  res.json({ items: items.rows, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
});

// Keep this LAST: '/:productId' matches any single word, so it would swallow '/meta' and '/compare'.
r.get('/:productId', async (req, res) => {
  const { rows } = await query(`select ${PRODUCT_COLS} from products where product_id = $1`, [req.params.productId]);
  if (!rows.length) return res.status(404).json({ error: 'Product not found' });
  res.json(rows[0]);
});

export default r;