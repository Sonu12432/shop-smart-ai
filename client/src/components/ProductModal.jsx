import { useState } from 'react';
import { Heart, ShoppingCart } from 'lucide-react';
import { money } from '../api';
import { Modal } from './ui';
import { Rating, Thumb, photosOf, specValue, stockLabel } from './ProductCard';

const nice = (k) => k.replace(/([A-Z])/g, ' $1').replace(/G B$/, 'GB').replace(/^./, (c) => c.toUpperCase());

function Gallery({ p }) {
  const photos = photosOf(p);
  const [at, setAt] = useState(0);
  return (
    <div className="gallery">
      <Thumb p={p} big src={photos[at]} alt={photos.length ? `${p.name}, photo ${at + 1} of ${photos.length}` : ''} />
      {photos.length > 1 && (
        <div className="gallery-thumbs">
          {photos.map((src, i) => (
            <button key={src} type="button" aria-label={`Show photo ${i + 1}`} aria-pressed={i === at} onClick={() => setAt(i)}>
              <Thumb p={p} src={src} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ProductModal({ p, onClose, onAdd, onWish, inWishlist }) {
  const [label, kind] = stockLabel(p);
  return (
    <Modal label={p.name} onClose={onClose}>
      <div className="detail">
        <Gallery key={p.productId} p={p} />
        <div className="detail-info">
          <div className="muted small">{p.category} › {p.subCategory} · {p.brand} · ID {p.productId}</div>
          <h2>{p.name}</h2>
          <p className="price big-price">{money(p.price)}</p>
          <div className="row gap"><Rating p={p} /><span className={`badge ${kind}`}>{label}</span></div>
          <p>{p.description}</p>
          <div className="row gap wrap">
            <button type="button" className="btn primary" disabled={p.stock <= 0} onClick={() => onAdd(p)}><ShoppingCart size={16} aria-hidden="true" /> Add to cart</button>
            <button type="button" className="btn" aria-pressed={inWishlist} onClick={() => onWish(p)}>
              <Heart size={16} fill={inWishlist ? 'currentColor' : 'none'} aria-hidden="true" /> {inWishlist ? 'In wishlist' : 'Add to wishlist'}
            </button>
          </div>
          <table className="specs"><tbody>
            {Object.entries(p.specs || {}).map(([k, v]) => <tr key={k}><th scope="row">{nice(k)}</th><td>{specValue(v)}</td></tr>)}
          </tbody></table>
          {p.tags?.length > 0 && <div className="tag-row">{p.tags.map((t) => <span key={t} className="tag">{t}</span>)}</div>}
        </div>
      </div>
    </Modal>
  );
}
