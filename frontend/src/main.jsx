import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Header from './components/Header.jsx';
import Authentication from './components/Authentication.jsx';
import Discovery from './components/Discovery.jsx';
import Room from './components/Room.jsx';
import Support from './components/Support.jsx';
import ListingDialog from './components/ListingDialog.jsx';
import { api } from './features/api.js';
import './styles/site.css';

function App() {
  const [account, setAccount] = useState(null);
  const [ready, setReady] = useState(!localStorage.getItem('commoncart-session'));
  const [error, setError] = useState('');

  useEffect(() => {
    if (ready) return;
    api('/api/session').then(result => setAccount(result.user))
      .catch(error => setError(error.message)).finally(() => setReady(true));
  }, [ready]);

  useEffect(() => {
    if (!account) return;
    import('./features/app.js').then(module => module.startApplication(account))
      .catch(() => { document.getElementById('notice').textContent = 'CartUp could not start. Reload to try again.'; });
  }, [account]);

  async function signOut() {
    try {
      await api('/api/logout', {});
      localStorage.removeItem('commoncart-session');
      location.reload();
    } catch (error) {
      document.getElementById('notice').textContent = error.message;
    }
  }

  return (
    <>
      <Header account={account} onSignOut={signOut} />
      {!ready && <main id="startup"><p role="status">Opening CartUp…</p></main>}
      {ready && !account && <Authentication onSignIn={setAccount} initialError={error} />}
      <main id="application" hidden={!account}>
        <Discovery />
        <Room />
        <Support />
        <p id="notice" role="status"></p>
      </main>
      <ListingDialog />
    </>
  );
}

createRoot(document.getElementById('root')).render(<App />);
