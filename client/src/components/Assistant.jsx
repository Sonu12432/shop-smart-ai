import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CircleAlert, FileText, MessageSquarePlus, Search, SendHorizontal, Sparkles, X } from 'lucide-react';
import { api, money } from '../api';
import { useDialog } from '../lib/hooks';
import { Tabs } from './ui';
import { Thumb } from './ProductCard';

const MODES = {
  shop: {
    text: 'Find products', Icon: Search, placeholder: 'e.g. gaming laptop under $1000 with 16GB RAM',
    hint: 'Tell me what you need and I’ll filter and rank the catalog for you.',
    examples: ['Suggest a laptop under $1000 for Java development and AI projects', 'Cheapest wireless noise cancelling headphones', 'Best rated running shoes under $100'],
    stages: ['Understanding your request…', 'Searching the catalog…', 'Choosing the best matches…'],
  },
  policy: {
    text: 'Policy Q&A', Icon: FileText, placeholder: 'Ask a policy question…',
    hint: 'Ask about returns, refunds, shipping, warranty or membership. Answers come only from the store’s policy documents.',
    examples: ['Can I return an opened laptop?', 'What is the refund timeline?', 'Does Prime membership include free delivery?', 'Can I cancel my order after shipment?'],
    stages: ['Reading your question…', 'Searching the policy documents…', 'Writing an answer…'],
  },
};
const FOLLOW_UPS = ['Cheapest first', 'Best rated first'];

/**
 * Always mounted, only hidden when closed, so the conversation survives closing the panel and
 * moving between pages. `modal` = shown on top of the page (narrow screens) instead of beside it.
 */
export default function Assistant({ open, modal, focusKey, lastFilters, onClose, onResult, onNewChat, onShowResults, onOpenProduct }) {
  const [mode, setMode] = useState('shop');
  const [msgs, setMsgs] = useState({ shop: [], policy: [] });
  const [text, setText] = useState('');
  const [busyMode, setBusyMode] = useState(null);
  const chat = useRef({ shop: 0, policy: 0 }); // goes up on "New chat", so a late reply to an old chat is ignored
  const panel = useRef(null);
  const body = useRef(null);
  const input = useRef(null);
  const busy = busyMode !== null;

  useDialog(panel, open && modal, onClose);
  useEffect(() => { if (focusKey && !modal) input.current?.focus(); }, [focusKey, modal]);
  useEffect(() => { if (body.current && msgs[mode].length) body.current.scrollTop = body.current.scrollHeight; }, [msgs, mode, busyMode, open]);

  const push = (m, item) => setMsgs((s) => ({ ...s, [m]: [...s[m], item] }));

  const send = async (q) => {
    const message = (q ?? text).trim();
    if (!message || busy) return;
    const thisChat = chat.current[mode];
    const current = () => chat.current[mode] === thisChat;
    setText('');
    push(mode, { role: 'user', text: message });
    setBusyMode(mode);
    try {
      if (mode === 'shop') {
        const history = msgs.shop.slice(-4).map((m) => ({ role: m.role, text: m.text || m.data?.summary }));
        const data = await api.post('/ai/shop', { message, history, lastFilters });
        if (!current()) return;
        push('shop', { role: 'ai', data });
        if (data.matches?.length || !data.clarifyingQuestion) onResult(data);
      } else {
        const data = await api.post('/ai/ask', { question: message });
        if (!current()) return;
        push('policy', { role: 'ai', policy: data });
      }
    } catch (e) {
      if (!current()) return;
      push(mode, { role: 'ai', error: e.message, retry: message });
    }
    setBusyMode(null);
  };

  const newChat = () => {
    chat.current[mode] += 1;
    setMsgs((s) => ({ ...s, [mode]: [] }));
    if (busyMode === mode) setBusyMode(null);
    setText('');
    if (mode === 'shop') onNewChat();
    input.current?.focus();
  };

  const list = msgs[mode];
  const { hint, examples, placeholder, stages } = MODES[mode];
  const lastIsResult = mode === 'shop' && !busy && list.at(-1)?.data?.matches?.length > 0;

  return (
    <>
      {open && modal && <div className="overlay ai-overlay" onMouseDown={onClose} />}
      <aside ref={panel} id="assistant" className="assistant" hidden={!open} aria-label="AI assistant" tabIndex={-1} {...(modal ? { role: 'dialog', 'aria-modal': true } : {})}>
        <div className="a-head">
          <span className="logo-mark"><Sparkles size={18} aria-hidden="true" /></span>
          <div className="grow"><h2>AI assistant</h2><div className="small muted">Powered by Gemini</div></div>
          {list.length > 0 && <button type="button" className="btn ghost" onClick={newChat}><MessageSquarePlus size={16} aria-hidden="true" /> New chat</button>}
          <button type="button" className="icon-btn" aria-label="Close assistant" onClick={onClose}><X size={20} /></button>
        </div>
        <Tabs id="ai" label="Assistant mode" value={mode} onChange={setMode} tabs={Object.entries(MODES).map(([value, m]) => ({ value, text: m.text, Icon: m.Icon }))} />

        <div className="a-body" ref={body} role="tabpanel" id="ai-panel" aria-labelledby={`ai-tab-${mode}`} tabIndex={0}>
          {!list.length && (
            <div className="hint">
              <p>{hint}</p>
              {examples.map((e) => <button key={e} type="button" className="prompt" onClick={() => send(e)} disabled={busy}><span>{e}</span><ArrowRight size={16} aria-hidden="true" /></button>)}
            </div>
          )}
          <div className="log" role="log">
            {list.map((m, i) => m.role === 'user'
              ? <div key={i} className="bubble user"><span className="sr-only">You: </span>{m.text}</div>
              : <div key={i} className="bubble ai">
                  {m.error && <><p className="error"><CircleAlert size={16} aria-hidden="true" /> {m.error}</p>
                    <button type="button" className="btn" disabled={busy} onClick={() => send(m.retry)}>Try again</button></>}
                  {m.data && <ShopReply d={m.data} modal={modal} latest={i === list.length - 1} onOpenProduct={onOpenProduct} onShowResults={onShowResults} />}
                  {m.policy && <PolicyReply d={m.policy} />}
                </div>)}
          </div>
          {busyMode === mode && <Thinking key={mode + list.length} stages={stages} />}
          {lastIsResult && <div className="follow-ups">{FOLLOW_UPS.map((f) => <button key={f} type="button" className="filter-chip" onClick={() => send(f)}>{f}</button>)}</div>}
        </div>

        <form className="a-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input ref={input} aria-label={mode === 'shop' ? 'Describe what you need' : 'Your policy question'} maxLength={mode === 'shop' ? 500 : 400}
            value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} />
          <button className="btn primary square" aria-label="Send" disabled={busy || !text.trim()}><SendHorizontal size={18} /></button>
        </form>
      </aside>
    </>
  );
}

/** The API answers in one go, so the stages are timed: they show the usual order of work, not live progress. */
function Thinking({ stages }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = [setTimeout(() => setStep(1), 1200), setTimeout(() => setStep(2), 3000), setTimeout(() => setStep(3), 11000)];
    return () => timers.forEach(clearTimeout);
  }, []);
  return (
    <div className="bubble ai thinking" role="status">
      <span className="dots" aria-hidden="true"><i /><i /><i /></span>
      {step < 3 ? stages[step] : 'Still working. This can take up to 30 seconds when Gemini is busy.'}
    </div>
  );
}

function ShopReply({ d, modal, latest, onOpenProduct, onShowResults }) {
  const f = d.appliedFilters || {};
  const chips = [f.subCategory || f.category, d.budget && `≤ ${money(d.budget)}`, f.minRamGB && `${f.minRamGB}GB+ RAM`, f.minStorageGB && `${f.minStorageGB}GB+ storage`, ...(f.brands || []), ...(f.tags || []), d.sortBy && d.sortBy !== 'relevance' && `sort: ${d.sortBy.replace('_', ' ')}`].filter(Boolean);
  return (
    <>
      <p>{d.summary}</p>
      {!d.clarifyingQuestion && chips.length > 0 && <div className="tag-row">{chips.map((c) => <span key={c} className="tag">{c}</span>)}</div>}
      {d.recommendations?.slice(0, 3).map((r) => {
        const product = d.matches.find((p) => p.productId === r.productId);
        return (
          <button key={r.productId} type="button" className="rec" aria-haspopup="dialog" onClick={() => onOpenProduct(product)}>
            <Thumb p={product} />
            <span className="rec-text">
              <span className="rec-top"><strong>{r.productName}</strong><strong>{money(r.price)}</strong></span>
              <span className="small">{r.reason}</span>
            </span>
          </button>
        );
      })}
      {d.matches?.length > 0 && (modal && latest
        ? <button type="button" className="btn wide" onClick={onShowResults}>View {d.total === 1 ? 'the match' : d.total > d.matches.length ? `the top ${d.matches.length} of ${d.total} matches` : `all ${d.total} matches`}</button>
        : <p className="small muted">{d.total === 1 ? '1 match' : `${d.total} matches`} in the catalog.</p>)}
      {d.engine !== 'gemini' && <p className="small muted">Offline mode ({d.engine}): Gemini was not available for every step.</p>}
    </>
  );
}

function PolicyReply({ d }) {
  return (
    <>
      <p>{d.answer}</p>
      <div className="tag-row"><span className={`badge conf-${d.confidence}`}>{d.confidence.toLowerCase()} confidence</span>{d.followUpRequired && <span className="badge low">Follow-up needed</span>}</div>
      {d.sources?.length > 0 && <ul className="sources" aria-label="Sources">{d.sources.map((s, i) => <li key={i}><FileText size={14} aria-hidden="true" /> <span>{s.document} › {s.section} (v{s.version})</span></li>)}</ul>}
    </>
  );
}
