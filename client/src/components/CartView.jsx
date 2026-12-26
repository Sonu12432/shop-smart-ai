import { CircleCheck, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { money } from '../api';
import { Thumb } from './ProductCard';
import { Notice } from './ui';

const MAX_QTY = 10; // same limit as the server
const eventLabel = (s) => { const t = s.replaceAll('_', ' ').toLowerCase(); return t[0].toUpperCase() + t.slice(1); };

export default function CartView({ cart, onQty, onCheckout, placing, order, onShop }) {
  const total = cart.reduce((s, c) => s + c.product.price * c.qty, 0);
  return (
    <>
      {order && (
        <div className="order-placed" role="status">
          <CircleCheck size={22} aria-hidden="true" />
          <div>
            <h3>Order {order.orderId} placed (simulated)</h3>
            <p>Total {money(order.total)} · Estimated delivery: {order.eta}</p>
            <p className="small">{order.events.map((e) => eventLabel(e.status)).join(' → ')}</p>
          </div>
        </div>
      )}
      {!cart.length ? (
        <Notice Icon={ShoppingCart} title="Your cart is empty" actions={<button type="button" className="btn primary" onClick={onShop}>Browse products</button>}>
          Products you add will show up here.
        </Notice>
      ) : (
        <div className="panel cart">
          {cart.map(({ product: p, qty }) => (
            <div key={p.productId} className="cart-row">
              <Thumb p={p} />
              <div className="cart-name"><strong>{p.name}</strong><div className="muted small">{p.brand} · {money(p.price)} each</div></div>
              <div className="qty" role="group" aria-label={`Quantity of ${p.name}`}>
                <button type="button" className="icon-btn" aria-label="One less" onClick={() => onQty(p, qty - 1)}><Minus size={16} /></button>
                <span aria-live="polite">{qty}</span>
                <button type="button" className="icon-btn" aria-label="One more" disabled={qty >= Math.min(p.stock, MAX_QTY)} onClick={() => onQty(p, qty + 1)}><Plus size={16} /></button>
              </div>
              <strong className="line">{money(p.price * qty)}</strong>
              <button type="button" className="icon-btn" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => onQty(p, 0)}><Trash2 size={18} /></button>
            </div>
          ))}
          <div className="row between total"><span>Total</span><strong>{money(total)}</strong></div>
          <button type="button" className="btn primary wide" disabled={placing} onClick={onCheckout}>{placing ? 'Placing order…' : 'Place order (simulated payment)'}</button>
        </div>
      )}
    </>
  );
}
