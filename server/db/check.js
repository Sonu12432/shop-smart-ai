// Quick connectivity test:  npm run db:check   (run from the server folder)
import { dbConfigured } from '../src/config.js';
import { pool, checkConnection } from '../src/db.js';

if (!dbConfigured()) {
  console.error('✖ Database settings are missing or still contain a placeholder. Set DB_HOST, DB_USER, DB_PASSWORD (or DATABASE_URL) in server/.env.');
  process.exit(1);
}
try {
  const info = await checkConnection();
  console.log('✔ Connected to Postgres:', info);
  if (!info.pgvector) console.warn('⚠ pgvector extension not found - run server/db/schema.sql first.');
  if (info.pgvector && !info.vectorOps)
    console.warn('⚠ pgvector is installed but its operators are not on the search_path. Run in the Supabase SQL Editor:\n    alter role postgres set search_path to public, extensions;\n  then run this check again.');
  if (info.tables < 8) console.warn(`⚠ Only ${info.tables} tables found (expected 8) - run server/db/schema.sql.`);
} catch (err) {
  console.error('✖ Could not connect:', err.message);
  console.error('  Check DB_HOST / DB_USER / DB_PASSWORD (use the Session pooler details from Supabase).');
  process.exitCode = 1;
} finally {
  await pool.end();
}