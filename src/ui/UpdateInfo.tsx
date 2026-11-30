import { useState } from 'react';
import { markSeen, pendingRelease } from '../changelog';

/** Kurzes Info-Fenster nach einem Update – einmal pro Gerät und Version, mit ✕ schließbar. */
export function UpdateInfo() {
  const [rel, setRel] = useState(() => pendingRelease(true));
  if (!rel) return null;
  const close = () => { markSeen(); setRel(null); };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={close} role="dialog" aria-label="Neu in ABIQUEST">
      <div className="w-full max-w-sm rounded-3xl bg-white p-5 text-slate-800 shadow-xl dark:bg-[#121829] dark:text-slate-200" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div><h3 className="h2">✨ Neu in ABIQUEST</h3><p className="muted text-xs">Update vom {rel.date}</p></div>
          <button className="btn-ghost !px-3" aria-label="Schließen" onClick={close}>✕</button>
        </div>
        <ul className="space-y-2 text-sm">
          {rel.highlights.slice(0, 4).map((h) => <li key={h}>{h}</li>)}
          {rel.minor && <li className="muted">🔒 {rel.highlights.length ? 'Außerdem: ' : ''}Sicherheits- und Performance-Updates</li>}
        </ul>
        <button className="btn-primary mt-4 w-full" onClick={close}>Alles klar</button>
      </div>
    </div>
  );
}
