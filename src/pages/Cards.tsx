import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { Card } from '../db/types';
import { addCards, finishSession, gradeCard } from '../domain/actions';
import { parseCardLines } from '../domain/srs';
import { cardsPrompt } from '../ai/prompts';
import { Bar, Empty, Md } from '../ui/kit';
import { useAI } from '../ui/useAI';
import { useApp } from '../ui/state';

export default function Cards() {
  const { profile, arg } = useApp();
  const pid = profile.id;
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const cards = useLiveQuery(() => db.cards.where('profileId').equals(pid).toArray(), [pid]);
  const [view, setView] = useState<{ kind: 'overview' } | { kind: 'review'; subjectId?: string } | { kind: 'new'; subjectId?: string; topicId?: string } | { kind: 'list'; subjectId: string }>({ kind: 'overview' });

  useEffect(() => {
    if (!arg) return;
    const [k, s, t] = arg.split(':');
    if (k === 'review') setView({ kind: 'review', subjectId: s });
    if (k === 'new') setView({ kind: 'new', subjectId: s, topicId: t });
  }, [arg]);

  if (!subjects || !cards) return null;
  const now = Date.now();

  if (view.kind === 'review') return <Review subjectId={view.subjectId} onDone={() => setView({ kind: 'overview' })} />;
  if (view.kind === 'new') return <NewCards subjectId={view.subjectId ?? subjects[0]?.id} topicId={view.topicId} onDone={() => setView({ kind: 'overview' })} />;
  if (view.kind === 'list') return <CardList subjectId={view.subjectId} onBack={() => setView({ kind: 'overview' })} />;

  const dueAll = cards.filter((c) => c.due <= now).length;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="h1">Karteikarten</h1><button className="btn-primary" disabled={!subjects.length} onClick={() => setView({ kind: 'new' })}>＋ Karten</button></div>
      <button disabled={!dueAll} onClick={() => setView({ kind: 'review' })} className="w-full rounded-3xl bg-gradient-to-r from-violet-600 to-fuchsia-600 p-5 text-left text-white shadow-lg disabled:opacity-50">
        <div className="text-sm opacity-90">Spaced Repetition</div>
        <div className="text-2xl font-black">{dueAll ? `${dueAll} Karten fällig – los geht's` : 'Alles wiederholt 🎉'}</div>
        <div className="text-xs opacity-90">Nur fällige Karten geben XP. Ab 10 Karten zählt die Runde als Lerneinheit.</div>
      </button>
      {!subjects.length ? <Empty icon="📚" text="Lege zuerst im Lernbereich ein Fach an." /> : (
        <div className="grid gap-3 sm:grid-cols-2">
          {subjects.map((s) => {
            const sc = cards.filter((c) => c.subjectId === s.id);
            const due = sc.filter((c) => c.due <= now).length;
            const mature = sc.filter((c) => c.interval >= 21).length;
            return (
              <div key={s.id} className="card min-w-0">
                <div className="flex items-center justify-between gap-2"><b className="truncate text-sm">{s.name}</b><span className="text-xs font-bold text-violet-500">{due} fällig</span></div>
                <div className="mt-2"><Bar value={sc.length ? mature / sc.length : 0} color="bg-emerald-500" /></div>
                <div className="muted mt-1 text-xs">{sc.length} Karten · {mature} gefestigt</div>
                <div className="mt-3 flex gap-2">
                  <button className="btn-primary !px-3 !py-1.5 text-xs" disabled={!due} onClick={() => setView({ kind: 'review', subjectId: s.id })}>Lernen</button>
                  <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setView({ kind: 'new', subjectId: s.id })}>＋</button>
                  <button className="btn-ghost !px-3 !py-1.5 text-xs" disabled={!sc.length} onClick={() => setView({ kind: 'list', subjectId: s.id })}>Verwalten</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Review({ subjectId, onDone }: { subjectId?: string; onDone: () => void }) {
  const { profile, go } = useApp();
  const [queue, setQueue] = useState<Card[] | null>(null);
  const [i, setI] = useState(0);
  const [show, setShow] = useState(false);
  const [results, setResults] = useState<{ cardId: string; grade: number; wasDue: boolean }[]>([]);
  const [finished, setFinished] = useState<number | null>(null);

  useEffect(() => {
    db.cards.where('[profileId+due]').between([profile.id, 0], [profile.id, Date.now()]).toArray().then((cs) => {
      const list = cs.filter((c) => !subjectId || c.subjectId === subjectId).sort((a, b) => a.due - b.due).slice(0, 50);
      setQueue(list);
    });
  }, [profile.id, subjectId]);

  const grade = async (g: 0 | 1 | 2 | 3) => {
    if (!queue) return;
    const c = queue[i];
    const wasDue = c.due <= Date.now();
    await gradeCard(profile.id, c, g);
    const res = [...results, { cardId: c.id, grade: g, wasDue }];
    setResults(res);
    let q = queue;
    if (g === 0) q = [...queue, { ...c, due: Date.now() + 60_000 }]; // falsch → am Ende nochmal
    setQueue(q); setShow(false);
    if (i + 1 >= q.length) setFinished(await finishSession(profile.id, res, subjectId));
    else setI(i + 1);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (finished != null) return;
      if (e.key === ' ') { e.preventDefault(); setShow(true); }
      if (show && ['1', '2', '3', '4'].includes(e.key)) grade((+e.key - 1) as 0 | 1 | 2 | 3);
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  });

  if (!queue) return null;
  if (!queue.length) return <Empty icon="🎉" text="Keine fälligen Karten."><button className="btn-ghost" onClick={onDone}>Zurück</button></Empty>;
  if (finished != null) {
    const good = results.filter((r) => r.grade >= 2).length;
    const wrong = [...new Set(results.filter((r) => r.grade === 0).map((r) => r.cardId))];
    return (
      <div className="card space-y-3 text-center">
        <div className="text-5xl">🏁</div><h2 className="h1">Runde geschafft</h2>
        <p className="muted">{results.length} Antworten · {Math.round((good / results.length) * 100)} % gut{finished ? ` · +${finished} Bonus-XP` : ''}</p>
        {wrong.length > 0 && <div className="text-left"><div className="label">Fehleranalyse – {wrong.length} Karte(n) falsch</div>
          {wrong.slice(0, 5).map((id) => { const c = queue.find((x) => x.id === id)!; return <div key={id} className="mb-1 rounded-lg bg-red-500/10 p-2 text-sm">{c.front}</div>; })}
          <button className="btn-ghost mt-2 w-full" onClick={() => go('tutor', 'explain:' + wrong.map((id) => queue.find((x) => x.id === id)!.front).join(' || '))}>💬 Tutor erklärt meine Fehler</button>
        </div>}
        <button className="btn-primary w-full" onClick={onDone}>Fertig</button>
      </div>
    );
  }
  const c = queue[i];
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center gap-3"><button className="text-sm text-violet-500" onClick={onDone}>✕</button><div className="flex-1"><Bar value={i / queue.length} /></div><span className="muted text-xs">{i + 1}/{queue.length}</span></div>
      <div className="card min-h-[260px] cursor-pointer select-none p-6" onClick={() => setShow(true)}>
        <div className="label">Frage</div>
        <Md text={c.front} />
        {show ? <><hr className="my-4 border-slate-200 dark:border-white/10" /><div className="label">Antwort</div><Md text={c.back} /></> : <p className="muted mt-10 text-center">Erst selbst überlegen (Active Recall) – dann tippen oder Leertaste</p>}
      </div>
      {show ? (
        <div className="grid grid-cols-4 gap-2">
          {[['Nochmal', 'bg-red-500'], ['Schwer', 'bg-amber-500'], ['Gut', 'bg-emerald-500'], ['Leicht', 'bg-sky-500']].map(([l, col], g) => (
            <button key={l} onClick={() => grade(g as 0 | 1 | 2 | 3)} className={`btn ${col} !py-3 text-white`}>{l}</button>
          ))}
        </div>
      ) : <button className="btn-primary w-full !py-3" onClick={() => setShow(true)}>Antwort zeigen</button>}
    </div>
  );
}

function NewCards({ subjectId, topicId, onDone }: { subjectId?: string; topicId?: string; onDone: () => void }) {
  const { profile, toast } = useApp();
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(profile.id).sortBy('order'), [profile.id]);
  const [sid, setSid] = useState(subjectId ?? '');
  const topics = useLiveQuery(() => (sid ? db.topics.where('subjectId').equals(sid).toArray() : []), [sid]);
  const [tid, setTid] = useState(topicId ?? '');
  const [front, setFront] = useState(''); const [back, setBack] = useState('');
  const [bulk, setBulk] = useState('');
  const { run, busy, ui } = useAI();
  const parsed = useMemo(() => parseCardLines(bulk), [bulk]);
  useEffect(() => { if (!sid && subjects?.[0]) setSid(subjects[0].id); }, [subjects, sid]);

  const save = async (items: { front: string; back: string }[]) => {
    if (!sid || !items.length) return;
    const n = await addCards(profile.id, sid, items, tid || undefined);
    toast(`${n} Karte(n) gespeichert`);
  };
  const gen = async () => {
    const s = subjects?.find((x) => x.id === sid); const t = topics?.find((x) => x.id === tid);
    const r = await run([{ role: 'user', content: cardsPrompt(s?.name ?? '', t?.name ?? s?.name ?? '') }], 'cards');
    if (r) setBulk(r.text);
  };

  return (
    <div className="space-y-4">
      {ui}
      <button className="text-sm text-violet-500" onClick={onDone}>← Karteikarten</button>
      <h1 className="h1">Karten erstellen</h1>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Fach</label><select className="input" value={sid} onChange={(e) => { setSid(e.target.value); setTid(''); }}>{subjects?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="label">Thema</label><select className="input" value={tid} onChange={(e) => setTid(e.target.value)}><option value="">– ohne –</option>{topics?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      </div>
      <section className="card space-y-2">
        <h2 className="h2">Einzelne Karte</h2>
        <textarea className="input h-20" placeholder="Frage / Begriff" value={front} onChange={(e) => setFront(e.target.value)} />
        <textarea className="input h-24" placeholder="Antwort / Definition" value={back} onChange={(e) => setBack(e.target.value)} />
        <button className="btn-primary" disabled={!front.trim() || !back.trim()} onClick={async () => { await save([{ front, back }]); setFront(''); setBack(''); }}>Speichern</button>
      </section>
      <section className="card space-y-2">
        <div className="flex items-center justify-between"><h2 className="h2">Viele auf einmal</h2><button className="btn-ghost text-xs" disabled={busy} onClick={gen}>✨ Mit KI erzeugen</button></div>
        <p className="muted text-xs">Eine Karte pro Zeile: <code>Frage | Antwort</code> – oder ein JSON-Array von einer KI einfügen.</p>
        <textarea className="input h-40 font-mono text-xs" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Deckungsbeitrag | Erlös minus variable Kosten\nIncoterm FCA | Free Carrier – Übergabe an Frachtführer am benannten Ort'} />
        <button className="btn-primary" disabled={!parsed.length} onClick={async () => { await save(parsed); setBulk(''); }}>{parsed.length} Karte(n) übernehmen</button>
      </section>
    </div>
  );
}

function CardList({ subjectId, onBack }: { subjectId: string; onBack: () => void }) {
  const cards = useLiveQuery(() => db.cards.where('subjectId').equals(subjectId).toArray(), [subjectId]);
  const [q, setQ] = useState('');
  const list = (cards ?? []).filter((c) => (c.front + c.back).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.lapses - a.lapses);
  return (
    <div className="space-y-3">
      <button className="text-sm text-violet-500" onClick={onBack}>← Karteikarten</button>
      <input className="input" placeholder="Suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
      {list.map((c) => (
        <div key={c.id} className="card space-y-2">
          <textarea className="input h-16 text-sm" defaultValue={c.front} onBlur={(e) => db.cards.update(c.id, { front: e.target.value })} />
          <textarea className="input h-16 text-sm" defaultValue={c.back} onBlur={(e) => db.cards.update(c.id, { back: e.target.value })} />
          <div className="muted flex items-center justify-between text-xs"><span>Intervall {c.interval} T. · {c.lapses}× falsch · fällig {new Date(c.due).toLocaleDateString('de-DE')}</span><button className="text-red-500" onClick={() => confirm('Karte löschen?') && db.cards.delete(c.id)}>Löschen</button></div>
        </div>
      ))}
    </div>
  );
}
