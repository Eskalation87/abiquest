import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { AIConfig, AITask } from '../db/types';
import { allProviders, cleanKey, DEFAULT_AI, EXTERNAL_TARGETS, saveAIConfig, setAIStatus, type AIProvider } from '../ai/providers';
import { isSealed, openKeys, seal } from '../ai/secrets';
import { deleteProfile, downloadJson, exportProfile, importProfile, restoreSnapshot, saveBackupFile, storageStatus, takeSnapshot, validateBackup } from '../domain/backup';
import { hashPin } from '../domain/profiles';
import { buildReport } from '../domain/report';
import { BUNDESLAENDER } from '../domain/curriculum';
import { copy } from '../ui/kit';
import { useApp } from '../ui/state';
import { playMeow } from '../ui/meow';
import { Reminders } from '../ui/Reminders';
import { CAT_SOUNDS } from '../ui/Keet';
import { useAIStatus } from '../ui/useAIStatus';

export default function Settings() {
  const { arg, startTour } = useApp();
  const [tab, setTab] = useState<'profil' | 'ki' | 'backup'>(arg === 'ki' ? 'ki' : 'profil');
  return (
    <div className="space-y-4">
      <h1 className="h1">Einstellungen</h1>
      <p className="muted -mt-2 text-xs">Version {__BUILD__}</p>
      <div className="flex flex-wrap gap-2">{(['profil', 'ki', 'backup'] as const).map((t) => <button key={t} onClick={() => setTab(t)} className={`btn ${tab === t ? 'bg-violet-600 text-white' : 'btn-ghost'}`}>{t === 'profil' ? '👤 Profil' : t === 'ki' ? '🤖 KI-Anbieter' : '💾 Backup'}</button>)}<button className="btn btn-ghost" onClick={startTour}>🎓 Tutorial</button></div>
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
      <div className="flex items-center justify-between gap-3">
        <div><span className="label !mb-0">🐱 Katzenlaute von Prof. Dr. Keet</span><p className="muted text-xs">Kurzes Miauen, wenn eine Antwort kommt. Bei aktivem Stumm-Schalter bleibt das iPhone still.</p></div>
        <div className="flex shrink-0 items-center gap-2">
          {profile.settings.catSounds !== false && <button className="btn-ghost !px-3 text-xs" aria-label="Probehören" onClick={() => playMeow(CAT_SOUNDS[Math.floor(Math.random() * CAT_SOUNDS.length)])}>▶︎</button>}
          <button role="switch" aria-checked={profile.settings.catSounds !== false} aria-label="Katzenlaute" onClick={() => up({ settings: { ...profile.settings, catSounds: profile.settings.catSounds === false } })}
            className={`relative h-7 w-12 rounded-full transition ${profile.settings.catSounds !== false ? 'bg-violet-600' : 'bg-slate-300 dark:bg-white/15'}`}>
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${profile.settings.catSounds !== false ? 'left-6' : 'left-1'}`} />
          </button>
        </div>
      </div>
      <Reminders />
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

  const [provs, setProvs] = useState<AIProvider[]>([]);
  const check = async () => {
    if (!cfg) return;
    const list = allProviders(cfg, await openKeys(cfg));
    setProvs(list);
    for (const p of list) {
      setStatus((s) => ({ ...s, [p.id]: 'checking' }));
      const ok = await p.isAvailable();
      setStatus((s) => ({ ...s, [p.id]: ok }));
      if (ok) p.listModels().then((m) => setModels((x) => ({ ...x, [p.id]: m }))).catch(() => {});
    }
  };
  useEffect(() => { if (cfg) check(); }, [cfg?.proxyUrl, cfg?.ollamaUrl, cfg?.geminiKey, cfg?.anthropicKey, cfg?.openaiKey, cfg?.compatKey, cfg?.compatBaseUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cfg) return null;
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
          <div><label className="label">Proxy-Adresse (lokal oder Cloudflare)</label><input className="input" defaultValue={cfg.proxyUrl} autoCapitalize="off" autoCorrect="off" onBlur={(e) => set({ proxyUrl: e.target.value.trim().replace(/\/$/, '') })} /></div>
          <div><label className="label">Proxy-Zugangs-Token</label><input className="input" type="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder={cfg.proxyToken ? '•••••• gespeichert' : 'nur für Cloudflare-Worker'} onBlur={async (e) => { const v = e.target.value.trim(); if (v) { await set({ proxyToken: await seal(v) }); e.target.value = ''; check(); } }} /></div>
          <div><label className="label">Ollama-Adresse</label><input className="input" defaultValue={cfg.ollamaUrl} onBlur={(e) => set({ ollamaUrl: e.target.value.replace(/\/$/, '') })} /></div>
        </div>
        <KeysSection cfg={cfg} onSaved={check} />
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
        <p className="muted text-xs">Gesamt: {usage.filter((u) => u.ok).length} erfolgreiche Anfragen · {usage.filter((u) => !u.ok).length} Fehler · {tokens.toLocaleString('de-DE')} Tokens. Im Extern-Modus (Kopieren) und mit Ollama fallen keine API-Kosten an.</p>
        <UsageCosts cfg={cfg} />
        <div className="max-h-48 space-y-1 overflow-y-auto text-xs">{usage.slice(0, 50).map((u, i) => (
          <div key={i} className={`rounded p-1.5 ${u.ok ? 'bg-slate-50 dark:bg-white/5' : 'bg-red-500/10 text-red-500'}`}>{new Date(u.at).toLocaleString('de-DE')} · {u.provider}/{u.model} {u.ok ? `· ${(u.inTok ?? 0) + (u.outTok ?? 0)} Tok.` : `· ${u.error}`}</div>
        ))}</div>
      </section>
    </div>
  );
}


type KeyProvider = 'gemini' | 'anthropic' | 'openai' | 'compatible';
const KEY_INFO: Record<KeyProvider, { title: string; field: 'geminiKey' | 'anthropicKey' | 'openaiKey' | 'compatKey'; placeholder: string; help: string }> = {
  gemini: { title: 'Google Gemini', field: 'geminiKey', placeholder: 'AIza…', help: 'Kostenlos über aistudio.google.com. Im kostenlosen Tarif darf Google Eingaben zur Produktverbesserung nutzen.' },
  anthropic: { title: 'Anthropic Claude', field: 'anthropicKey', placeholder: 'sk-ant-…', help: 'Mit Guthaben über console.anthropic.com (Abrechnung nach Verbrauch; Claude Pro ist kein API-Zugang). Ausgabenlimit in der Konsole setzen.' },
  openai: { title: 'OpenAI', field: 'openaiKey', placeholder: 'sk-…', help: 'Mit Guthaben über platform.openai.com (ChatGPT Plus ist kein API-Zugang). Ausgabenlimit setzen.' },
  compatible: { title: 'OpenAI-kompatibel (OpenRouter, Groq, Mistral …)', field: 'compatKey', placeholder: 'Schlüssel (falls nötig)', help: 'Adresse der Schnittstelle und Modellname angeben, z. B. https://openrouter.ai/api/v1. Manche Anbieter haben kostenlose Modelle.' },
};

/** Bereich für API-Schlüssel: verschlüsselt speichern und sofort testen. */
function KeysSection({ cfg, onSaved }: { cfg: AIConfig; onSaved: () => void }) {
  const [open, setOpen] = useState<KeyProvider | null>(null);
  // Ältere Versionen speicherten den Gemini-Schlüssel unverschlüsselt → einmalig verschlüsseln
  useEffect(() => { if (cfg.geminiKey && !isSealed(cfg.geminiKey)) seal(cfg.geminiKey).then((v) => { if (v !== cfg.geminiKey) void saveAIConfig({ geminiKey: v }); }); }, [cfg.geminiKey]);
  return (
    <div className="space-y-2">
      <div className="label">API-Schlüssel (optional)</div>
      {(Object.keys(KEY_INFO) as KeyProvider[]).map((p) => {
        const has = !!cfg[KEY_INFO[p].field] || (p === 'compatible' && !!cfg.compatBaseUrl);
        return (
          <div key={p} className="rounded-xl border border-slate-200 dark:border-white/10">
            <button className="flex w-full items-center justify-between px-3 py-2 text-left text-sm" onClick={() => setOpen(open === p ? null : p)}>
              <span>{has ? '🔑' : '➕'} {KEY_INFO[p].title}</span><span className="muted text-xs">{has ? 'hinterlegt' : 'einrichten'} {open === p ? '▲' : '▼'}</span>
            </button>
            {open === p && <div className="border-t border-slate-200 p-3 dark:border-white/10"><KeyField provider={p} cfg={cfg} onSaved={onSaved} /></div>}
          </div>
        );
      })}
      <p className="muted text-xs">🔐 Schlüssel werden auf diesem Gerät verschlüsselt gespeichert (nicht exportierbarer Geräteschlüssel) und sind nicht in Sicherungen enthalten. Sie gehen nur direkt an den jeweiligen Anbieter. Wer gar keine Schlüssel auf dem Handy haben will: Proxy-Adresse eines eigenen Cloudflare-Workers eintragen (<a className="text-violet-500 underline" href="https://github.com/Eskalation87/abiquest/blob/main/docs/CLOUDFLARE.md" target="_blank" rel="noreferrer">Anleitung</a>).</p>
    </div>
  );
}

function KeyField({ provider, cfg, onSaved }: { provider: KeyProvider; cfg: AIConfig; onSaved: () => void }) {
  const info = KEY_INFO[provider];
  const [val, setVal] = useState('');
  const [base, setBase] = useState(cfg.compatBaseUrl ?? '');
  const [model, setModel] = useState(cfg.compatModel ?? '');
  const [state, setState] = useState<{ kind: 'idle' | 'busy' | 'ok' | 'err'; msg?: string }>({ kind: 'idle' });
  const status = useAIStatus();
  const stored = !!cfg[info.field];

  const saveAndTest = async () => {
    const key = cleanKey(val);
    setState({ kind: 'busy' });
    const patch: Partial<AIConfig> = { selectedProvider: provider, selectedModel: '', mode: cfg.mode === 'manual' ? 'manual' : 'auto' };
    if (key) patch[info.field] = await seal(key);
    if (provider === 'gemini' && key) { patch.geminiModel = undefined; patch.geminiBlocked = []; }
    if (provider === 'compatible') { patch.compatBaseUrl = base.trim().replace(/\/$/, '') || undefined; patch.compatModel = model.trim() || undefined; }
    if (!key && !stored && provider !== 'compatible') { setState({ kind: 'err', msg: 'Bitte einen Schlüssel einfügen.' }); return; }
    await saveAIConfig(patch);
    setVal('');
    try {
      const next = { ...cfg, ...patch } as AIConfig;
      const p = allProviders(next, await openKeys(next)).find((x) => x.id === provider);
      if (!p?.direct) throw new Error('Anbieter konnte nicht eingerichtet werden (Adresse prüfen).');
      const r = await p.chat({ messages: [{ role: 'user', content: 'Antworte nur mit: OK' }], temperature: 0, task: 'explain', timeoutMs: 25000 });
      setState({ kind: 'ok', msg: `Verbunden ✓ Modell ${r.model} antwortet („${r.text.trim().slice(0, 30)}"). Modus „Automatisch" ist aktiv, ${info.title} ist Standard.` });
    } catch (e) { setState({ kind: 'err', msg: (e as Error).message }); }
    setAIStatus('');
    onSaved();
  };
  const remove = async () => {
    if (!confirm(`${info.title}-Schlüssel entfernen?`)) return;
    const patch: Partial<AIConfig> = { [info.field]: undefined };
    if (provider === 'compatible') { patch.compatBaseUrl = undefined; patch.compatModel = undefined; }
    if (cfg.selectedProvider === provider) patch.selectedProvider = 'external';
    await saveAIConfig(patch); setState({ kind: 'idle' }); onSaved();
  };
  return (
    <div className="space-y-2">
      {provider === 'compatible' && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input text-xs" placeholder="https://openrouter.ai/api/v1" value={base} onChange={(e) => setBase(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
          <input className="input text-xs" placeholder="Modellname, z. B. meta-llama/…:free" value={model} onChange={(e) => setModel(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </div>
      )}
      <div className="flex gap-2">
        <input className="input min-w-0 flex-1 font-mono text-xs" type="text" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
          placeholder={stored ? '•••••• gespeichert – zum Ersetzen neu einfügen' : info.placeholder} value={val} onChange={(e) => setVal(e.target.value)} />
        <button className="btn shrink-0 bg-violet-600 text-white" disabled={state.kind === 'busy'} onClick={saveAndTest}>{state.kind === 'busy' ? '⏳' : stored && !val ? 'Testen' : 'Speichern & testen'}</button>
      </div>
      {state.kind === 'busy' && <p className="muted animate-pulse text-xs">{status || 'Verbinde …'}</p>}
      {state.msg && <p className={`text-xs ${state.kind === 'ok' ? 'text-emerald-500' : 'text-red-500'}`}>{state.msg}</p>}
      <p className="muted text-xs">{info.help}</p>
      {(stored || (provider === 'compatible' && cfg.compatBaseUrl)) && <button className="text-xs text-red-500" onClick={remove}>Schlüssel entfernen</button>}
    </div>
  );
}

/** Nutzung und geschätzte Kosten des laufenden Monats je Anbieter (Preise selbst eintragbar). */
function UsageCosts({ cfg }: { cfg: AIConfig }) {
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const rows = new Map<string, { n: number; inTok: number; outTok: number; err: number }>();
  for (const u of cfg.usage) {
    if (u.at < month.getTime()) continue;
    const r = rows.get(u.provider) ?? { n: 0, inTok: 0, outTok: 0, err: 0 };
    if (u.ok) { r.n++; r.inTok += u.inTok ?? 0; r.outTok += u.outTok ?? 0; } else r.err++;
    rows.set(u.provider, r);
  }
  const price = (p: string) => cfg.prices?.[p] ?? (p === 'gemini' ? { in: 0, out: 0 } : undefined);
  const cost = (p: string, r: { inTok: number; outTok: number }) => { const pr = price(p); return pr ? (r.inTok * pr.in + r.outTok * pr.out) / 1e6 : undefined; };
  const total = [...rows].reduce((a, [p, r]) => a + (cost(p, r) ?? 0), 0);
  const setPrice = (p: string, k: 'in' | 'out', v: string) => saveAIConfig({ prices: { ...cfg.prices, [p]: { ...(price(p) ?? { in: 0, out: 0 }), [k]: Math.max(0, parseFloat(v.replace(',', '.')) || 0) } } });
  if (!rows.size) return <p className="muted text-xs">Diesen Monat noch keine KI-Anfragen über eine Schnittstelle.</p>;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto"><table className="w-full text-xs">
        <thead><tr className="muted text-left"><th className="py-1">Anbieter</th><th>Anfragen</th><th>Tokens ein/aus</th><th>€ je 1 Mio. ein/aus</th><th className="text-right">Kosten</th></tr></thead>
        <tbody>{[...rows].map(([p, r]) => {
          const c = cost(p, r);
          return (
            <tr key={p} className="border-t border-slate-200 dark:border-white/10">
              <td className="py-1">{p}{r.err ? <span className="text-red-500"> · {r.err} Fehler</span> : null}</td>
              <td>{r.n}</td>
              <td>{r.inTok.toLocaleString('de-DE')} / {r.outTok.toLocaleString('de-DE')}</td>
              <td><input className="input !w-14 !px-1 !py-0.5 text-xs" inputMode="decimal" defaultValue={price(p)?.in ?? ''} placeholder="–" onBlur={(e) => setPrice(p, 'in', e.target.value)} /> / <input className="input !w-14 !px-1 !py-0.5 text-xs" inputMode="decimal" defaultValue={price(p)?.out ?? ''} placeholder="–" onBlur={(e) => setPrice(p, 'out', e.target.value)} /></td>
              <td className="text-right">{c != null ? `${c.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €` : 'Preis eintragen'}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <p className="text-sm font-semibold">Geschätzt diesen Monat: {total.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €</p>
      <p className="muted text-xs">Preise je Modell stehen auf der Preisseite des Anbieters – hier je Anbieter eintragen (€ je 1 Mio. Tokens). Gemini im kostenlosen Tarif = 0 €. Maßgeblich ist immer die Abrechnung des Anbieters.</p>
    </div>
  );
}

function BackupSettings() {
  const { profile, toast } = useApp();
  const snaps = useLiveQuery(() => db.snapshots.where('profileId').equals(profile.id).reverse().sortBy('at'), [profile.id]);
  const [report, setReport] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof storageStatus>>>();
  useEffect(() => { storageStatus().then(setStatus); }, []);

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
        <p className="muted text-sm">Alles wird automatisch auf diesem Gerät gespeichert. Sichere zusätzlich regelmäßig eine Datei außerhalb der App – auf dem iPhone über „In Dateien sichern“ → iCloud Drive. So bleibt dein Lernstand auch bei Handywechsel oder Löschen der App erhalten.</p>
        <ul className="space-y-1 text-sm">
          <li>{status?.persisted ? '✅ Dauerhafter Speicher aktiv – das Gerät löscht die Daten nicht von selbst' : status?.persisted === false ? '⚠️ Dauerhafter Speicher nicht bestätigt – App über „Zum Home-Bildschirm“ installieren und regelmäßig sichern' : '…'}</li>
          <li>{profile.lastExportAt ? `💾 Letzte Sicherung: ${new Date(profile.lastExportAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}` : '💾 Noch keine Sicherung außerhalb der App'}</li>
          {status?.usedMB != null && <li className="muted text-xs">Belegt: {status.usedMB < 1 ? '< 1' : Math.round(status.usedMB)} MB</li>}
        </ul>
        <button className="btn-primary w-full sm:w-auto" disabled={busy} onClick={async () => { setBusy(true); try { if (await saveBackupFile(profile.id)) toast('✅ Sicherung gespeichert'); } catch (e) { toast('Sicherung fehlgeschlagen: ' + (e as Error).message); } finally { setBusy(false); } }}>{busy ? '⏳ Wird erstellt …' : '📤 Sicherung in Dateien / iCloud speichern'}</button>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={async () => { if (await saveBackupFile(profile.id, { includeFiles: false })) toast('✅ Kleine Sicherung gespeichert'); }}>⬇ Klein (ohne Dateien)</button>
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
