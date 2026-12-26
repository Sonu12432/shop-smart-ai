import { useState } from 'react';
import { Heart, ShoppingCart, Sparkles, Star } from 'lucide-react';
import { money } from '../api';
import { IMAGES } from '../productImages';

const TINTS = { Electronics: 'indigo', Fashion: 'rose', 'Home Appliances': 'sky', Books: 'amber', Healthcare: 'green', Groceries: 'lime' };

export const photosOf = (p) => IMAGES[p.productId] || [];
export const specValue = (v) => (typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v ?? '—'));
export const stockLabel = (p) => (p.stock <= 0 ? ['Out of stock', 'out'] : p.stock <= 10 ? [`Only ${p.stock} left`, 'low'] : ['In stock', 'in']);

/** First photo of a product, or its emoji when there is no photo or it fails to load. */
export function Thumb({ p, src = photosOf(p)[0], alt = '', big = false }) {
  const [failed, setFailed] = useState(null);
  const usePhoto = src && failed !== src;
  return (
    <div className={`thumb${big ? ' big' : ''} ${usePhoto ? 'photo' : `tint-${TINTS[p.category] || 'indigo'}`}`}>
      {usePhoto
        ? <img src={src} alt={alt} loading="lazy" onError={() => setFailed(src)} />
        : <span aria-hidden="true">{p.emoji}</span>}
    </div>
  );
}

export function Rating({ p }) {
  return (
    <span className="rating">
      <Star size={14} fill="currentColor" aria-hidden="true" />
      <span className="sr-only">Rated </span>{p.rating}<span className="sr-only"> out of 5,</span>
      <span className="muted small">({p.reviews.toLocaleString()}<span className="sr-only"> reviews</span>)</span>
    </span>
  );
}

export default function ProductCard({ p, reason, rank, inWishlist, inCompare, onWish, onCompare, onAdd, onOpen }) {
  const [label, kind] = stockLabel(p);
  return (
    <article className={'card' + (reason ? ' picked' : '')}>
      <Thumb p={p} />
      {rank && <span className="rank"><Sparkles size={12} aria-hidden="true" /> AI pick #{rank}</span>}
      <button type="button" className={'icon-btn heart' + (inWishlist ? ' on' : '')} aria-pressed={inWishlist}
        aria-label={`${p.name}: wishlist`} title={inWishlist ? 'Remove from wishlist' : 'Add to wishlist'} onClick={() => onWish(p)}>
        <Heart size={18} fill={inWishlist ? 'currentColor' : 'none'} />
      </button>
      <div className="card-body">
        {/* The button's ::after covers the card, so the whole card opens the product with one tab stop. */}
        <h3><button type="button" className="card-open" aria-haspopup="dialog" onClick={() => onOpen(p)}>{p.name}</button></h3>
        <div className="muted small card-meta">{p.brand} · {p.subCategory}</div>
        <div className="price">{money(p.price)}</div>
        <Rating p={p} />
        <div><span className={`badge ${kind}`}>{label}</span></div>
        {reason && <p className="reason"><Sparkles size={14} aria-hidden="true" /><span>{reason}</span></p>}
      </div>
      <div className="card-actions">
        <button type="button" className="btn primary" disabled={p.stock <= 0} aria-label={`Add ${p.name} to cart`} onClick={() => onAdd(p)}>
          <ShoppingCart size={16} aria-hidden="true" /> Add to cart
        </button>
        <label className="check"><input type="checkbox" checked={inCompare} aria-label={`Compare ${p.name}`} onChange={() => onCompare(p)} /> Compare</label>
      </div>
    </article>
  );
}

export function SkeletonGrid({ count = 8 }) {
  return (
    <div className="grid" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card skeleton">
          <div className="thumb" />
          <div className="card-body"><i style={{ width: '85%' }} /><i style={{ width: '55%' }} /><i style={{ width: '35%', height: 20 }} /><i style={{ width: '45%' }} /></div>
          <div className="card-actions"><i style={{ height: 44 }} /></div>
        </div>
      ))}
    </div>
  );
}
