import { Check, GitCompareArrows, Star, X } from 'lucide-react';
import { money } from '../api';
import { Thumb, specValue } from './ProductCard';
import { Notice } from './ui';

export const COMPARE_MAX = 4;

export default function CompareView({ items, onRemove, onAdd, onShop }) {
  if (items.length < 2) {
    return (
      <Notice Icon={GitCompareArrows} title={items.length ? 'Pick one more product' : 'Nothing to compare yet'}
        actions={<button type="button" className="btn primary" onClick={onShop}>Browse products</button>}>
        Tick “Compare” on 2 to {COMPARE_MAX} products to see them side by side.
      </Notice>
    );
  }
  const specKeys = [...new Set(items.flatMap((p) => Object.keys(p.specs || {})))];
  const lowest = Math.min(...items.map((p) => p.price));
  const top = Math.max(...items.map((p) => p.rating));
  const best = (text) => <><Check size={14} aria-hidden="true" /> <span className="sr-only">{text}: </span></>;
  return (
    <div className="panel table-wrap" tabIndex={0} role="region" aria-label="Product comparison table">
      <table className="compare">
        <thead><tr><td />{items.map((p) => (
          <th key={p.productId} scope="col"><Thumb p={p} /><div>{p.name}</div>
            <button type="button" className="link" aria-label={`Remove ${p.name}`} onClick={() => onRemove(p)}>Remove</button></th>))}</tr></thead>
        <tbody>
          <tr><th scope="row">Price</th>{items.map((p) => <td key={p.productId} className={p.price === lowest ? 'win' : ''}>{p.price === lowest && best('Lowest')}{money(p.price)}</td>)}</tr>
          <tr><th scope="row">Rating</th>{items.map((p) => <td key={p.productId} className={p.rating === top ? 'win' : ''}>{p.rating === top && best('Highest')}{p.rating} <Star size={13} fill="currentColor" aria-hidden="true" /></td>)}</tr>
          <tr><th scope="row">Brand</th>{items.map((p) => <td key={p.productId}>{p.brand}</td>)}</tr>
          <tr><th scope="row">Availability</th>{items.map((p) => <td key={p.productId}>{p.stock > 0 ? 'In stock' : 'Out of stock'}</td>)}</tr>
          {specKeys.map((k) => <tr key={k}><th scope="row">{k.replace(/([A-Z]+)/g, ' $1')}</th>{items.map((p) => <td key={p.productId}>{specValue(p.specs?.[k])}</td>)}</tr>)}
          <tr><td />{items.map((p) => <td key={p.productId}><button type="button" className="btn primary" disabled={p.stock <= 0} aria-label={`Add ${p.name} to cart`} onClick={() => onAdd(p)}>Add to cart</button></td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}

/** Sticks to the bottom while at least one product is ticked. */
export function CompareBar({ items, onRemove, onClear, onOpen }) {
  return (
    <div className="compare-bar" role="region" aria-label="Products to compare">
      <ul>
        {items.map((p) => (
          <li key={p.productId}><Thumb p={p} /><span className="name">{p.name}</span>
            <button type="button" className="icon-btn" aria-label={`Remove ${p.name} from comparison`} onClick={() => onRemove(p)}><X size={16} /></button></li>
        ))}
      </ul>
      <span className="muted small count">{items.length} of {COMPARE_MAX}{items.length < 2 && ' · tick one more'}</span>
      <button type="button" className="btn ghost" onClick={onClear}>Clear</button>
      <button type="button" className="btn primary" disabled={items.length < 2} onClick={onOpen}>Compare</button>
    </div>
  );
}
