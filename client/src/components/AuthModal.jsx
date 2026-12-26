import { useState } from 'react';
import { api, setToken } from '../api';
import { Modal } from './ui';

export default function AuthModal({ onClose, onAuth }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: 'demo@shopsmart.com', password: 'demo1234', tier: 'Basic' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const signUp = mode === 'register';

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const { token, user } = await api.post(`/auth/${mode}`, f);
      setToken(token);
      onAuth(user);
    } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  const upd = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const switchTo = (m) => {
    setMode(m); setErr('');
    // The demo account already exists, so its details would only make sign-up fail.
    if (m === 'register' && f.email === 'demo@shopsmart.com') setF({ ...f, email: '', password: '' });
  };

  return (
    <Modal label={signUp ? 'Create account' : 'Log in'} className="small-modal" onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{signUp ? 'Create account' : 'Welcome back'}</h2>
        {signUp && <label className="field">Full name<input autoComplete="name" value={f.name} onChange={upd('name')} required /></label>}
        <label className="field">Email<input type="email" autoComplete="email" value={f.email} onChange={upd('email')} required /></label>
        <label className="field">Password<input type="password" autoComplete={signUp ? 'new-password' : 'current-password'} minLength={signUp ? 6 : undefined} value={f.password} onChange={upd('password')} required /></label>
        {signUp && (
          <label className="field">Membership
            <select value={f.tier} onChange={upd('tier')}><option>Basic</option><option>Prime</option><option>Premium</option></select>
          </label>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        <button className="btn primary wide" disabled={busy}>{busy ? 'Please wait…' : signUp ? 'Sign up' : 'Log in'}</button>
        <p className="muted small center">
          {signUp ? 'Have an account? ' : 'The demo account is filled in for you (Prime member). New here? '}
          <button type="button" className="link" onClick={() => switchTo(signUp ? 'login' : 'register')}>{signUp ? 'Log in' : 'Sign up'}</button>
        </p>
      </form>
    </Modal>
  );
}
