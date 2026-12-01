import pg from 'pg';
import { dbSettings } from './config.js';

// node-pg returns Postgres `numeric` (price, rating, total) and `bigint` (count(*)) as strings,
// to avoid precision loss. Our values are small, so convert them to real JS numbers.
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));

const settings = dbSettings();
const isLocal = /(^|@)(localhost|127\.0\.0\.1)([:/]|$)/.test(settings.host || settings.connectionString || '');

export const pool = new pg.Pool({
  ...settings,
  // Supabase requires TLS. (rejectUnauthorized:false skips certificate-chain checks; fine for a
  // demo, but production should pin Supabase's CA certificate instead.)
  ssl: isLocal ? false : { rejectUnauthorized: false },
  max: 10,                        // connections kept open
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
  // If the network drops mid-transaction, node-pg emits 'error' on THIS checked-out client
  // (pool.on('error') only covers idle clients). With no listener, Node crashes with
  // "Unhandled 'error' event". The listener turns it into a normal, catchable failure.
  const onError = (err) => console.error('[pg] connection lost during transaction:', err.message);
  client.on('error', onError);
  let broken = false;
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    try { await client.query('rollback'); } catch { broken = true; } // dead connection: discard it
    throw err;
  } finally {
    client.removeListener('error', onError);
    client.release(broken);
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