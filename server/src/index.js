import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config, dbConfigured } from './config.js';
import { pool, checkConnection } from './db.js';
import { geminiEnabled } from './lib/gemini.js';
import { seedIfEmpty } from './seed/run.js';
import authRoutes from './routes/auth.js';
import productRoutes from './routes/products.js';
import userRoutes from './routes/userdata.js';
import aiRoutes from './routes/ai.js';

// Express 4 doesn't catch errors thrown inside async handlers, so a failed database call would leave
// the request hanging. This wraps each route handler so errors reach the error middleware below.
const wrap = (router) => {
  router.stack.forEach((layer) => {
    if (layer.route) layer.route.stack.forEach((l) => {
      const fn = l.handle;
      if (fn.length <= 2) l.handle = (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
    });
  });
  return router;
};

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Liveness + a quick status report. Always 200 while the server runs: if this returned 503 on a
// database blip, Render would restart the service in a loop instead of letting it recover.
app.get('/api/health', async (_req, res) => {
  let db = false;
  try {
    await pool.query('select 1');
    db = true;
  } catch { /* reported below as db:false */ }
  res.json({ ok: true, db, gemini: geminiEnabled(), model: config.geminiModel });
});

app.use('/api/auth', wrap(authRoutes));
app.use('/api/products', wrap(productRoutes));
app.use('/api/ai', wrap(aiRoutes)); // guests allowed
app.use('/api', wrap(userRoutes)); // cart / wishlist / orders (each route requires login itself)
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' })); // unknown API path -> JSON, not HTML

// Serve the built React app when present (single-port deployment: `npm run build && npm start`).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) {
  app.use('/images', express.static(path.join(dist, 'images'), { maxAge: '7d' })); // product photos: let browsers cache them
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

// Never send raw error text (SQL details, stack traces) to the browser: log it, return a safe message.
app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

async function start() {
  if (!dbConfigured()) {
    console.error('\n✖ Database settings missing. Set DATABASE_URL (or DB_HOST / DB_USER / DB_PASSWORD) in server/.env.\n');
    process.exit(1);
  }
  try {
    const info = await checkConnection();
    console.log(`✔ Postgres connected (database "${info.database}", pgvector ${info.pgvector ?? 'NOT INSTALLED'})`);
    if (info.tables < 8) throw new Error(`only ${info.tables} of 8 tables found - run server/db/schema.sql in the Supabase SQL Editor first`);
    await seedIfEmpty(); // fills the demo data only when the catalog is empty; never wipes real data
  } catch (err) {
    console.error('\n✖ Could not start:', err.message);
    console.error('  Check: (1) DATABASE_URL / DB_* values, (2) you ran server/db/schema.sql, (3) your network can reach Supabase.\n');
    process.exit(1);
  }
  console.log(geminiEnabled() ? `✔ Gemini enabled (${config.geminiModel})` : '⚠ GEMINI_API_KEY missing - assistant will use the offline fallback parser');

  const server = app.listen(config.port, () => console.log(`✔ API running on http://localhost:${config.port}`));

  // Render sends SIGTERM on every deploy: stop accepting requests, close DB connections, then exit.
  const shutdown = (signal) => {
    console.log(`\n${signal} received - shutting down`);
    server.close(async () => {
      await pool.end().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref(); // don't hang forever on stuck connections
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
start();