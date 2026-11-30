import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db/db';
import type { Chat } from '../db/types';
import { checkAchievements } from '../domain/actions';
import { QUICK_PROMPTS, tutorSystemPrompt } from '../ai/prompts';
import { Md } from '../ui/kit';
import { formatSources, materialsFor, retrieve, sourceSummary } from '../domain/retrieval';
import { useAI } from '../ui/useAI';
import { useAIStatus } from '../ui/useAIStatus';
import { useApp } from '../ui/state';
import { loadStrengths } from '../domain/weakness';
import { langFor, MicButton, SpeakButton } from '../ui/speech';
import { catSound, KeetAvatar, TUTOR_NAME } from '../ui/Keet';
import { playMeow } from '../ui/meow';

export default function Tutor() {
  const { profile, arg } = useApp();
  const pid = profile.id;
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const chats = useLiveQuery(() => db.chats.where('profileId').equals(pid).reverse().sortBy('updatedAt'), [pid]);
  const materials = useLiveQuery(() => db.materials.where('profileId').equals(pid).toArray(), [pid]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string>('');
  const [materialId, setMaterialId] = useState<string>('');
  const [input, setInput] = useState('');
  const [showList, setShowList] = useState(false);
  const { run, busy, ui } = useAI();
  const aiStatus = useAIStatus();
  const endRef = useRef<HTMLDivElement>(null);
  const chat = chats?.find((c) => c.id === chatId);

  useEffect(() => {
    if (!arg) return;
    if (arg.startsWith('explain:')) { setChatId(null); setInput(`Ich habe diese Karteikarten falsch beantwortet. Erkläre mir die Inhalte bitte verständlich und frag mich danach kurz ab:\n- ${arg.slice(8).split(' || ').join('\n- ')}`); }
    else if (arg.startsWith('ask:')) { const [sid, ...rest] = arg.slice(4).split('|'); setChatId(null); setSubjectId(sid); setMaterialId(''); setInput(rest.join('|')); }
    else if (arg.startsWith('mat:')) { setSubjectId(''); setMaterialId(arg.slice(4)); setChatId(null); }
    else { setSubjectId(arg); setMaterialId(''); setChatId(null); }
  }, [arg]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat?.messages.length, busy]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    setInput('');
    const sid = chat?.subjectId ?? (subjectId || undefined);
    const subject = subjects?.find((s) => s.id === sid);
    const [topics, weakCards] = await Promise.all([
      sid ? db.topics.where('subjectId').equals(sid).toArray() : Promise.resolve([]),
      db.cards.where('profileId').equals(pid).filter((c) => c.lapses >= 2 && (!sid || c.subjectId === sid)).limit(8).toArray(),
    ]);
    const scope = chat ? chat.materialScope ?? '' : materialId;
    let c: Chat = chat ?? { id: uid(), profileId: pid, subjectId: sid, materialScope: scope, title: text.slice(0, 60), messages: [], updatedAt: Date.now() };
    c = { ...c, messages: [...c.messages, { role: 'user', content: text.trim(), at: Date.now() }], updatedAt: Date.now() };
    await db.chats.put(c); setChatId(c.id);
    // Unterlagen: passende Abschnitte zur Frage (inkl. der letzten Fragen, damit Rückfragen wie „einfacher bitte" funktionieren)
    const pool = scope === 'none' ? [] : scope ? (materials ?? []).filter((m) => m.id === scope && m.text) : materialsFor(materials ?? [], sid);
    const query = [...c.messages.filter((m) => m.role === 'user').slice(-3).map((m) => m.content), subject?.name ?? ''].join(' ');
    const found = pool.length ? retrieve(pool, query) : null;
    const st = await loadStrengths(pid);
    const weakTopics = st.weakTopics.filter((t) => !sid || t.subjectId === sid).slice(0, 5).map((t) => t.name);
    const system = tutorSystemPrompt({ profile, subject, topics, weakCards, weakTopics, sources: found?.chunks.length ? formatSources(found.chunks) : undefined, sourcesComplete: found?.complete });
    const r = await run([{ role: 'system', content: system }, ...c.messages.slice(-20).map((m) => ({ role: m.role, content: m.content }))], 'explain');
    if (r) {
      const at = Date.now();
      if (profile.settings.catSounds !== false) playMeow(catSound(at));
      c = { ...c, messages: [...c.messages, { role: 'assistant', content: r.text, at, provider: r.provider, sources: found ? sourceSummary(found.chunks) : [] }], updatedAt: Date.now() };
      await db.chats.put(c);
    }
    checkAchievements(pid);
  };

  return (
    <div className="flex h-[calc(100dvh-9.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col md:h-[calc(100dvh-4rem)]">
      {ui}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="h1 mr-auto flex items-center gap-2"><KeetAvatar size={36} /> {TUTOR_NAME}</h1>
        <button className="btn-ghost text-xs" onClick={() => setShowList(!showList)}>🗂 Verläufe</button>
        <button className="btn-ghost text-xs" onClick={() => { setChatId(null); setInput(''); }}>＋ Neu</button>
      </div>
      {showList && (
        <div className="card mb-3 max-h-56 space-y-1 overflow-y-auto">
          {chats?.length ? chats.map((c) => (
            <div key={c.id} className="flex items-center gap-2">
              <button className={`flex-1 truncate rounded-lg px-2 py-1 text-left text-sm ${c.id === chatId ? 'bg-violet-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-white/5'}`} onClick={() => { setChatId(c.id); setShowList(false); }}>{c.title}</button>
              <button className="text-xs text-red-500" onClick={() => db.chats.delete(c.id)}>✕</button>
            </div>)) : <p className="muted">Noch keine Gespräche.</p>}
        </div>
      )}
      {!chat && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <select className="input" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}><option value="">Alle Fächer</option>{subjects?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <select className="input" value={materialId} onChange={(e) => setMaterialId(e.target.value)}>
            <option value="">📚 Alle meine Unterlagen{subjectId ? ' (Fach)' : ''}</option>
            {materialsFor(materials ?? [], subjectId || undefined).map((m) => <option key={m.id} value={m.id}>📎 Nur: {m.name}</option>)}
            <option value="none">🚫 Ohne Unterlagen</option>
          </select>
        </div>
      )}
      {(() => {
        const scope = chat ? chat.materialScope ?? '' : materialId;
        const n = scope === 'none' ? 0 : scope ? 1 : materialsFor(materials ?? [], (chat?.subjectId ?? subjectId) || undefined).length;
        return scope === 'none'
          ? <p className="muted mb-2 text-xs">🚫 Ohne Unterlagen – {TUTOR_NAME} antwortet aus Allgemeinwissen.</p>
          : n ? <p className="mb-2 text-xs text-emerald-600 dark:text-emerald-400">📚 Antworten stützen sich auf {n === 1 ? '1 Dokument' : `${n} Dokumente`} aus deinen Unterlagen.</p>
            : <p className="mb-2 rounded-xl bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">Für {(chat?.subjectId ?? subjectId) ? 'dieses Fach' : 'dieses Profil'} gibt es noch keine Unterlagen mit Text. Lade sie unter 📎 Materialien hoch – bis dahin antwortet {TUTOR_NAME} aus Allgemeinwissen.</p>;
      })()}
      <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl bg-slate-100/60 p-3 dark:bg-white/[0.02]">
        {!chat?.messages.length && (
          <div className="py-8 text-center">
            <KeetAvatar size={88} className="mx-auto" />
            <div className="mt-2 font-semibold">{TUTOR_NAME}</div>
            <p className="muted mx-auto mt-1 max-w-sm">Frag mich alles – ich erkläre Schritt für Schritt, mit Beispielen{profile.type === 'wfw' ? ' aus Spedition und Luftfracht' : ''}, und frage dich danach ab.</p>
          </div>
        )}
        {chat?.messages.map((m, i) => (
          <div key={i} className={`flex items-end gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' && <KeetAvatar size={30} className="mb-1" />}
            <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${m.role === 'user' ? 'bg-violet-600 text-white' : 'bg-white dark:bg-white/10'}`}>
              {m.role === 'assistant' && <div className="mb-1 text-xs font-semibold text-violet-500">{TUTOR_NAME}</div>}
              {m.role === 'assistant' && <div className="text-sm italic text-violet-400">{catSound(m.at)}</div>}
              {m.role === 'assistant' ? <Md text={m.content} /> : <div className="whitespace-pre-wrap text-sm">{m.content}</div>}
              {m.role === 'assistant' && m.sources && (m.sources.length
                ? <div className="mt-2 border-t border-slate-200 pt-1 text-[11px] opacity-70 dark:border-white/10">📎 Quellen: {m.sources.join(' · ')}</div>
                : <div className="mt-2 text-[11px] opacity-60">ℹ️ Ohne Unterlagen beantwortet</div>)}
              {m.role === 'assistant' && <div className="mt-1 flex items-center gap-2 text-[10px] opacity-60"><SpeakButton text={`${catSound(m.at)} ${m.content}`} lang={langFor(subjects?.find((s) => s.id === chat?.subjectId)?.name)} />{m.provider && <span>{m.provider}</span>}</div>}
            </div>
          </div>
        ))}
        {busy && <div className="muted flex animate-pulse items-center gap-2 text-sm"><KeetAvatar size={30} />{TUTOR_NAME} denkt nach …{aiStatus && <span className="ml-1 text-xs">({aiStatus})</span>}</div>}
        <div ref={endRef} />
      </div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {QUICK_PROMPTS.map((q) => <button key={q} className="shrink-0 rounded-full border border-slate-300 px-3 py-1 text-xs hover:border-violet-500 dark:border-white/15" onClick={() => send(q)}>{q}</button>)}
      </div>
      <div className="mt-2 flex gap-2">
        <textarea className="input h-12 resize-none" placeholder="Deine Frage …" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <MicButton lang={langFor(subjects?.find((s) => s.id === (chat?.subjectId ?? subjectId))?.name)} value={input} onText={setInput} />
        <button className="btn-primary" disabled={busy || !input.trim()} onClick={() => send(input)}>➤</button>
      </div>
    </div>
  );
}
