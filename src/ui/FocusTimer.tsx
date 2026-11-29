import { useEffect, useRef, useState } from 'react';
import { logFocus } from '../domain/actions';
import { useApp } from './state';

/** Fokus-Timer: zählt nur, solange die App sichtbar ist (Anti-Farming). */
export default function FocusTimer({ subjectId }: { subjectId?: string }) {
  const { profile, toast } = useApp();
  const [running, setRunning] = useState(false);
  const [sec, setSec] = useState(0);
  const last = useRef(Date.now());

  useEffect(() => {
    if (!running) return;
    last.current = Date.now();
    const t = setInterval(() => {
      const now = Date.now();
      const delta = Math.min(2, (now - last.current) / 1000);
      last.current = now;
      if (document.visibilityState === 'visible') setSec((s) => s + delta);
    }, 1000);
    return () => clearInterval(t);
  }, [running]);

  const stop = async () => {
    setRunning(false);
    const min = Math.floor(sec / 60);
    if (min >= 1) {
      const xp = await logFocus(profile.id, min, subjectId);
      if (!xp) toast(`${min} Min. gespeichert${min < 15 ? ' – XP ab 15 Minuten' : ''}`);
    }
    setSec(0);
  };
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  const block = (sec % 900) / 900;
  return (
    <div className="card flex items-center gap-4">
      <div className="relative grid h-16 w-16 shrink-0 place-items-center">
        <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90"><circle cx="18" cy="18" r="16" fill="none" strokeWidth="3" className="stroke-slate-200 dark:stroke-white/10" /><circle cx="18" cy="18" r="16" fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-violet-500" strokeDasharray={`${block * 100.5} 100.5`} /></svg>
        <span className="text-sm font-bold tabular-nums">{String(m).padStart(2, '0')}:{String(s).padStart(2, '0')}</span>
      </div>
      <div className="flex-1">
        <div className="font-semibold">Fokus-Timer</div>
        <div className="muted text-xs">Je 15 Min. = 15 XP. Pausiert automatisch, wenn die App nicht sichtbar ist.</div>
      </div>
      {running ? <button className="btn-ghost" onClick={stop}>■ Stopp</button> : <button className="btn-primary" onClick={() => setRunning(true)}>▶ Start</button>}
    </div>
  );
}
