import { useRef } from 'react';
import { X } from 'lucide-react';
import { useDialog } from '../lib/hooks';

export const DEFAULTS = { q: '', category: '', subCategory: '', brand: '', maxPrice: '', minRating: '', inStock: false, sort: 'featured' };

export default function Filters({ meta, filters, setFilters }) {
  if (!meta) return <div className="filters skeleton" aria-hidden="true">{[70, 90, 80, 85, 60, 90].map((w, i) => <i key={i} style={{ width: `${w}%`, height: 18 }} />)}</div>;
  const set = (patch) => setFilters((f) => ({ ...f, ...patch }));
  const top = Math.ceil(meta.priceMax / 100) * 100;
  const Item = ({ on, onClick, name, count }) => (
    <button type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={onClick}>
      {name}{count != null && <span className="muted small">{count}</span>}
    </button>
  );
  return (
    <div className="filters">
      <h3>Category</h3>
      <ul className="tree">
        <li>{Item({ on: !filters.category, name: 'All categories', onClick: () => set({ category: '', subCategory: '' }) })}</li>
        {meta.categories.map((c) => (
          <li key={c.name}>
            {Item({ on: filters.category === c.name && !filters.subCategory, name: c.name, count: c.count, onClick: () => set({ category: c.name, subCategory: '' }) })}
            {filters.category === c.name && (
              <ul>{c.subs.map((s) => (
                <li key={s.name}>{Item({ on: filters.subCategory === s.name, name: s.name, count: s.count, onClick: () => set({ subCategory: s.name }) })}</li>
              ))}</ul>
            )}
          </li>
        ))}
      </ul>

      <label className="field">
        <span className="row between"><span>Max price</span><output>{filters.maxPrice ? `$${filters.maxPrice}` : 'Any'}</output></span>
        <input type="range" min={10} max={top} step={10} value={filters.maxPrice || top} aria-valuetext={filters.maxPrice ? `$${filters.maxPrice}` : 'Any price'}
          onChange={(e) => set({ maxPrice: Number(e.target.value) >= top ? '' : e.target.value })} />
      </label>
      <label className="field">Brand
        <select value={filters.brand} onChange={(e) => set({ brand: e.target.value })}>
          <option value="">All brands</option>
          {meta.brands.map((b) => <option key={b}>{b}</option>)}
        </select>
      </label>
      <label className="field">Minimum rating
        <select value={filters.minRating} onChange={(e) => set({ minRating: e.target.value })}>
          <option value="">Any</option><option value="4">4 stars and up</option><option value="4.5">4.5 stars and up</option>
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={filters.inStock} onChange={(e) => set({ inStock: e.target.checked })} /> In stock only</label>
    </div>
  );
}

/** Slide-in version for narrow screens. */
export function FilterDrawer({ onClose, onReset, resultLabel, children }) {
  const ref = useRef(null);
  useDialog(ref, true, onClose);
  return (
    <div className="overlay side" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="drawer" role="dialog" aria-modal="true" aria-label="Filters" tabIndex={-1}>
        <div className="drawer-head"><h2>Filters</h2><button type="button" className="icon-btn" aria-label="Close filters" onClick={onClose}><X size={20} /></button></div>
        <div className="drawer-body">{children}</div>
        <div className="drawer-foot">
          <button type="button" className="btn" onClick={onReset}>Clear all</button>
          <button type="button" className="btn primary grow" onClick={onClose}>{resultLabel}</button>
        </div>
      </div>
    </div>
  );
}

/** Active filters as chips; each one removes itself. */
export function FilterChips({ filters, setFilters }) {
  const chips = [
    filters.q.trim() && { text: `Search: ${filters.q.trim()}`, off: { q: '' } },
    filters.category && { text: filters.category, off: { category: '', subCategory: '' } },
    filters.subCategory && { text: filters.subCategory, off: { subCategory: '' } },
    filters.brand && { text: filters.brand, off: { brand: '' } },
    filters.maxPrice && { text: `Up to $${filters.maxPrice}`, off: { maxPrice: '' } },
    filters.minRating && { text: `${filters.minRating} stars and up`, off: { minRating: '' } },
    filters.inStock && { text: 'In stock only', off: { inStock: false } },
  ].filter(Boolean);
  if (!chips.length) return null;
  return (
    <div className="filter-chips" role="group" aria-label="Active filters">
      {chips.map((c) => (
        <button key={c.text} type="button" className="filter-chip" aria-label={`Remove filter ${c.text}`} onClick={() => setFilters((f) => ({ ...f, ...c.off }))}>
          {c.text} <X size={14} aria-hidden="true" />
        </button>
      ))}
      <button type="button" className="link" onClick={() => setFilters((f) => ({ ...DEFAULTS, sort: f.sort }))}>Clear all</button>
    </div>
  );
}
