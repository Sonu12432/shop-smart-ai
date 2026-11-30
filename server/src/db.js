import pg from 'pg';
import { config } from './config.js';

// node-pg returns Postgres `numeric` (price, rating, total) and `bigint` (count(*)) as strings,
// to avoid precision loss. Our values are small, so convert them to real JS numbers.
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));

const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(config.databaseUrl);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  // Supabase requires TLS. (rejectUnauthorized:false skips certificate-chain checks; fine for a
  // demo, but production should pin Supabase's CA certificate instead.)
  ssl: isLocal ? false : { rejectUnauthorized: false },
  max: 10,                        // connections kept open; the session pooler allows plenty for a demo
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

// A crashed idle connection must not take the whole server down.
pool.on('error', (err) => console.error('[pg] idle client error:', err.message));
// NOTE: pgvector's <=> operator must be on the search_path. Supabase's default path for the
// postgres role already includes the "extensions" schema; `npm run db:check` verifies it.

/** Run one parameterised query. ALWAYS pass user input via `params`, never string-concatenate it. */
export const query = (text, params) => pool.query(text, params);

/** Run several queries atomically: all succeed (commit) or none do (rollback). */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function checkConnection() {
  const { rows } = await pool.query(
    `select current_database() as database,
            (select extversion from pg_extension where extname = 'vector') as pgvector,
            (select count(*) from pg_tables where schemaname = 'public') as tables`
  );
  // Can this connection actually USE the vector operators? (depends on search_path)
  let vectorOps = true;
  try {
    await pool.query(`select '[1,2]'::vector <=> '[1,2]'::vector`);
  } catch {
    vectorOps = false;
  }
  return { ...rows[0], vectorOps };
}