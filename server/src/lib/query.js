// Turns loose search settings (URL query string OR filters extracted by Gemini) into a
// PARAMETERISED Postgres WHERE clause. User text never gets concatenated into SQL: it always
// travels separately in `values` ($1, $2, ...), which is what prevents SQL injection.

// ORDER BY fragments are chosen from this whitelist, so they are safe to interpolate.
// Every sort ends with product_id: without a unique tie-breaker, OFFSET pagination can show
// the same product on two pages or skip one, because rows with equal sort keys have no fixed order.
export const SORTS = {
  featured: 'reviews desc, rating desc, product_id',
  price_asc: 'price asc, rating desc, product_id',
  price_desc: 'price desc, rating desc, product_id',
  rating_desc: 'rating desc, reviews desc, product_id',
  newest: 'created_at desc, product_id',
};
export const buildOrderBy = (name) => SORTS[name] || SORTS.featured;

const num = (v) => (v === '' || v === null || v === undefined || isNaN(Number(v)) ? undefined : Number(v));
// Make a user's "%" or "_" mean the literal character in ILIKE instead of a wildcard.
const likeEscape = (s) => String(s).replace(/[\\%_]/g, '\\$&');

/**
 * @returns {{ where: string, values: any[] }}
 *   where  = '' or 'where a and b ...'   (empty means "no filters")
 *   values = the parameters for $1, $2, ... in order
 *
 * Usage:
 *   const { where, values } = buildWhere(params);
 *   db.query(`select * from products ${where} order by ${buildOrderBy(sort)} limit $${values.length + 1}`, [...values, 12]);
 */
export function buildWhere(p = {}) {
  const values = [];
  const conds = [];
  const add = (v) => (values.push(v), `$${values.length}`);

  // lower(col) = lower($n) matches the lower() expression indexes from schema.sql
  if (p.category) conds.push(`lower(category) = lower(${add(p.category)}::text)`);
  if (p.subCategory) conds.push(`lower(sub_category) = lower(${add(p.subCategory)}::text)`);
  if (p.brand) conds.push(`lower(brand) = lower(${add(p.brand)}::text)`);
  if (Array.isArray(p.brands) && p.brands.length) {
    conds.push(`lower(brand) = any(${add(p.brands.map((b) => String(b).toLowerCase()))}::text[])`);
  }

  const minPrice = num(p.minPrice);
  const maxPrice = num(p.maxPrice ?? p.budget); // the sidebar sends maxPrice, the AI sends budget
  if (minPrice !== undefined) conds.push(`price >= ${add(minPrice)}::numeric`);
  if (maxPrice !== undefined) conds.push(`price <= ${add(maxPrice)}::numeric`);

  const minRating = num(p.minRating);
  if (minRating !== undefined) conds.push(`rating >= ${add(minRating)}::numeric`);
  if (p.inStock === true || p.inStock === 'true' || p.inStockOnly === true) conds.push('stock > 0');

  // Same expressions as the b-tree indexes on specs, so range filters can use them.
  const ram = num(p.minRamGB);
  if (ram) conds.push(`(specs->>'ramGB')::numeric >= ${add(ram)}::numeric`);
  const storage = num(p.minStorageGB);
  if (storage) conds.push(`(specs->>'storageGB')::numeric >= ${add(storage)}::numeric`);

  // Free-text search: EVERY word must match at least one of name, brand, description, category,
  // subcategory or a tag.
  if (p.q && String(p.q).trim()) {
    for (const term of String(p.q).trim().split(/\s+/)) {
      const n = add(`%${likeEscape(term)}%`);
      conds.push(
        `(name ilike ${n} or brand ilike ${n} or description ilike ${n} or category ilike ${n}` +
          ` or sub_category ilike ${n} or exists (select 1 from unnest(tags) as t where t ilike ${n}))`
      );
    }
  }

  return { where: conds.length ? `where ${conds.join(' and ')}` : '', values };
}

/** Allow-list: only these keys are read from the URL query string. */
export const parseListParams = (q) => ({
  q: q.q,
  category: q.category,
  subCategory: q.subCategory,
  brand: q.brand,
  minPrice: q.minPrice,
  maxPrice: q.maxPrice,
  minRating: q.minRating,
  inStock: q.inStock,
});