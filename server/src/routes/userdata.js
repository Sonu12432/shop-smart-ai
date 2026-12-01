import { Router } from 'express';
import { randomInt } from 'node:crypto';
import { query, withTransaction } from '../db.js';
import { PRODUCT_COLS } from '../lib/productColumns.js';
import { auth } from './auth.js';

const r = Router();
// Applied per route, NOT with r.use(): this router is mounted at '/api', so r.use(auth()) would
// also demand a login for every other /api/... route mounted after it (e.g. the guest-friendly AI).
const needLogin = auth();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Wishlist
// ---------------------------------------------------------------------------
const wishlistOf = async (userId) =>
  (await query(
    `select ${PRODUCT_COLS} from wishlist_items w join products using (product_id)
     where w.user_id = $1 order by w.added_at, product_id`,
    [userId]
  )).rows;

r.get('/wishlist', needLogin, async (req, res) => res.json({ wishlist: await wishlistOf(req.user.id) }));

// Toggle: remove if present, otherwise add.
r.post('/wishlist/:id', needLogin, async (req, res) => {
  const removed = await query('delete from wishlist_items where user_id = $1 and product_id = $2', [req.user.id, req.params.id]);
  let added = false;
  if (!removed.rowCount) {
    try {
      await query('insert into wishlist_items (user_id, product_id) values ($1, $2) on conflict do nothing', [req.user.id, req.params.id]);
      added = true;
    } catch (err) {
      if (err.code === '23503') return res.status(404).json({ error: 'Product not found' }); // foreign key: no such product
      throw err;
    }
  }
  res.json({ wishlist: await wishlistOf(req.user.id), added });
});

// ---------------------------------------------------------------------------
// Cart  (shape: [{ product, qty }])
// ---------------------------------------------------------------------------
const cartOf = async (userId) => {
  const { rows } = await query(
    `select c.qty, ${PRODUCT_COLS} from cart_items c join products using (product_id)
     where c.user_id = $1 order by c.added_at, product_id`,
    [userId]
  );
  return rows.map(({ qty, ...product }) => ({ product, qty }));
};

r.get('/cart', needLogin, async (req, res) => res.json({ cart: await cartOf(req.user.id) }));

// Sets the quantity of one product (not "add one"). qty 0 removes it.
r.put('/cart', needLogin, async (req, res) => {
  const { productId, qty } = req.body || {};
  const { rows } = await query('select stock from products where product_id = $1', [String(productId ?? '')]);
  if (!rows.length) return res.status(404).json({ error: 'Product not found' });

  const wanted = Math.floor(Number(qty));                 // 2.7 -> 2, "abc" -> NaN
  const stock = rows[0].stock;
  if (wanted > 0 && stock <= 0) return res.status(400).json({ error: 'This item is out of stock' });
  const q = Number.isFinite(wanted) ? Math.max(0, Math.min(wanted, stock, 10)) : 0; // never more than stock or 10

  if (q === 0) {
    // Removing is always allowed, even if the item has since sold out.
    await query('delete from cart_items where user_id = $1 and product_id = $2', [req.user.id, productId]);
  } else {
    await query(
      `insert into cart_items (user_id, product_id, qty) values ($1, $2, $3)
       on conflict (user_id, product_id) do update set qty = excluded.qty`,
      [req.user.id, productId, q]
    );
  }
  res.json({ cart: await cartOf(req.user.id) });
});

// ---------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------
const ETA = { Basic: '5-7 days', Prime: '2 days', Premium: 'Next day' };
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid misreading
const newOrderId = () => 'SS-' + Array.from({ length: 6 }, () => ID_CHARS[randomInt(ID_CHARS.length)]).join('');

// `where` below is always a constant written in this file, never user input.
const fetchOrders = async (db, where, params) =>
  (await db.query(
    `select o.order_id as "orderId", o.total, o.status, o.eta, o.created_at as "createdAt",
       coalesce((select json_agg(json_build_object('productId', i.product_id, 'name', i.name, 'price', i.price, 'qty', i.qty) order by i.id)
                 from order_items i where i.order_id = o.order_id), '[]'::json) as items,
       coalesce((select json_agg(json_build_object('status', e.status, 'at', e.at) order by e.at, e.id)
                 from order_events e where e.order_id = o.order_id), '[]'::json) as events
     from orders o where ${where} order by o.created_at desc, o.order_id`,
    params
  )).rows;

// Simulated checkout (payment is out of scope). Everything below is ONE transaction:
// either the whole order happens (stock reduced, order saved, cart emptied) or none of it does.
r.post('/orders', needLogin, async (req, res) => {
  try {
    const order = await withTransaction(async (db) => {
      // Lock this user's cart rows. If the user double-clicks "Place order", the second request waits
      // here, then finds the cart already emptied by the first and gets "cart is empty".
      const { rows: cart } = await db.query(
        'select product_id, qty from cart_items where user_id = $1 order by product_id for update',
        [req.user.id]
      );
      if (!cart.length) throw new HttpError(400, 'Your cart is empty');

      // Reduce stock with a conditional UPDATE: it only succeeds while enough stock remains, and the
      // row lock makes concurrent buyers take turns, so the last unit can only be sold once.
      // Cart rows are sorted by product_id so every checkout locks products in the same order
      // (different orders could deadlock two buyers who each hold what the other needs).
      const lines = [];
      for (const { product_id, qty } of cart) {
        const { rows } = await db.query(
          'update products set stock = stock - $2 where product_id = $1 and stock >= $2 returning name, price',
          [product_id, qty]
        );
        if (!rows.length) {
          const { rows: [p] } = await db.query('select name, stock from products where product_id = $1', [product_id]);
          throw new HttpError(409, !p ? 'An item in your cart is no longer available'
            : p.stock > 0 ? `Only ${p.stock} left of "${p.name}"` : `"${p.name}" just sold out`);
        }
        lines.push({ productId: product_id, name: rows[0].name, price: rows[0].price, qty }); // price = snapshot at purchase
      }

      const total = Math.round(lines.reduce((s, l) => s + l.price * l.qty, 0) * 100) / 100;
      let orderId = null;
      for (let i = 0; i < 5 && !orderId; i++) {
        const id = newOrderId();
        // ON CONFLICT DO NOTHING: a plain failing INSERT would poison the whole transaction.
        const ins = await db.query(
          'insert into orders (order_id, user_id, total, eta) values ($1, $2, $3, $4) on conflict (order_id) do nothing',
          [id, req.user.id, total, ETA[req.user.tier] ?? ETA.Basic]
        );
        if (ins.rowCount) orderId = id;
      }
      if (!orderId) throw new Error('Could not generate a unique order id');

      await db.query(
        `insert into order_items (order_id, product_id, name, price, qty)
         select $1::text, * from unnest($2::text[], $3::text[], $4::numeric[], $5::int[])`,
        [orderId, lines.map((l) => l.productId), lines.map((l) => l.name), lines.map((l) => l.price), lines.map((l) => l.qty)]
      );
      const now = Date.now();
      const events = [['ORDER_PLACED', 0], ['PACKED (mock)', 3600e3], ['OUT_FOR_DELIVERY (mock)', 86400e3]];
      await db.query(
        'insert into order_events (order_id, status, at) select $1::text, * from unnest($2::text[], $3::timestamptz[])',
        [orderId, events.map((e) => e[0]), events.map((e) => new Date(now + e[1]).toISOString())]
      );
      await db.query('delete from cart_items where user_id = $1', [req.user.id]);

      return (await fetchOrders(db, 'o.order_id = $1', [orderId]))[0];
    });
    res.json({ order });
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
});

r.get('/orders', needLogin, async (req, res) => res.json({ orders: await fetchOrders({ query }, 'o.user_id = $1', [req.user.id]) }));

export default r;