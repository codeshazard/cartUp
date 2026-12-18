import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import Header from './components/Header.jsx';
import Startup from './components/Startup.jsx';
import Authentication from './components/Authentication.jsx';
import Application from './components/Application.jsx';
import ListingDialog from './components/ListingDialog.jsx';
import './styles/cart.css';
import './styles/base.css';
import './styles/style.css';

function App() {
  useEffect(() => {
    import('./features/controller.js').catch(() => {
      const startup = document.getElementById('startup');
      startup.hidden = false;
      startup.querySelector('p').textContent = 'Could not load CartUp. Refresh to retry.';
    });
  }, []);
  return <><Header /><Startup /><Authentication /><Application /><ListingDialog /></>;
}

createRoot(document.getElementById('root')).render(<App />);
