import { useState } from 'react';
import { api } from '../features/api.js';

export default function Authentication({ onSignIn, initialError }) {
  const [registering, setRegistering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const label = registering ? 'Create account' : 'Sign in';

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const result = await api(registering ? '/api/register' : '/api/login', data);
      localStorage.setItem('commoncart-session', result.token);
      onSignIn(result.user);
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }

  return (
    <main id="authentication"><section className="hero auth-panel">
      <h1>{label}</h1>
      <p>Sign in to find nearby orders or join an invite.</p>
      <form className="stack" onSubmit={submit} aria-busy={busy}>
        {registering && <label>Display name <input name="name" autoComplete="nickname" maxLength={28} required /></label>}
        <label>{registering ? 'Email' : 'Email or username'} <input name="email" type={registering ? 'email' : 'text'} autoComplete="username" autoCapitalize="none" maxLength={254} required /></label>
        <label>Password <input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required /></label>
        <button disabled={busy}>{busy ? 'Working…' : label}</button>
      </form>
      <button type="button" className="secondary" disabled={busy} onClick={() => {
        setRegistering(!registering);
        setError('');
      }}>{registering ? 'Back to sign in' : 'Create an account'}</button>
      <p id="auth-error" role="status">{error}</p>
    </section></main>
  );
}
