import { useState } from 'react';
import { disablePush, enablePush, pushBlocker, pushPrefs, pushServer, testPush, type PushPrefs } from '../domain/push';
import { KeetAvatar } from './Keet';
import { useApp } from './state';

const DAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const HINT: Record<string, string> = {
  'ios-install': 'Auf dem iPhone gehen Mitteilungen nur in der installierten App: in Safari Teilen → „Zum Home-Bildschirm“, dann ABIQUEST über das neue Symbol öffnen und hier einschalten.',
  unsupported: 'Dieser Browser unterstützt keine Mitteilungen.',
  denied: 'Mitteilungen sind blockiert. Auf dem iPhone: Einstellungen → Mitteilungen → ABIQUEST → „Mitteilungen erlauben“.',
  'no-server': 'Der Erinnerungs-Server ist noch nicht eingerichtet (einmalig, siehe docs/PUSH.md).',
};

/** Lern-Erinnerung: Prof. Dr. Keet ruft zur gewählten Uhrzeit mit einem Miau. */
export function Reminders() {
  const { toast } = useApp();
  const [p, setP] = useState<PushPrefs>(pushPrefs);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(p.url ?? '');
  const blocker = pushBlocker();

  const apply = async (next: PushPrefs) => {
    setP(next);
    setBusy(true);
    try {
      if (next.enabled) { await enablePush(next); toast('🔔 Erinnerung gespeichert – Prof. Dr. Keet ruft dich'); }
      else { await disablePush(); toast('🔕 Erinnerungen aus'); }
    } catch (e) {
      const m = (e as Error).message;
      toast(HINT[m] ?? `Erinnerung fehlgeschlagen: ${m}`);
      setP(pushPrefs());
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3" aria-label="Lern-Erinnerung">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><KeetAvatar size={32} /><div><span className="label !mb-0">🔔 Lern-Erinnerung</span><p className="muted text-xs">Prof. Dr. Keet ruft dich mit einem „Miau!“ zum Lernen.</p></div></div>
        <button role="switch" aria-checked={p.enabled} aria-label="Lern-Erinnerung" disabled={busy || (!!blocker && !p.enabled)} onClick={() => apply({ ...p, enabled: !p.enabled })}
          className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-50 ${p.enabled ? 'bg-violet-600' : 'bg-slate-300 dark:bg-white/15'}`}>
          <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${p.enabled ? 'left-6' : 'left-1'}`} />
        </button>
      </div>
      {blocker && !p.enabled && <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{HINT[blocker]}</p>}
      {p.enabled && (
        <div className="space-y-3 rounded-2xl bg-slate-50 p-3 dark:bg-white/5">
          <div className="flex items-center justify-between gap-3">
            <label className="text-sm" htmlFor="push-time">Uhrzeit</label>
            <input id="push-time" type="time" className="input !w-32 text-center" value={p.time} onChange={(e) => setP({ ...p, time: e.target.value })} onBlur={() => apply(p)} />
          </div>
          <div className="flex justify-between gap-1">{DAYS.map((d, k) => {
            const on = p.days.includes(k + 1);
            return <button key={d} aria-pressed={on} className={`h-9 flex-1 rounded-lg text-xs font-semibold ${on ? 'bg-violet-600 text-white' : 'bg-white text-slate-500 dark:bg-white/10'}`}
              onClick={() => { const days = on ? p.days.filter((x) => x !== k + 1) : [...p.days, k + 1].sort(); if (days.length) apply({ ...p, days }); }}>{d}</button>;
          })}</div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-violet-600" checked={p.onlyIfIdle} onChange={(e) => apply({ ...p, onlyIfIdle: e.target.checked })} />Nur wenn ich an dem Tag noch nicht gelernt habe</label>
          <p className="muted text-xs">Wer mehrere Tage nicht lernt, wird etwas lauter gerufen. 🙀</p>
          <button className="btn-ghost w-full" disabled={busy} onClick={async () => { try { await testPush(); toast('Test-Miau ist unterwegs 🐾'); } catch (e) { toast((e as Error).message); } }}>🐾 Test-Miau senden</button>
        </div>
      )}
      <details className="text-xs">
        <summary className="muted cursor-pointer">Erweitert: Server-Adresse{pushServer() ? '' : ' (nicht eingerichtet)'}</summary>
        <div className="mt-2 flex gap-2">
          <input className="input" placeholder={pushServer() || 'https://abiquest-push.….workers.dev'} value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="btn-ghost" onClick={() => { const next = { ...pushPrefs(), url: url.trim() || undefined }; localStorage.setItem('aq-push', JSON.stringify(next)); setP(next); toast('Gespeichert'); }}>OK</button>
        </div>
      </details>
    </div>
  );
}
