import { useRef } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { useDialog } from '../lib/hooks';

/** Centred modal window (product details, login). */
export function Modal({ label, onClose, className = '', children }) {
  const ref = useRef(null);
  useDialog(ref, true, onClose);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        <button type="button" className="icon-btn modal-close" aria-label="Close" onClick={onClose}><X size={20} /></button>
        {children}
      </div>
    </div>
  );
}

/** Tab strip with arrow-key support. Panels use id={`${id}-panel`}. */
export function Tabs({ id, label, tabs, value, onChange }) {
  const refs = useRef({});
  const onKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.value === value);
    const next = tabs[(i + step + tabs.length) % tabs.length].value;
    onChange(next);
    refs.current[next]?.focus();
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map(({ value: v, text, Icon }) => (
        <button key={v} type="button" role="tab" id={`${id}-tab-${v}`} aria-controls={`${id}-panel`} aria-selected={v === value}
          tabIndex={v === value ? 0 : -1} ref={(el) => { refs.current[v] = el; }} onClick={() => onChange(v)}>
          <Icon size={16} aria-hidden="true" /> {text}
        </button>
      ))}
    </div>
  );
}

/** Empty and error states: what happened, and what to do next. */
export function Notice({ Icon, title, children, actions, error }) {
  return (
    <div className={'notice' + (error ? ' error-notice' : '')} role={error ? 'alert' : undefined}>
      <span className="notice-icon"><Icon size={24} aria-hidden="true" /></span>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {actions && <div className="notice-actions">{actions}</div>}
    </div>
  );
}

export function Toasts({ toasts, onDismiss }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.kind === 'error' ? <CircleAlert size={18} aria-hidden="true" /> : <CircleCheck size={18} aria-hidden="true" />}
          <span>{t.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => onDismiss(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>
  );
}
