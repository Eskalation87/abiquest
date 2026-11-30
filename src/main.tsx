import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { installAudioUnlock } from './ui/meow';

installAudioUnlock();

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);

// PWA: Service Worker nur bei eigenem Hosting (nicht im Single-File-Build / iframe)
if ('serviceWorker' in navigator && import.meta.env.PROD && location.protocol === 'https:' && window.self === window.top) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
// Browser bitten, die Daten nicht automatisch zu löschen
navigator.storage?.persist?.().catch(() => {});

/**
 * Update-Prüfung: Eine vom Home-Bildschirm gestartete App bleibt auf dem iPhone oft im
 * Hintergrund geladen. Beim Zurückkehren wird geprüft, ob eine neue Version online ist,
 * und dann neu geladen.
 */
if (import.meta.env.PROD && location.protocol === 'https:') {
  const current = () => [...document.scripts].map((s) => s.src.split('/').pop()).find((n) => n?.startsWith('index-'));
  const check = async () => {
    try {
      const html = await (await fetch(`./index.html?t=${Date.now()}`, { cache: 'no-store' })).text();
      const latest = html.match(/assets\/(index-[^"']+\.js)/)?.[1];
      const now = current();
      if (latest && now && latest !== now) {
        // Schutz vor Endlosschleife: pro neuer Version höchstens einmal neu laden.
        try { if (sessionStorage.getItem('aq-reloaded') === latest) return; sessionStorage.setItem('aq-reloaded', latest); } catch { /* ignore */ }
        location.reload();
      }
    } catch { /* offline */ }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  check();
}
