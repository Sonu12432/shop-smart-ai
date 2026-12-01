import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';

const r = Router();

const USER_COLS = 'id, name, email, tier, pref_budget, pref_brands, pref_categories';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIERS = ['Basic', 'Prime', 'Premium'];

// Compared against when the email doesn't exist, so "unknown user" takes as long as "wrong
// password". Otherwise response time reveals which emails are registered.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const sign = (u) => jwt.sign({ id: u.id }, config.jwtSecret, { expiresIn: '7d' });

// Database row -> the user object the API returns and that req.user carries.
// It never includes password_hash. (The id is now a UUID string, not a Mongo ObjectId.)
const toUser = (row) => ({
  id: row.id,
  name: row.name,
  email: row.email,
  tier: row.tier,
  preferences: { budget: row.pref_budget ?? undefined, brands: row.pref_brands, categories: row.pref_categories },
});

/**
 * Middleware. required=true  -> 401 unless a valid token is sent
 *             required=false -> guests pass through; a valid token still sets req.user
 * On success req.user = { id, name, email, tier, preferences }
 */
export const auth = (required = true) => async (req, res, next) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const deny = (msg) => (required ? res.status(401).json({ error: msg }) : next());
  if (!token) return deny('Please log in');

  let id;
  try {
    ({ id } = jwt.verify(token, config.jwtSecret));
  } catch {
    return deny('Session expired, please log in again');
  }
  // Tokens issued before the Postgres move carry a Mongo id; querying a uuid column with it would
  // be a 500 error. Treat them as expired so the browser simply asks the user to log in again.
  if (!UUID_RE.test(String(id))) return deny('Session expired, please log in again');

  let rows;
  try {
    ({ rows } = await query(`select ${USER_COLS} from users where id = $1`, [id]));
  } catch (err) {
    return next(err); // a database problem is a 500, NOT "your session expired"
  }
  if (!rows.length) return deny('Please log in');
  req.user = toUser(rows[0]);
  next();
};

r.post('/register', async (req, res) => {
  const { name, email, password, tier } = req.body || {};
  const cleanName = String(name || '').trim().slice(0, 80);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 254);
  if (!cleanName || !EMAIL_RE.test(cleanEmail) || typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({ error: 'Name, a valid email and a 6+ character password are required' });
  }
  // bcrypt only uses the first 72 bytes, so longer passwords would be silently truncated.
  if (Buffer.byteLength(password) > 72) return res.status(400).json({ error: 'Password must be at most 72 characters' });

  try {
    // Insert and let the unique index decide. A "check if it exists, then insert" pair is a race:
    // two simultaneous sign-ups could both pass the check. 23505 = unique_violation.
    const { rows } = await query(
      `insert into users (name, email, password_hash, tier) values ($1, $2, $3, $4) returning ${USER_COLS}`,
      [cleanName, cleanEmail, await bcrypt.hash(password, 10), TIERS.includes(tier) ? tier : 'Basic']
    );
    const user = toUser(rows[0]);
    res.json({ token: sign(user), user });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Email already registered' });
    throw err;
  }
});

r.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await query(`select ${USER_COLS}, password_hash from users where lower(email) = lower($1)`, [
    String(email || '').trim(),
  ]);
  const row = rows[0];
  const ok = await bcrypt.compare(String(password || ''), row ? row.password_hash : DUMMY_HASH);
  if (!row || !ok) return res.status(401).json({ error: 'Invalid email or password' }); // same message for both cases
  const user = toUser(row);
  res.json({ token: sign(user), user });
});

r.get('/me', auth(), (req, res) => res.json({ user: req.user }));

r.put('/preferences', auth(), async (req, res) => {
  const { budget, brands, categories } = req.body || {};
  const list = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim().slice(0, 50)).filter(Boolean).slice(0, 20) : []);
  const b = budget === '' || budget === null || budget === undefined ? null : Number(budget);
  if (b !== null && (!Number.isFinite(b) || b < 0)) return res.status(400).json({ error: 'Budget must be a positive number' });

  const { rows } = await query(
    `update users set pref_budget = $2, pref_brands = $3::text[], pref_categories = $4::text[]
     where id = $1 returning ${USER_COLS}`,
    [req.user.id, b, list(brands), list(categories)]
  );
  res.json({ user: toUser(rows[0]) });
});

export default r;