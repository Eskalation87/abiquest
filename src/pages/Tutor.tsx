import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db/db';
import type { Chat } from '../db/types';
import { checkAchievements } from '../domain/actions';
import { QUICK_PROMPTS, tutorSystemPrompt } from '../ai/prompts';
import { Md } from '../ui/kit';
import { useAI } from '../ui/useAI';
import { useAIStatus } from '../ui/useAIStatus';
import { useApp } from '../ui/state';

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
    else { setSubjectId(arg); setChatId(null); }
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
    const mat = materials?.find((m) => m.id === materialId);
    let c: Chat = chat ?? { id: uid(), profileId: pid, subjectId: sid, title: text.slice(0, 60), messages: [], updatedAt: Date.now() };
    c = { ...c, messages: [...c.messages, { role: 'user', content: text.trim(), at: Date.now() }], updatedAt: Date.now() };
    await db.chats.put(c); setChatId(c.id);
    const system = tutorSystemPrompt({ profile, subject, topics, weakCards, materialText: mat?.text });
    const r = await run([{ role: 'system', content: system }, ...c.messages.slice(-20).map((m) => ({ role: m.role, content: m.content }))], 'explain');
    if (r) {
      c = { ...c, messages: [...c.messages, { role: 'assistant', content: r.text, at: Date.now(), provider: r.provider }], updatedAt: Date.now() };
      await db.chats.put(c);
    }
    checkAchievements(pid);
  };

  return (
    <div className="flex h-[calc(100vh-9rem)] flex-col md:h-[calc(100vh-4rem)]">
      {ui}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="h1 mr-auto">KI-Tutor</h1>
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
          <select className="input" value={materialId} onChange={(e) => setMaterialId(e.target.value)}><option value="">Kein Material</option>{materials?.filter((m) => m.text && (!subjectId || m.subjectId === subjectId)).map((m) => <option key={m.id} value={m.id}>📎 {m.name}</option>)}</select>
        </div>
      )}
      <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl bg-slate-100/60 p-3 dark:bg-white/[0.02]">
        {!chat?.messages.length && (
          <div className="py-8 text-center">
            <div className="text-4xl">🧑‍🏫</div>
            <p className="muted mx-auto mt-2 max-w-sm">Frag mich alles – ich erkläre Schritt für Schritt, mit Beispielen{profile.type === 'wfw' ? ' aus Spedition und Luftfracht' : ''}, und frage dich danach ab.</p>
          </div>
        )}
        {chat?.messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${m.role === 'user' ? 'bg-violet-600 text-white' : 'bg-white dark:bg-white/10'}`}>
              {m.role === 'assistant' ? <Md text={m.content} /> : <div className="whitespace-pre-wrap text-sm">{m.content}</div>}
              {m.provider && <div className="mt-1 text-[10px] opacity-50">{m.provider}</div>}
            </div>
          </div>
        ))}
        {busy && <div className="muted animate-pulse text-sm">Tutor denkt nach …{aiStatus && <span className="ml-1 text-xs">({aiStatus})</span>}</div>}
        <div ref={endRef} />
      </div>
      <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {QUICK_PROMPTS.map((q) => <button key={q} className="shrink-0 rounded-full border border-slate-300 px-3 py-1 text-xs hover:border-violet-500 dark:border-white/15" onClick={() => send(q)}>{q}</button>)}
      </div>
      <div className="mt-2 flex gap-2">
        <textarea className="input h-12 resize-none" placeholder="Deine Frage …" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <button className="btn-primary" disabled={busy || !input.trim()} onClick={() => send(input)}>➤</button>
      </div>
    </div>
  );
}
