import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db/db';
import type { Profile } from './db/types';
import { createProfile, verifyPin } from './domain/profiles';
import { autoSnapshotIfNeeded, deleteProfile } from './domain/backup';
import { setToast } from './domain/actions';
import { BUNDESLAENDER } from './domain/curriculum';
import { Ctx, type Page } from './ui/state';
import { Modal } from './ui/kit';
import Dashboard from './pages/Dashboard';
import Learn from './pages/Learn';
import Cards from './pages/Cards';
import Tutor from './pages/Tutor';
import ExamPage from './pages/Exam';
import Plan from './pages/Plan';
import Materials from './pages/Materials';
import Stats from './pages/Stats';
import Settings from './pages/Settings';
import { UpdateInfo } from './ui/UpdateInfo';
import { Tour, markTourForNewProfile, takeTourFlag } from './ui/Tour';

const NAV: { id: Page; label: string; icon: string; mobile?: boolean }[] = [
  { id: 'dashboard', label: 'Start', icon: '🏠', mobile: true },
  { id: 'learn', label: 'Lernbereich', icon: '📖', mobile: true },
  { id: 'cards', label: 'Karteikarten', icon: '🃏', mobile: true },
  { id: 'tutor', label: 'KI-Tutor', icon: '💬', mobile: true },
  { id: 'exam', label: 'Prüfung', icon: '📝' },
  { id: 'plan', label: 'Lernplan', icon: '🗓️' },
  { id: 'materials', label: 'Materialien', icon: '📎' },
  { id: 'stats', label: 'Erfolge', icon: '🏆' },
  { id: 'settings', label: 'Einstellungen', icon: '⚙️' },
];

function applyTheme(t: string) {
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
}

export default function App() {
  const [activeId, setActiveId] = useState<string | null>(() => sessionStorage.getItem('aq-profile'));
  const profile = useLiveQuery(() => (activeId ? db.profiles.get(activeId).then((p) => p ?? null) : null), [activeId]);
  const [page, setPage] = useState<Page>('dashboard');
  const [arg, setArg] = useState<string>();
  const [toasts, setToasts] = useState<{ id: number; m: string }[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [tour, setTour] = useState(false);

  const toast = (m: string) => { const id = Math.random(); setToasts((t) => [...t, { id, m }]); setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200); };
  useEffect(() => setToast(toast), []);
  useEffect(() => applyTheme(profile?.settings.theme ?? 'dark'), [profile?.settings.theme]);
  useEffect(() => { if (profile) autoSnapshotIfNeeded(profile.id).catch(() => {}); }, [profile?.id]);
  useEffect(() => { if (profile && takeTourFlag(profile.id)) setTour(true); }, [profile?.id]);
  // Aus einer Erinnerung geöffnet (?go=cards) → direkt zum Wiederholen
  useEffect(() => {
    if (!profile) return;
    const q = new URLSearchParams(location.search);
    if (q.get('go') === 'cards') { go('cards', 'review'); history.replaceState(null, '', location.pathname); }
  }, [profile?.id]);

  const login = (id: string) => { sessionStorage.setItem('aq-profile', id); setActiveId(id); setPage('dashboard'); };
  const logout = () => { sessionStorage.removeItem('aq-profile'); setActiveId(null); };
  const mainRef = useRef<HTMLElement>(null);
  const go = (p: Page, a?: string) => { setPage(p); setArg(a); setMoreOpen(false); mainRef.current?.scrollTo({ top: 0 }); };
  // iOS: Nach dem Schließen der Tastatur bleibt die Seite manchmal verschoben – zurücksetzen.
  useEffect(() => {
    const reset = () => setTimeout(() => { if (!document.activeElement || !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) window.scrollTo(0, 0); }, 120);
    document.addEventListener('focusout', reset);
    return () => document.removeEventListener('focusout', reset);
  }, []);

  const toaster = (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3">
      {toasts.map((t) => <div key={t.id} className="rounded-xl bg-slate-900/95 px-4 py-2 text-sm font-medium text-white shadow-lg ring-1 ring-violet-500/40">{t.m}</div>)}
    </div>
  );

  if (!activeId || profile === null) return <>{toaster}<ProfileGate onLogin={login} /></>;
  if (!profile) return <div className="p-10 text-center text-slate-400">Lädt …</div>;

  const P = { dashboard: Dashboard, learn: Learn, cards: Cards, tutor: Tutor, exam: ExamPage, plan: Plan, materials: Materials, stats: Stats, settings: Settings }[page];

  return (
    <Ctx.Provider value={{ profile, go, arg, logout, toast, startTour: () => setTour(true) }}>
      {toaster}
      {tour ? <Tour type={profile.type} onClose={(ai) => { setTour(false); if (ai) go('settings', 'ki'); }} /> : <UpdateInfo />}
      {/* App-Rahmen in Bildschirmhöhe: Nur der Inhalt scrollt, die Navigation ist ein normaler Teil des Layouts (kein position:fixed → kein „Schweben" auf dem iPhone). */}
      <div className="app-shell flex flex-col overflow-hidden text-slate-800 dark:text-slate-200 md:flex-row">
        <aside className="hidden h-full w-60 shrink-0 flex-col border-r border-slate-200 p-4 dark:border-white/10 md:flex">
          <Logo />
          <nav className="mt-6 flex flex-1 flex-col gap-1">
            {NAV.map((n) => (
              <button key={n.id} onClick={() => go(n.id)} className={`flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-medium transition ${page === n.id ? 'bg-violet-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-white/5'}`}>
                <span>{n.icon}</span>{n.label}
              </button>
            ))}
          </nav>
          <ProfileChip profile={profile} onLogout={logout} />
        </aside>
        <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="mx-auto w-full max-w-5xl px-4 pb-6 pt-[max(1rem,env(safe-area-inset-top))] md:px-8 md:pb-10 md:pt-8">
            <div className="mb-4 flex items-center justify-between md:hidden"><Logo /><ProfileChip profile={profile} onLogout={logout} compact /></div>
            <P />
          </div>
        </main>
        <nav className="z-40 grid shrink-0 grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] dark:border-white/10 dark:bg-[#0b0f1a] md:hidden">
          {NAV.filter((n) => n.mobile).map((n) => (
            <button key={n.id} onClick={() => go(n.id)} className={`flex flex-col items-center py-2 text-[11px] ${page === n.id ? 'text-violet-500' : 'text-slate-500'}`}><span className="text-lg">{n.icon}</span>{n.label.replace('Karteikarten', 'Karten').replace('Lernbereich', 'Lernen').replace('KI-Tutor', 'Tutor')}</button>
          ))}
          <button onClick={() => setMoreOpen(true)} className="flex flex-col items-center py-2 text-[11px] text-slate-500"><span className="text-lg">☰</span>Mehr</button>
        </nav>
        <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Mehr">
          <div className="grid grid-cols-2 gap-2">{NAV.filter((n) => !n.mobile).map((n) => <button key={n.id} className="btn-ghost !justify-start !py-3" onClick={() => go(n.id)}>{n.icon} {n.label}</button>)}</div>
        </Modal>
      </div>
    </Ctx.Provider>
  );
}

function Logo() {
  return <div className="flex items-center gap-2 text-lg font-black tracking-tight text-slate-900 dark:text-white"><span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white">A</span>ABIQUEST</div>;
}

function ProfileChip({ profile, onLogout, compact }: { profile: Profile; onLogout: () => void; compact?: boolean }) {
  return (
    <button onClick={onLogout} title="Profil wechseln" className="flex items-center gap-2 rounded-xl p-2 text-left hover:bg-slate-100 dark:hover:bg-white/5">
      <span className="grid h-8 w-8 place-items-center rounded-full text-sm font-bold text-white" style={{ background: profile.color }}>{profile.name[0]}</span>
      {!compact && <span className="text-sm"><b>{profile.name}</b><br /><span className="muted text-xs">Profil wechseln</span></span>}
    </button>
  );
}

const COLORS = ['#8b5cf6', '#ec4899', '#06b6d4', '#22c55e', '#f59e0b', '#ef4444'];

function ProfileGate({ onLogin }: { onLogin: (id: string) => void }) {
  const profiles = useLiveQuery(() => db.profiles.toArray(), []);
  const [pinFor, setPinFor] = useState<Profile | null>(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [delFor, setDelFor] = useState<Profile | null>(null);
  const [delPin, setDelPin] = useState('');
  const [delErr, setDelErr] = useState('');
  const press = useRef<{ timer?: number; long?: boolean; x?: number; y?: number }>({});
  const askDelete = (p: Profile) => { setDelFor(p); setDelPin(''); setDelErr(''); navigator.vibrate?.(30); };
  const startPress = (p: Profile, e: React.PointerEvent) => {
    press.current = { long: false, x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { press.current.long = true; askDelete(p); }, 600) };
  };
  const cancelPress = () => clearTimeout(press.current.timer);
  const movePress = (e: React.PointerEvent) => { if (Math.abs(e.clientX - (press.current.x ?? 0)) + Math.abs(e.clientY - (press.current.y ?? 0)) > 12) cancelPress(); };
  const confirmDelete = async () => {
    if (!delFor) return;
    if (delFor.pinHash && !(await verifyPin(delFor, delPin))) { setDelErr('Falsche PIN'); return; }
    await deleteProfile(delFor.id);
    if (sessionStorage.getItem('aq-profile') === delFor.id) sessionStorage.removeItem('aq-profile');
    setDelFor(null);
  };
  const [f, setF] = useState({ name: '', type: 'wfw' as Profile['type'], color: COLORS[0], pin: '', courseStart: '2027-03-01', state: 'Hamburg', abiTrack: 'extern-hh' as Profile['abiTrack'], school: 'ILS' });
  useEffect(() => applyTheme('dark'), []);

  const choose = (p: Profile) => { if (p.pinHash) { setPinFor(p); setPin(''); setErr(''); } else onLogin(p.id); };
  const submitPin = async () => { if (pinFor && (await verifyPin(pinFor, pin))) onLogin(pinFor.id); else setErr('Falsche PIN'); };
  const create = async () => {
    if (!f.name.trim()) return;
    const p = await createProfile({ ...f, pin: f.pin || undefined, courseStart: f.type === 'wfw' ? f.courseStart : undefined, state: f.type === 'abitur' ? f.state : undefined, abiTrack: f.type === 'abitur' ? f.abiTrack : undefined, school: f.type === 'abitur' && f.abiTrack === 'extern-hh' ? f.school : undefined });
    markTourForNewProfile(p.id); setCreating(false); onLogin(p.id);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,.25),transparent_60%)] p-6 text-slate-200">
      <Logo />
      <p className="mt-2 text-sm text-slate-400">Wer lernt heute?</p>
      <div className="mt-8 grid w-full max-w-lg gap-3 sm:grid-cols-2">
        {profiles?.map((p) => (
          <button key={p.id} onClick={() => { if (!press.current.long) choose(p); press.current.long = false; }}
            onPointerDown={(e) => startPress(p, e)} onPointerUp={cancelPress} onPointerLeave={cancelPress} onPointerCancel={cancelPress} onPointerMove={movePress}
            onContextMenu={(e) => { e.preventDefault(); cancelPress(); if (!press.current.long) { press.current.long = true; askDelete(p); } }}
            style={{ WebkitTouchCallout: 'none' }}
            className="card flex select-none items-center gap-3 text-left transition hover:ring-2 hover:ring-violet-500">
            <span className="grid h-12 w-12 place-items-center rounded-2xl text-xl font-bold text-white" style={{ background: p.color }}>{p.name[0]}</span>
            <span><b className="text-white">{p.name}</b><br /><span className="text-xs text-slate-400">{p.type === 'wfw' ? 'Wirtschaftsfachwirt IHK' : 'Abitur'} {p.pinHash ? '· 🔒' : ''}</span></span>
          </button>
        ))}
        <button onClick={() => setCreating(true)} className="card flex items-center justify-center gap-2 border-dashed text-sm font-semibold text-violet-300 hover:ring-2 hover:ring-violet-500">＋ Neues Profil</button>
      </div>
      {!!profiles?.length && <p className="mt-3 text-center text-xs text-slate-500">Profil lange gedrückt halten, um es zu löschen.</p>}
      <p className="mt-8 max-w-md text-center text-xs text-slate-500">Alle Daten bleiben lokal auf diesem Gerät (IndexedDB). Sicherungen unter Einstellungen → Backup.</p>

      <Modal open={!!pinFor} onClose={() => setPinFor(null)} title={`PIN für ${pinFor?.name}`}>
        <input className="input text-center text-2xl tracking-[.5em]" type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submitPin()} />
        {err && <p className="mt-2 text-sm text-red-400">{err}</p>}
        <button className="btn-primary mt-4 w-full" onClick={submitPin}>Entsperren</button>
      </Modal>

      <Modal open={!!delFor} onClose={() => setDelFor(null)} title={`Profil „${delFor?.name}" löschen?`}>
        <p className="text-sm">Alle Karteikarten, Unterlagen, Chats, Lernpläne und Erfolge dieses Profils werden <b>auf diesem Gerät endgültig gelöscht</b>. Das lässt sich nicht rückgängig machen – vorher ggf. unter Einstellungen → Backup sichern.</p>
        {delFor?.pinHash && <><label className="label mt-3">PIN des Profils</label><input className="input text-center text-2xl tracking-[.5em]" type="password" inputMode="numeric" value={delPin} onChange={(e) => setDelPin(e.target.value)} /></>}
        {delErr && <p className="mt-2 text-sm text-red-400">{delErr}</p>}
        <div className="mt-4 flex gap-2">
          <button className="btn-ghost flex-1" onClick={() => setDelFor(null)}>Abbrechen</button>
          <button className="btn flex-1 bg-red-600 text-white" onClick={confirmDelete}>Endgültig löschen</button>
        </div>
      </Modal>

      <Modal open={creating} onClose={() => setCreating(false)} title="Neues Lernprofil">
        <div className="space-y-3">
          <div><label className="label">Name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="label">Lernziel</label>
            <div className="grid grid-cols-2 gap-2">
              {(['wfw', 'abitur'] as const).map((t) => <button key={t} onClick={() => setF({ ...f, type: t })} className={`btn ${f.type === t ? 'bg-violet-600 text-white' : 'btn-ghost'}`}>{t === 'wfw' ? '🎓 Wirtschaftsfachwirt' : '📚 Abitur'}</button>)}
            </div>
          </div>
          {f.type === 'wfw'
            ? <div><label className="label">Weiterbildungsbeginn</label><input className="input" type="date" value={f.courseStart} onChange={(e) => setF({ ...f, courseStart: e.target.value })} /></div>
            : <>
              <div><label className="label">Prüfungsweg</label><select className="input" value={f.abiTrack} onChange={(e) => { const t = e.target.value as Profile['abiTrack']; setF({ ...f, abiTrack: t, state: t === 'extern-hh' ? 'Hamburg' : f.state }); }}>
                <option value="extern-hh">Externenprüfung Hamburg (Fernschule, z. B. ILS)</option><option value="schule">Abitur an einer Schule</option></select></div>
              {f.abiTrack === 'extern-hh'
                ? <div><label className="label">Fernschule</label><input className="input" value={f.school} onChange={(e) => setF({ ...f, school: e.target.value })} /></div>
                : <div><label className="label">Bundesland</label><select className="input" value={f.state} onChange={(e) => setF({ ...f, state: e.target.value })}><option value="">– wählen –</option>{BUNDESLAENDER.map((b) => <option key={b}>{b}</option>)}</select></div>}
            </>}
          <div><label className="label">Farbe</label><div className="flex gap-2">{COLORS.map((c) => <button key={c} onClick={() => setF({ ...f, color: c })} className={`h-8 w-8 rounded-full ${f.color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''}`} style={{ background: c }} />)}</div></div>
          <div><label className="label">PIN (optional, schützt das Profil)</label><input className="input" type="password" inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></div>
          <button className="btn-primary w-full" disabled={!f.name.trim()} onClick={create}>Profil anlegen</button>
          {f.type === 'wfw' && <p className="muted text-xs">Die offiziellen Prüfungsbereiche (WBQ + HSQ) werden automatisch angelegt.</p>}
          {f.type === 'abitur' && f.abiTrack === 'extern-hh' && <p className="muted text-xs">8 Prüfungsfächer werden angelegt. Prüfungstermine, schriftlich/mündlich und Leistungskurse (eA) stellst du danach im Lernbereich ein – jederzeit änderbar.</p>}
        </div>
      </Modal>
    </div>
  );
}
