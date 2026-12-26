import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { CircleAlert, GitCompareArrows, Heart, LogOut, SearchX, Search, ShoppingBag, ShoppingCart, SlidersHorizontal, Sparkles, User, Workflow as WorkflowIcon, X } from 'lucide-react';
import { api, getToken, setToken } from './api';
import { scrollBehavior, useMedia, useToasts } from './lib/hooks';
import ProductCard, { SkeletonGrid } from './components/ProductCard';
import Filters, { DEFAULTS, FilterChips, FilterDrawer } from './components/Filters';
import Assistant from './components/Assistant';
import AuthModal from './components/AuthModal';
import ProductModal from './components/ProductModal';
import CompareView, { COMPARE_MAX, CompareBar } from './components/CompareView';
import CartView from './components/CartView';
import Intro from './components/Intro';
import { Notice, Toasts } from './components/ui';
import Workflow from './pages/Workflow';

const EMPTY_PAGE = { items: [], total: 0, pages: 1 };

// All shop state lives here, above the routes, so moving to /workflow and back keeps it.
export default function App() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const onShopPage = pathname === '/';
  const wide = useMedia('(min-width: 1100px)');
  const hasSidebar = useMedia('(min-width: 800px)');

  const [user, setUser] = useState(null);
  const [view, setView] = useState('shop');
  const [meta, setMeta] = useState(null);
  const [filters, setFiltersState] = useState(DEFAULTS);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(EMPTY_PAGE);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');
  const [reload, setReload] = useState(0); // bump to fetch the catalog again
  const [ai, setAi] = useState(null);
  const [wishlist, setWishlist] = useState([]);
  const [cart, setCart] = useState([]);
  const [compare, setCompare] = useState([]);
  const [detail, setDetail] = useState(null);
  const [showAuth, setShowAuth] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [showAssistant, setShowAssistant] = useState(wide);
  const [focusAssistant, setFocusAssistant] = useState(0);
  const [order, setOrder] = useState(null);
  const [placing, setPlacing] = useState(false);
  const { toasts, notify, dismiss } = useToasts();
  const results = useRef(null);

  useEffect(() => { if (!wide) setShowAssistant(false); }, [wide]);
  useEffect(() => { if (hasSidebar) setShowFilters(false); }, [hasSidebar]);
  useEffect(() => {
    document.title = pathname === '/workflow' ? 'How it works | ShopSmart AI' : 'ShopSmart AI';
    window.scrollTo(0, 0);
  }, [pathname, view]);

  const loadUserData = useCallback(async () => {
    const [w, c] = await Promise.all([api.get('/wishlist'), api.get('/cart')]);
    setWishlist(w.wishlist); setCart(c.cart);
  }, []);

  useEffect(() => {
    if (getToken()) {
      api.get('/auth/me').then(({ user: u }) => { setUser(u); return loadUserData(); }).catch(() => setToken(''));
    }
  }, [loadUserData]);

  useEffect(() => { api.get('/products/meta').then(setMeta).catch((e) => setApiError(e.message)); }, [reload]);

  // Catalog fetch, debounced for the search box. A reply to an outdated request is dropped.
  useEffect(() => {
    let stale = false;
    setLoading(true);
    const t = setTimeout(async () => {
      const qs = new URLSearchParams({ page, limit: 12, sort: filters.sort });
      ['q', 'category', 'subCategory', 'brand', 'maxPrice', 'minRating'].forEach((k) => filters[k] && qs.set(k, filters[k]));
      if (filters.inStock) qs.set('inStock', 'true');
      try {
        const next = await api.get('/products?' + qs);
        if (stale) return;
        setData(next); setApiError('');
      } catch (e) {
        if (stale) return;
        setData(EMPTY_PAGE); setApiError(e.message);
      }
      setLoading(false);
    }, 250);
    return () => { stale = true; clearTimeout(t); };
  }, [filters, page, reload]);

  // Any filter change goes back to page 1 and leaves the AI results.
  const setFilters = (next) => { setAi(null); setPage(1); setFiltersState(next); };
  const clearFilters = () => setFilters((f) => ({ ...DEFAULTS, sort: f.sort }));

  const goTo = (v) => { setView(v); if (!onShopPage) navigate('/'); };
  const goShop = () => goTo('shop');
  const showResults = () => setTimeout(() => results.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }), 60);
  const goToPage = (n) => { setPage(n); showResults(); };
  const openAssistant = () => { goShop(); setShowAssistant(true); setFocusAssistant((n) => n + 1); };

  const needLogin = (fn) => (...a) => { if (!user) { setShowAuth(true); notify('Please log in first', 'error'); return undefined; } return fn(...a); };

  const toggleWish = needLogin(async (p) => {
    try { const r = await api.post(`/wishlist/${p.productId}`); setWishlist(r.wishlist); notify(r.added ? 'Added to wishlist' : 'Removed from wishlist'); } catch (e) { notify(e.message, 'error'); }
  });
  const saveQty = async (p, qty) => {
    try { const { cart: next } = await api.put('/cart', { productId: p.productId, qty }); setCart(next); return next; } catch (e) { notify(e.message, 'error'); return null; }
  };
  const setQty = needLogin(saveQty);
  const qtyIn = (list, p) => list.find((c) => c.product.productId === p.productId)?.qty || 0;
  const addToCart = needLogin(async (p) => {
    const before = qtyIn(cart, p);
    const next = await saveQty(p, before + 1);
    if (!next) return;
    setOrder(null);
    // The server caps the quantity at the stock level and at 10, without reporting an error.
    if (qtyIn(next, p) > before) notify(`${p.name} added to cart`);
    else notify(`You already have the maximum of ${before} in your cart`, 'error');
  });
  const checkout = async () => {
    setPlacing(true);
    try {
      const { order: placed } = await api.post('/orders');
      setOrder(placed); setCart([]); setReload((n) => n + 1); // stock levels have changed
      window.scrollTo(0, 0);
    } catch (e) { notify(e.message, 'error'); }
    setPlacing(false);
  };
  const toggleCompare = (p) => {
    if (compare.some((x) => x.productId === p.productId)) setCompare(compare.filter((x) => x.productId !== p.productId));
    else if (compare.length >= COMPARE_MAX) notify(`You can compare up to ${COMPARE_MAX} products`, 'error');
    else setCompare([...compare, p]);
  };

  const logout = () => {
    setToken(''); setUser(null); setWishlist([]); setCart([]); setOrder(null);
    if (view === 'wishlist' || view === 'cart') setView('shop');
    notify('Logged out');
  };
  const onAuth = async (u) => {
    setUser(u); setShowAuth(false); notify(`Welcome, ${u.name}!`);
    try { await loadUserData(); } catch (e) { notify(e.message, 'error'); }
  };

  const wishIds = new Set(wishlist.map((p) => p.productId));
  const cmpIds = new Set(compare.map((p) => p.productId));
  const cartCount = cart.reduce((s, c) => s + c.qty, 0);
  // Rank by the assistant's own order, so "AI pick #1" is the same product in the chat and the grid.
  const aiRank = (p) => { const i = ai ? ai.recommendations.findIndex((r) => r.productId === p.productId) : -1; return i < 0 ? null : i + 1; };

  const renderGrid = (items, isAi = false) => (
    <div className={'grid' + (isAi ? ' ai-grid' : '')}>
      {items.map((p) => (
        <ProductCard key={p.productId} p={p} reason={isAi ? p.reason : null} rank={isAi ? aiRank(p) : null}
          inWishlist={wishIds.has(p.productId)} inCompare={cmpIds.has(p.productId)}
          onWish={toggleWish} onCompare={toggleCompare} onAdd={addToCart} onOpen={setDetail} />
      ))}
    </div>
  );

  const filterForm = <Filters meta={meta} filters={filters} setFilters={setFilters} />;
  const activeCount = ['q', 'category', 'brand', 'maxPrice', 'minRating', 'inStock'].filter((k) => filters[k]).length;
  const barVisible = onShopPage && compare.length > 0 && view !== 'compare' && view !== 'cart';

  const navButton = (v, Icon, text, count, className = '') => (
    <button type="button" className={`nav-item ${className}`} aria-current={onShopPage && view === v ? 'page' : undefined}
      aria-label={count ? `${text} (${count})` : text} title={text}
      onClick={() => ((v === 'wishlist' || v === 'cart') && !user ? setShowAuth(true) : goTo(v))}>
      <Icon size={20} aria-hidden="true" /><span className="nav-text">{text}</span>{count > 0 && <span className="count">{count}</span>}
    </button>
  );

  const aiBanner = ai && (
    <div className="banner ai">
      <Sparkles size={18} aria-hidden="true" />
      <div className="grow"><strong>AI results:</strong> {ai.interpretedRequirement || 'your request'}
        <div className="small muted">{ai.total} match{ai.total === 1 ? '' : 'es'}{ai.total > ai.matches.length ? `, showing the top ${ai.matches.length}` : ''}, {ai.sortBy && ai.sortBy !== 'relevance' ? `sorted by ${ai.sortBy.replace('_', ' ')}` : 'ranked by relevance'}</div></div>
      <button type="button" className="btn ghost" onClick={() => setAi(null)}>Clear <X size={16} aria-hidden="true" /></button>
    </div>
  );

  const catalog = () => {
    if (apiError) {
      return (
        <Notice error Icon={CircleAlert} title="We couldn’t load the store"
          actions={<button type="button" className="btn primary" onClick={() => { setApiError(''); setReload((n) => n + 1); }}>Try again</button>}>
          {apiError}. If the demo has been idle, the server can take up to a minute to wake up.
        </Notice>
      );
    }
    if (loading) return <SkeletonGrid count={data.items.length || 8} />;
    if (!data.items.length) {
      return (
        <Notice Icon={SearchX} title="No products match your filters"
          actions={<><button type="button" className="btn primary" onClick={clearFilters}>Clear all filters</button><button type="button" className="btn" onClick={openAssistant}>Ask the AI assistant</button></>}>
          Try a different search word or remove a filter.
        </Notice>
      );
    }
    return (
      <>
        {renderGrid(data.items)}
        {data.pages > 1 && (
          <nav className="pager" aria-label="Pages">
            <button type="button" className="btn" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</button>
            <span>Page {page} of {data.pages}</span>
            <button type="button" className="btn" disabled={page >= data.pages} onClick={() => goToPage(page + 1)}>Next</button>
          </nav>
        )}
      </>
    );
  };

  const shopPage = (
    <main id="main" tabIndex={-1}>
      {view === 'shop' && (
        <>
          <Intro onTryAssistant={openAssistant} />
          <div className="shop">
            {hasSidebar && (
              <section className="sidebar panel" aria-label="Filters">
                <div className="row between"><h2>Filters</h2><button type="button" className="link" onClick={clearFilters}>Reset</button></div>
                {filterForm}
              </section>
            )}
            <section ref={results} className="results" aria-label="Products" aria-busy={loading}>
              {!hasSidebar && ai && <button type="button" className="btn filters-btn" onClick={() => setShowFilters(true)}><SlidersHorizontal size={16} aria-hidden="true" /> Filters</button>}
              {ai ? (
                <>
                  {aiBanner}
                  {ai.matches.length ? renderGrid(ai.matches, true) : (
                    <Notice Icon={SearchX} title="No products matched" actions={<><button type="button" className="btn primary" onClick={openAssistant}>Change my request</button><button type="button" className="btn" onClick={() => setAi(null)}>Browse all products</button></>}>
                      Try a higher budget or fewer requirements.
                    </Notice>
                  )}
                </>
              ) : (
                <>
                  <div className="toolbar">
                    {!hasSidebar && <button type="button" className="btn" onClick={() => setShowFilters(true)}><SlidersHorizontal size={16} aria-hidden="true" /> Filters{activeCount > 0 && <span className="count">{activeCount}</span>}</button>}
                    <span className="muted" role="status">{apiError ? '' : loading ? 'Loading products…' : `${data.total} product${data.total === 1 ? '' : 's'}`}</span>
                    <select aria-label="Sort products" value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value }))}>
                      <option value="featured">Sort: Featured</option><option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option><option value="rating_desc">Top rated</option>
                    </select>
                  </div>
                  <FilterChips filters={filters} setFilters={setFilters} />
                  {catalog()}
                </>
              )}
            </section>
          </div>
        </>
      )}

      {view === 'compare' && <><h1>Compare products</h1><CompareView items={compare} onRemove={toggleCompare} onAdd={addToCart} onShop={goShop} /></>}
      {view === 'wishlist' && <><h1>My wishlist</h1>{wishlist.length ? renderGrid(wishlist) : (
        <Notice Icon={Heart} title="Your wishlist is empty" actions={<button type="button" className="btn primary" onClick={goShop}>Browse products</button>}>Use the heart on any product to save it for later.</Notice>)}</>}
      {view === 'cart' && <><h1>Shopping cart</h1><CartView cart={cart} onQty={setQty} onCheckout={checkout} placing={placing} order={order} onShop={goShop} /></>}
    </main>
  );

  return (
    <div className={'app' + (barVisible ? ' has-bar' : '') + (onShopPage && !showAssistant ? ' has-fab' : '') + (onShopPage && showAssistant && wide ? ' ai-beside' : '')}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <Link className="logo" to="/" aria-label="ShopSmart AI, home" onClick={() => { setView('shop'); setAi(null); }}>
          <span className="logo-mark"><ShoppingBag size={18} aria-hidden="true" /></span>ShopSmart <b>AI</b>
        </Link>
        <div className="search" role="search">
          <Search size={18} aria-hidden="true" />
          <input type="search" aria-label="Search products" placeholder="Search products, brands, categories…" value={filters.q}
            onChange={(e) => { goShop(); setFilters((f) => ({ ...f, q: e.target.value })); showResults(); }} />
        </div>
        <nav className="main-nav" aria-label="Main">
          {navButton('shop', ShoppingBag, 'Shop', 0, 'shop-link')}
          <Link className="nav-item" to="/workflow" aria-label="How it works" title="How it works" aria-current={pathname === '/workflow' ? 'page' : undefined}><WorkflowIcon size={20} aria-hidden="true" /><span className="nav-text">How it works</span></Link>
          {navButton('compare', GitCompareArrows, 'Compare', compare.length, 'compare-link')}
          {navButton('wishlist', Heart, 'Wishlist', wishlist.length, 'icon-only')}
          {navButton('cart', ShoppingCart, 'Cart', cartCount, 'icon-only')}
          {user
            ? <button type="button" className="nav-item account" onClick={logout} title="Log out" aria-label={`Log out ${user.name}, ${user.tier} member`}><LogOut size={20} aria-hidden="true" /><span className="nav-text">{user.name.split(' ')[0]} · {user.tier}</span></button>
            : <button type="button" className="nav-item login" aria-label="Log in" onClick={() => setShowAuth(true)}><User size={20} aria-hidden="true" /><span className="nav-text">Log in</span></button>}
        </nav>
      </header>

      <div className={'layout' + (onShopPage && showAssistant && wide ? ' with-ai' : '')}>
        <Routes>
          <Route path="/" element={shopPage} />
          <Route path="/workflow" element={<Workflow onTry={openAssistant} />} />
          <Route path="*" element={(
            <main id="main" tabIndex={-1}><Notice Icon={SearchX} title="Page not found" actions={<Link className="btn primary" to="/">Go to the shop</Link>}>There is nothing at this address.</Notice></main>
          )} />
        </Routes>
        <Assistant open={onShopPage && showAssistant} modal={!wide} focusKey={focusAssistant} lastFilters={ai?.appliedFilters || null}
          onClose={() => setShowAssistant(false)} onNewChat={() => setAi(null)} onOpenProduct={setDetail}
          onShowResults={() => { setShowAssistant(false); showResults(); }}
          onResult={(r) => { setAi(r); setView('shop'); if (wide) showResults(); }} />
      </div>

      <footer className="footer">
        <span>ShopSmart AI. Demo project: payment and delivery are simulated.</span>
        <span className="footer-links"><Link to="/workflow">How it works</Link><a href="/photo-credits.txt">Photo credits</a></span>
      </footer>

      <button type="button" className="fab btn primary" hidden={!onShopPage || showAssistant} aria-controls="assistant" aria-expanded={false} onClick={() => { setShowAssistant(true); setFocusAssistant((n) => n + 1); }}>
        <Sparkles size={18} aria-hidden="true" /> Ask AI
      </button>
      {barVisible && <CompareBar items={compare} onRemove={toggleCompare} onClear={() => setCompare([])} onOpen={() => goTo('compare')} />}

      {showFilters && (
        <FilterDrawer onClose={() => setShowFilters(false)} onReset={clearFilters} resultLabel={loading ? 'Show products' : `Show ${data.total} product${data.total === 1 ? '' : 's'}`}>{filterForm}</FilterDrawer>
      )}
      {detail && <ProductModal p={detail} onClose={() => setDetail(null)} onAdd={addToCart} onWish={toggleWish} inWishlist={wishIds.has(detail.productId)} />}
      {showAuth && <AuthModal onClose={() => setShowAuth(false)} onAuth={onAuth} />}
      <Toasts toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
