import { useCallback, useEffect, useRef, useState } from 'react';

/** True while the media query matches; re-renders when that changes. */
export function useMedia(query) {
  const [hit, setHit] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setHit(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);
  return hit;
}

export const scrollBehavior = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const openDialogs = []; // the last one opened is on top and is the only one that reacts to keys

/**
 * Behaviour shared by every modal, drawer and sheet: Escape closes it, Tab stays inside it, the page
 * behind does not scroll, and focus returns to where it was afterwards.
 */
export function useDialog(ref, active, onClose) {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!active) return undefined;
    const me = {};
    const before = document.activeElement;
    openDialogs.push(me);
    document.body.classList.add('no-scroll');
    (ref.current?.querySelector('[data-autofocus]') || ref.current)?.focus();

    const onKey = (e) => {
      if (openDialogs.at(-1) !== me || !ref.current) return;
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const items = [...ref.current.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0];
      const last = items.at(-1);
      const at = document.activeElement;
      const outside = !ref.current.contains(at) || at === ref.current;
      if (e.shiftKey && (at === first || outside)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || outside)) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);

    return () => {
      document.removeEventListener('keydown', onKey);
      openDialogs.splice(openDialogs.indexOf(me), 1);
      if (!openDialogs.length) document.body.classList.remove('no-scroll');
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [active, ref]);
}

/** Toasts, each with its own timer, so a new one never cuts an earlier one short. */
export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(0);
  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);
  const notify = useCallback((text, kind = 'success') => {
    const id = ++nextId.current;
    setToasts((list) => [...list.slice(-3), { id, text, kind }]);
    setTimeout(() => dismiss(id), kind === 'error' ? 6000 : 3500);
  }, [dismiss]);
  return { toasts, notify, dismiss };
}
