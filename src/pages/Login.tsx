import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { LineChart } from 'lucide-react';
import { useAuth } from '../data/AuthContext';
import { client } from '../data/supabase';

export default function Login() {
  const { user } = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (user) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (password.length < 8) return setError('Use a password with at least 8 characters.');
    setBusy(true);
    try {
      const auth = client().auth;
      if (mode === 'in') {
        const { error: err } = await auth.signInWithPassword({ email: email.trim(), password });
        if (err) setError(err.message);
      } else {
        const { data, error: err } = await auth.signUp({ email: email.trim(), password });
        if (err) setError(err.message);
        else if (!data.session) setNotice('Account created. Check your email to confirm your address, then sign in.');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div className="auth-card stack-lg">
        <div className="row" style={{ justifyContent: 'center' }}>
          <span className="brand-mark">
            <LineChart size={18} aria-hidden />
          </span>
          <strong style={{ fontSize: '1.3rem' }}>LifeMetrics</strong>
        </div>
        <form className="card stack" onSubmit={submit} noValidate>
          <div>
            <h1 style={{ fontSize: '1.3rem' }}>{mode === 'in' ? 'Welcome back' : 'Create your account'}</h1>
            <p className="muted small" style={{ marginTop: 4 }}>
              {mode === 'in'
                ? 'Sign in to see your own activities and progress.'
                : 'Track whatever matters to you. You decide the activities.'}
            </p>
          </div>
          {error && (
            <div className="banner error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="banner info" role="status">
              {notice}
            </div>
          )}
          <div className="field">
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              className="input"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {mode === 'up' && <span className="hint">At least 8 characters.</span>}
          </div>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Please wait...' : mode === 'in' ? 'Sign in' : 'Create account'}
          </button>
          <button
            className="btn ghost"
            type="button"
            onClick={() => {
              setMode(mode === 'in' ? 'up' : 'in');
              setError(null);
              setNotice(null);
            }}
          >
            {mode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
