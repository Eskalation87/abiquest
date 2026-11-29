import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

// PWA: Service Worker nur bei eigenem Hosting (nicht im Single-File-Build / iframe)
if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:' && window.self === window.top) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
// Browser bitten, die Daten nicht automatisch zu löschen
navigator.storage?.persist?.().catch(() => {});
