/*
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config, mongoConfigured } from '../config.js';
import { Product, KnowledgeDoc, User } from '../models.js';
import { products } from './products.js';
import { docs } from './docs.js';

export async function seedAll({ force = false } = {}) {
  if (force || (await Product.countDocuments()) === 0) {
    await Product.deleteMany({});
    await Product.insertMany(products);
    console.log(`Seeded ${products.length} products`);
  }
  if (force || (await KnowledgeDoc.countDocuments()) === 0) {
    await KnowledgeDoc.deleteMany({});
    await KnowledgeDoc.insertMany(docs);
    console.log(`Seeded ${docs.length} policy sections`);
  }
  if (force || !(await User.findOne({ email: 'demo@shopsmart.com' }))) {
    await User.deleteOne({ email: 'demo@shopsmart.com' });
    await User.create({
      name: 'Demo User',
      email: 'demo@shopsmart.com',
      passwordHash: await bcrypt.hash('demo1234', 10),
      tier: 'Prime',
      preferences: { budget: 1000, brands: ['Dell', 'Lenovo'], categories: ['Electronics'] },
    });
    console.log('Seeded demo user: demo@shopsmart.com / demo1234');
  }
}

// `npm run seed` => force re-seed
if (process.argv[1] && process.argv[1].endsWith('run.js')) {
  if (!mongoConfigured()) {
    console.error('Set MONGO_HOST (or MONGODB_URI) in server/.env first.');
    process.exit(1);
  }
  await mongoose.connect(config.mongoUri);
  await seedAll({ force: true });
  await mongoose.disconnect();
}
*/



import bcrypt from 'bcryptjs';
import { dbConfigured } from '../config.js';
import { pool, query, withTransaction } from '../db.js';
import { products } from './products.js';
import { docs } from './docs.js';

// ---------------------------------------------------------------------------
// Idempotent upserts: running the seed twice never duplicates rows. Re-seeding
// also restores the demo stock levels (handy after you've placed test orders).
// ---------------------------------------------------------------------------
// Bulk upsert: the whole catalog travels as ONE JSON parameter and Postgres expands it into rows
// (jsonb_to_recordset). That is 1 round trip instead of 41 - a big win on a high-latency link
// (e.g. Delhi -> Tokyo) and far less exposure to a dropped connection.
const UPSERT_PRODUCTS = `
  insert into products
    (product_id, name, category, sub_category, brand, description, price, rating, reviews, stock, emoji, tags, specs)
  select x.product_id, x.name, x.category, x.sub_category, x.brand, x.description, x.price, x.rating,
         x.reviews, x.stock, x.emoji, array(select jsonb_array_elements_text(x.tags)), x.specs
  from jsonb_to_recordset($1::jsonb) as x(
         product_id text, name text, category text, sub_category text, brand text, description text,
         price numeric, rating numeric, reviews int, stock int, emoji text, tags jsonb, specs jsonb)
  on conflict (product_id) do update set
    name = excluded.name, category = excluded.category, sub_category = excluded.sub_category,
    brand = excluded.brand, description = excluded.description, price = excluded.price,
    rating = excluded.rating, reviews = excluded.reviews, stock = excluded.stock,
    emoji = excluded.emoji, tags = excluded.tags, specs = excluded.specs`;

// If a policy's text changes, its old embedding no longer describes it, so we null the
// vector and the model name. The embedding script (Task 10) then re-embeds only those rows.
const UPSERT_CHUNKS = `
  insert into knowledge_chunks (document, section, version, effective_date, category, region, content)
  select x.document, x.section, x.version, x.effective_date::date, x.category, x.region, x.content
  from jsonb_to_recordset($1::jsonb) as x(
         document text, section text, version text, effective_date text, category text, region text, content text)
  on conflict (document, section, version) do update set
    effective_date = excluded.effective_date,
    category = excluded.category,
    region = excluded.region,
    embedding = case when knowledge_chunks.content is distinct from excluded.content
                     then null else knowledge_chunks.embedding end,
    embedded_model = case when knowledge_chunks.content is distinct from excluded.content
                          then null else knowledge_chunks.embedded_model end,
    content = excluded.content`;

const DEMO = { email: 'demo@shopsmart.com', password: 'demo1234' };

/**
 * @param {{reset?: boolean}} opts  reset=true wipes ALL tables first (users, carts, orders too).
 */
export async function seedAll({ reset = false } = {}) {
  if (reset) {
    await query(`truncate order_events, order_items, orders, cart_items, wishlist_items,
                 knowledge_chunks, products, users restart identity cascade`);
    console.log('Reset: all tables emptied');
  }

  // One transaction, two statements: either the catalog and policies both load, or nothing does.
  const productRows = products.map((p) => ({
    product_id: p.productId, name: p.name, category: p.category, sub_category: p.subCategory,
    brand: p.brand, description: p.description, price: p.price, rating: p.rating,
    reviews: p.reviews, stock: p.stock, emoji: p.emoji, tags: p.tags, specs: p.specs || {},
  }));
  const chunkRows = docs.map((d) => ({
    document: d.document, section: d.section, version: d.version, effective_date: d.effectiveDate,
    category: d.category, region: d.region, content: d.text,
  }));
  await withTransaction(async (db) => {
    await db.query(UPSERT_PRODUCTS, [JSON.stringify(productRows)]);
    await db.query(UPSERT_CHUNKS, [JSON.stringify(chunkRows)]);
  });
  console.log(`Seeded ${products.length} products and ${docs.length} policy sections`);

  const hash = await bcrypt.hash(DEMO.password, 10);
  const res = await query(
    `insert into users (name, email, password_hash, tier, pref_budget, pref_brands, pref_categories)
     values ('Demo User', $1, $2, 'Prime', 1000, $3::text[], $4::text[])
     on conflict (lower(email)) do nothing`,
    [DEMO.email, hash, ['Dell', 'Lenovo'], ['Electronics']]
  );
  console.log(res.rowCount ? `Created demo user: ${DEMO.email} / ${DEMO.password}` : 'Demo user already exists (left unchanged)');
}

/** Used by the server on startup: seed only when the catalog is empty. */
export async function seedIfEmpty() {
  const { rows: [r] } = await query('select count(*) as n from products');
  if (r.n === 0) await seedAll();
}

// CLI:  npm run seed            (upsert)
//       npm run seed -- --reset (wipe everything, then seed)
if (process.argv[1] && process.argv[1].endsWith('run.js')) {
  if (!dbConfigured()) {
    console.error('Database settings missing. Set DATABASE_URL (or DB_HOST/DB_USER/DB_PASSWORD) in server/.env.');
    process.exit(1);
  }
  try {
    await seedAll({ reset: process.argv.includes('--reset') });
    const { rows } = await query(
      `select (select count(*) from products) as products,
              (select count(*) from knowledge_chunks) as chunks,
              (select count(*) from knowledge_chunks where embedding is not null) as embedded,
              (select count(*) from users) as users`);
    console.log('Table counts:', rows[0]);
  } catch (err) {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}