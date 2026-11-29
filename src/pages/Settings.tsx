import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { AIConfig, AITask } from '../db/types';
import { allProviders, cleanKey, DEFAULT_AI, EXTERNAL_TARGETS, geminiChat, saveAIConfig, setAIStatus } from '../ai/providers';
import { deleteProfile, downloadJson, exportProfile, importProfile, restoreSnapshot, takeSnapshot, validateBackup } from '../domain/backup';
import { hashPin } from '../domain/profiles';
import { buildReport } from '../domain/report';
import { BUNDESLAENDER } from '../domain/curriculum';
import { copy } from '../ui/kit';
import { useApp } from '../ui/state';
import { useAIStatus } from '../ui/useAIStatus';

export default function Settings() {
  const [tab, setTab] = useState<'profil' | 'ki' | 'backup'>('profil');
  return (
    <div className="space-y-4">
      <h1 className="h1">Einstellungen</h1>
      <p className="muted -mt-2 text-xs">Version {__BUILD__}</p>
      <div className="flex gap-2">{(['profil', 'ki', 'backup'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`btn ${tab === t ? 'bg-violet-600 text-white' : 'btn-ghost'}`}>{t === 'profil' ? '👤 Profil' : t === 'ki' ? '🤖 KI-Anbieter' : '💾 Backup'}</button>)}</div>
      {tab === 'profil' ? <ProfileSettings /> : tab === 'ki' ? <AISettings /> : <BackupSettings />}
    </div>
  );
}

function ProfileSettings() {
  const { profile, toast, logout } = useApp();
  const [pin, setPin] = useState('');
  const up = (patch: Partial<typeof profile>) => db.profiles.update(profile.id, patch);
  return (
    <section className="card space-y-4">
      <div><label className="label">Name</label><input className="input" defaultValue={profile.name} onBlur={(e) => e.target.value.trim() && up({ name: e.target.value.trim() })} /></div>
      <div><label className="label">Design</label><div className="flex gap-2">{(['dark', 'light', 'system'] as const).map((t) => <button key={t} onClick={() => up({ settings: { ...profile.settings, theme: t } })} className={`btn ${profile.settings.theme === t ? 'bg-violet-600 text-white' : 'btn-ghost'}`}>{t === 'dark' ? '🌙 Dunkel' : t === 'light' ? '☀️ Hell' : '🖥 System'}</button>)}</div></div>
      <div><label className="label">Tagesziel (Minuten)</label><input className="input" type="number" defaultValue={profile.settings.dailyGoalMin} onBlur={(e) => up({ settings: { ...profile.settings, dailyGoalMin: +e.target.value || 30 } })} /></div>
      {profile.type === 'wfw'
        ? <div><label className="label">Weiterbildungsbeginn</label><input className="input" type="date" defaultValue={profile.courseStart} onBlur={(e) => up({ courseStart: e.target.value })} /></div>
        : <div><label className="label">Bundesland</label><select className="input" value={profile.state ?? ''} onChange={(e) => up({ state: e.target.value })}><option value="">–</option>{BUNDESLAENDER.map((b) => <option key={b}>{b}</option>)}</select></div>}
      <div><label className="label">PIN {profile.pinHash ? '(gesetzt)' : '(keine)'}</label>
        <div className="flex gap-2"><input className="input" type="password" inputMode="numeric" placeholder="Neue PIN – leer = entfernen" value={pin} onChange={(e) => setPin(e.target.value)} />
          <button className="btn-ghost" onClick={async () => { if (pin) await up(await hashPin(pin)); else await up({ pinHash: undefined, pinSalt: undefined }); setPin(''); toast('PIN aktualisiert'); }}>Speichern</button></div>
        <p className="muted mt-1 text-xs">Die PIN trennt die Profile im Alltag. Sie ist keine Verschlüsselung – wer das Gerät und die Entwicklerwerkzeuge des Browsers nutzt, kann die Daten lesen.</p></div>
      <button className="btn-ghost w-full !text-red-500" onClick={async () => { if (prompt(`Zum Löschen "${profile.name}" eintippen`) === profile.name) { await deleteProfile(profile.id); logout(); } }}>Profil endgültig löschen</button>
    </section>
  );
}

const TASKS: { id: AITask; label: string }[] = [{ id: 'explain', label: 'Erklären (Tutor)' }, { id: 'quiz', label: 'Aufgaben erstellen' }, { id: 'grade', label: 'Korrigieren' }, { id: 'cards', label: 'Karteikarten' }];

function AISettings() {
  const cfg = useLiveQuery(() => db.aiConfig.get('main').then((c) => c ?? DEFAULT_AI), []);
  const [status, setStatus] = useState<Record<string, boolean | 'checking'>>({});
  const [models, setModels] = useState<Record<string, string[]>>({});
  const set = (p: Partial<AIConfig>) => saveAIConfig(p);

  const check = async () => {
    if (!cfg) return;
    for (const p of allProviders(cfg)) {
      setStatus((s) => ({ ...s, [p.id]: 'checking' }));
      const ok = await p.isAvailable();
      setStatus((s) => ({ ...s, [p.id]: ok }));
      if (ok) p.listModels().then((m) => setModels((x) => ({ ...x, [p.id]: m }))).catch(() => {});
    }
  };
  useEffect(() => { if (cfg) check(); }, [cfg?.proxyUrl, cfg?.ollamaUrl, cfg?.geminiKey]);
  if (!cfg) return null;
  const provs = allProviders(cfg);
  const usage = cfg.usage;
  const tokens = usage.reduce((a, u) => a + (u.inTok ?? 0) + (u.outTok ?? 0), 0);

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="h2">Modus</h2>
        <div className="grid grid-cols-2 gap-2">
          {([['external', '📋 Extern', 'Kopieren & Einfügen – ChatGPT Free, Claude, Gemini im Browser. Immer kostenlos.'], ['free', '🆓 Kostenlos', 'Nur lokale Modelle (Ollama), sonst Übergabe.'], ['auto', '⚡ Automatisch', 'Bestes verfügbares Modell je Aufgabe, Fallback auf Übergabe.'], ['manual', '🎯 Manuell', 'Fester Anbieter + Modell.']] as const).map(([id, l, d]) => (
            <button key={id} onClick={() => set({ mode: id })} className={`rounded-xl border p-3 text-left text-sm ${cfg.mode === id ? 'border-violet-500 bg-violet-500/10' : 'border-slate-200 dark:border-white/10'}`}><b>{l}</b><div className="muted text-xs">{d}</div></button>
          ))}
        </div>
        <div><label className="label">Standard für Übergabe</label><select className="input" value={cfg.externalTarget} onChange={(e) => set({ externalTarget: e.target.value as AIConfig['externalTarget'] })}>{Object.entries(EXTERNAL_TARGETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
      </section>

      <section className="card space-y-3">
        <div className="flex items-center justify-between"><h2 className="h2">Anbieter</h2><button className="btn-ghost text-xs" onClick={check}>↻ Prüfen</button></div>
        {provs.map((p) => (
          <div key={p.id} className="flex items-center gap-3 rounded-xl bg-slate-50 p-2 text-sm dark:bg-white/5">
            <span>{status[p.id] === 'checking' ? '⏳' : status[p.id] ? '🟢' : '⚪'}</span>
            <span className="flex-1">{p.label}{p.free && <span className="ml-1 text-xs text-emerald-500">kostenlos</span>}</span>
            {status[p.id] && p.kind !== 'external' && <button className={`text-xs ${cfg.selectedProvider === p.id ? 'font-bold text-violet-500' : 'text-slate-400'}`} onClick={() => set({ selectedProvider: p.id, selectedModel: '' })}>{cfg.selectedProvider === p.id ? '✓ Standard' : 'als Standard'}</button>}
          </div>
        ))}
        {cfg.selectedProvider !== 'external' && models[cfg.selectedProvider] && (
          <div><label className="label">Standardmodell</label><select className="input" value={cfg.selectedModel} onChange={(e) => set({ selectedModel: e.target.value })}><option value="">Anbieter-Standard</option>{models[cfg.selectedProvider].map((m) => <option key={m}>{m}</option>)}</select></div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className="label">Proxy-Adresse</label><input className="input" defaultValue={cfg.proxyUrl} onBlur={(e) => set({ proxyUrl: e.target.value.replace(/\/$/, '') })} /></div>
          <div><label className="label">Ollama-Adresse</label><input className="input" defaultValue={cfg.ollamaUrl} onBlur={(e) => set({ ollamaUrl: e.target.value.replace(/\/$/, '') })} /></div>
        </div>
        <GeminiKey cfg={cfg} onSaved={check} />
        <p className="muted text-xs">🔐 Schlüssel für Claude/OpenAI gehören weiterhin in <code>server/.env</code> des lokalen Proxys (<code>npm run proxy</code>).</p>
      </section>

      <section className="card space-y-2">
        <h2 className="h2">Modelle je Aufgabe (Automatik)</h2>
        {TASKS.map((t) => (
          <div key={t.id} className="flex items-center gap-2 text-sm"><span className="w-40 shrink-0">{t.label}</span>
            <select className="input" value={cfg.taskModels[t.id] ?? ''} onChange={(e) => set({ taskModels: { ...cfg.taskModels, [t.id]: e.target.value || undefined } })}>
              <option value="">automatisch</option>
              {Object.entries(models).filter(([pid]) => pid !== 'external').flatMap(([pid, ms]) => ms.map((m) => <option key={pid + m} value={`${pid}::${m}`}>{pid} · {m}</option>))}
            </select></div>
        ))}
      </section>

      <section className="card space-y-2">
        <div className="flex items-center justify-between"><h2 className="h2">Nutzung & Fehler</h2><button className="text-xs text-slate-400" onClick={() => set({ usage: [] })}>leeren</button></div>
        <p className="muted text-xs">{usage.filter((u) => u.ok).length} erfolgreiche Anfragen · {usage.filter((u) => !u.ok).length} Fehler · {tokens.toLocaleString('de-DE')} Tokens. Kosten hängen vom Tarif des Anbieters ab – im Kostenlos- und Extern-Modus fallen keine an.</p>
        <div className="max-h-48 space-y-1 overflow-y-auto text-xs">{usage.slice(0, 50).map((u, i) => (
          <div key={i} className={`rounded p-1.5 ${u.ok ? 'bg-slate-50 dark:bg-white/5' : 'bg-red-500/10 text-red-500'}`}>{new Date(u.at).toLocaleString('de-DE')} · {u.provider}/{u.model} {u.ok ? `· ${(u.inTok ?? 0) + (u.outTok ?? 0)} Tok.` : `· ${u.error}`}</div>
        ))}</div>
      </section>
    </div>
  );
}


function GeminiKey({ cfg, onSaved }: { cfg: AIConfig; onSaved: () => void }) {
  const [val, setVal] = useState(cfg.geminiKey ?? '');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'err'; msg?: string }>({ kind: 'idle' });
  const status = useAIStatus();
  const saveAndTest = async () => {
    const key = cleanKey(val);
    if (!key) { await saveAIConfig({ geminiKey: undefined }); setState({ kind: 'idle' }); onSaved(); return; }
    setVal(key);
    setState({ kind: 'busy' });
    // Speichern und direkt so einstellen, dass Gemini genutzt wird.
    await saveAIConfig({ geminiKey: key, ...(key !== cfg.geminiKey ? { geminiModel: undefined, geminiBlocked: [] } : {}), selectedProvider: 'gemini', selectedModel: '', mode: cfg.mode === 'manual' ? 'manual' : 'auto' });
    try {
      const r = await geminiChat(key, { messages: [{ role: 'user', content: 'Antworte nur mit: OK' }], temperature: 0 }, 25000);
      setState({ kind: 'ok', msg: `Verbunden ✓ Modell ${r.model} antwortet („${r.text.trim().slice(0, 30)}"). Modus „Automatisch" ist aktiv.` });
    } catch (e) { setState({ kind: 'err', msg: (e as Error).message }); }
    setAIStatus('');
    onSaved();
  };
  return (
    <div>
      <label className="label">Gemini-API-Schlüssel (kostenlos über aistudio.google.com)</label>
      <div className="flex gap-2">
        <input className="input min-w-0 flex-1 font-mono text-xs" type="text" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} placeholder="AIza…" value={val} onChange={(e) => setVal(e.target.value)} />
        <button className="btn shrink-0 bg-violet-600 text-white" disabled={state.kind === 'busy'} onClick={saveAndTest}>{state.kind === 'busy' ? '⏳' : 'Speichern & testen'}</button>
      </div>
      {state.kind === 'busy' && <p className="muted mt-1 animate-pulse text-xs">{status || 'Verbinde …'}</p>}
      {state.msg && <p className={`mt-1 text-xs ${state.kind === 'ok' ? 'text-emerald-500' : 'text-red-500'}`}>{state.msg}</p>}
      <p className="muted mt-1 text-xs">Wird nur auf diesem Gerät gespeichert und direkt an Google gesendet. Kostenloser Tarif: Google darf Eingaben zur Produktverbesserung nutzen – keine privaten Dokumente senden. Leeres Feld + Speichern entfernt den Schlüssel.</p>
    </div>
  );
}

function BackupSettings() {
  const { profile, toast } = useApp();
  const snaps = useLiveQuery(() => db.snapshots.where('profileId').equals(profile.id).reverse().sortBy('at'), [profile.id]);
  const [report, setReport] = useState('');
  const stamp = new Date().toISOString().slice(0, 10);

  const doImport = async (f?: File) => {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!validateBackup(data)) throw new Error('Keine gültige ABIQUEST-Sicherung');
      if (data.profile.id !== profile.id) { await importProfile(data, 'copy'); toast(`Als neues Profil „${data.profile.name} (Kopie)“ importiert`); return; }
      if (!confirm('Dieses Profil mit der Sicherung überschreiben? Vorher wird automatisch ein Versionsstand angelegt.')) return;
      await takeSnapshot(profile.id, 'Vor Import');
      await importProfile(data, 'replace'); toast('Sicherung wiederhergestellt');
    } catch (e) { toast('Import fehlgeschlagen: ' + (e as Error).message); }
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <h2 className="h2">Sicherung</h2>
        <p className="muted text-sm">Alles wird automatisch in IndexedDB gespeichert. Exportiere regelmäßig eine JSON-Datei (z. B. in iCloud/Google Drive), um Daten bei Browser-Bereinigung oder Gerätewechsel zu behalten.</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={async () => downloadJson(await exportProfile(profile.id), `abiquest-${profile.name}-${stamp}.json`)}>⬇ Export (mit Dateien)</button>
          <button className="btn-ghost" onClick={async () => downloadJson(await exportProfile(profile.id, { includeFiles: false }), `abiquest-${profile.name}-${stamp}-ohne-dateien.json`)}>⬇ Export (klein)</button>
          <button className="btn-ghost" onClick={async () => { await copy(JSON.stringify(await exportProfile(profile.id, { includeFiles: false }))); toast('Sicherung in Zwischenablage kopiert'); }}>📋 Als Text kopieren</button>
          <label className="btn-ghost cursor-pointer">⬆ Import<input type="file" accept=".json,application/json" className="hidden" onChange={(e) => doImport(e.target.files?.[0])} /></label>
        </div>
      </section>
      <section className="card space-y-2">
        <div className="flex items-center justify-between"><h2 className="h2">Versionen</h2><button className="btn-ghost text-xs" onClick={async () => { await takeSnapshot(profile.id, 'Manuell'); toast('Versionsstand gespeichert'); }}>＋ Jetzt sichern</button></div>
        <p className="muted text-xs">Automatisch einmal täglich, die letzten 10 werden behalten (ohne Dateiinhalte).</p>
        {snaps?.map((s) => (
          <div key={s.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2 text-sm dark:bg-white/5">
            <span>{new Date(s.at).toLocaleString('de-DE')} <span className="muted text-xs">· {s.reason}</span></span>
            <button className="text-xs text-violet-500" onClick={async () => { if (confirm('Auf diesen Stand zurücksetzen?')) { await restoreSnapshot(s.id); toast('Wiederhergestellt'); } }}>Wiederherstellen</button>
          </div>
        ))}
      </section>
      <section className="card space-y-2">
        <h2 className="h2">Lernstandsbericht</h2>
        <p className="muted text-xs">Für jeden anderen KI-Dienst: einfügen, und die KI kennt deinen Stand.</p>
        <div className="flex gap-2"><button className="btn-primary" onClick={async () => setReport(await buildReport(profile.id))}>Erstellen</button>{report && <button className="btn-ghost" onClick={async () => { await copy(report); toast('Kopiert'); }}>📋 Kopieren</button>}</div>
        {report && <textarea className="input h-60 font-mono text-xs" readOnly value={report} />}
      </section>
    </div>
  );
}
