import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { Card } from '../db/types';
import { addCards, finishSession, gradeCard } from '../domain/actions';
import { parseCardLines } from '../domain/srs';
import { cardsFromTextPrompt, cardsPrompt } from '../ai/prompts';
import { formatSources, materialsFor, retrieve, sourceSummary, studySections, textQuality } from '../domain/retrieval';
import { Bar, Empty, Md } from '../ui/kit';
import { useAI } from '../ui/useAI';
import { useAIStatus } from '../ui/useAIStatus';
import { ask, CARD_SCHEMA } from '../ai/providers';
import { chapterOfPage, firstPage } from '../domain/toc';
import { sourceForTopic } from '../domain/study';
import { useApp } from '../ui/state';

export default function Cards() {
  const { profile, arg } = useApp();
  const pid = profile.id;
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const cards = useLiveQuery(() => db.cards.where('profileId').equals(pid).toArray(), [pid]);
  const [view, setView] = useState<{ kind: 'overview' } | { kind: 'review'; subjectId?: string } | { kind: 'new'; subjectId?: string; topicId?: string; materialId?: string } | { kind: 'list'; subjectId: string }>({ kind: 'overview' });

  useEffect(() => {
    if (!arg) return;
    const [k, s, t, m] = arg.split(':');
    if (k === 'review') setView({ kind: 'review', subjectId: s });
    if (k === 'new') setView({ kind: 'new', subjectId: s || undefined, topicId: t || undefined, materialId: m || undefined });
  }, [arg]);

  if (!subjects || !cards) return null;
  const now = Date.now();

  if (view.kind === 'review') return <Review subjectId={view.subjectId} onDone={() => setView({ kind: 'overview' })} />;
  if (view.kind === 'new') return <NewCards subjectId={view.subjectId ?? subjects[0]?.id} topicId={view.topicId} materialId={view.materialId} onDone={() => setView({ kind: 'overview' })} />;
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
        {show ? <><hr className="my-4 border-slate-200 dark:border-white/10" /><div className="label">Antwort</div><Md text={c.back} />{c.source && <div className="muted mt-3 text-xs">📎 {c.source}</div>}</> : <p className="muted mt-10 text-center">Erst selbst überlegen (Active Recall) – dann tippen oder Leertaste</p>}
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

function NewCards({ subjectId, topicId, materialId, onDone }: { subjectId?: string; topicId?: string; materialId?: string; onDone: () => void }) {
  const { profile, toast } = useApp();
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(profile.id).sortBy('order'), [profile.id]);
  const materials = useLiveQuery(() => db.materials.where('profileId').equals(profile.id).toArray(), [profile.id]);
  const [sid, setSid] = useState(subjectId ?? '');
  const topics = useLiveQuery(() => (sid ? db.topics.where('subjectId').equals(sid).toArray() : []), [sid]);
  const [tid, setTid] = useState(topicId ?? '');
  const [mid, setMid] = useState(materialId ?? '');
  const [sec, setSec] = useState(0);
  const [count, setCount] = useState(12);
  const [front, setFront] = useState(''); const [back, setBack] = useState('');
  const [bulk, setBulk] = useState('');
  const [draft, setDraft] = useState<{ front: string; back: string; source?: string; materialId?: string; topicId?: string }[]>([]);
  const [draftSection, setDraftSection] = useState<{ mid: string; sec: number } | null>(null);
  const { run, busy, ui } = useAI();
  const aiStatus = useAIStatus();
  const parsed = useMemo(() => parseCardLines(bulk), [bulk]);
  useEffect(() => { if (!sid && subjects?.[0]) setSid(subjects[0].id); }, [subjects, sid]);

  const docs = useMemo(() => materialsFor(materials ?? [], sid || undefined), [materials, sid]);
  // Material aus „🃏 Karten" im Materialbereich: Fach automatisch passend setzen
  useEffect(() => {
    const m = materials?.find((x) => x.id === materialId);
    if (m?.subjectId) setSid(m.subjectId);
  }, [materials, materialId]);
  useEffect(() => {
    const pre = materials?.find((x) => x.id === materialId);
    if (pre && mid === materialId && pre.subjectId && pre.subjectId !== sid) return; // Fach wird gleich umgestellt
    if (docs.length && !docs.some((d) => d.id === mid)) { setMid(docs[0].id); setSec(0); }
  }, [docs, mid, materials, materialId, sid]);
  const doc = docs.find((d) => d.id === mid);
  const sections = useMemo(() => (doc ? studySections(doc) : []), [doc]);
  const nextOpen = (d = doc) => { const done = new Set(d?.cardSections ?? []); return Math.max(0, sections.findIndex((_, i) => !done.has(i))); };
  // Thema mit Kapitel aus dem Inhaltsverzeichnis → passendes Heft und ersten Abschnitt des Kapitels vorwählen
  const chapter = useMemo(() => {
    for (const m of docs) { const c = m.chapters?.find((x) => x.topicId === tid); if (c) return { m, c }; }
    return undefined;
  }, [docs, tid]);
  useEffect(() => { if (chapter && chapter.m.id !== mid) setMid(chapter.m.id); }, [chapter?.m.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (chapter && chapter.m.id === doc?.id) {
      const k = sections.findIndex((p) => { const f = firstPage(p.pages); return f >= chapter.c.from && f <= chapter.c.to; });
      if (k >= 0) { setSec(k); return; }
    }
    setSec(nextOpen());
  }, [doc?.id, sections.length, chapter?.c.from]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (items: { front: string; back: string; source?: string; materialId?: string; topicId?: string }[]) => {
    if (!sid || !items.length) return;
    const n = await addCards(profile.id, sid, items, tid || undefined);
    toast(`${n} Karte(n) gespeichert`);
  };

  const [error, setError] = useState('');
  /** KI-Aufruf für Karten mit verständlicher Fehlermeldung statt stillem Abbruch. */
  const [empty, setEmpty] = useState(false);
  const [showText, setShowText] = useState(false);
  const askCards = async (prompt: string, retryPrompt?: string) => {
    setError(''); setEmpty(false);
    try {
      const r = await run([{ role: 'user', content: prompt }], 'cards', { json: { schema: CARD_SCHEMA } });
      if (!r) return null; // Übergabe abgebrochen
      let items = parseCardLines(r.text);
      // Leere Liste: Die KI hielt den Abschnitt für inhaltsleer. Bei lesbarem, längerem Text einmal nachdrücklich erneut fragen.
      if (!items.length && /^\s*\[\s*\]\s*$/.test(r.text) && retryPrompt) {
        const r2 = await run([{ role: 'user', content: retryPrompt }], 'cards', { json: { schema: CARD_SCHEMA } });
        if (!r2) return null;
        items = parseCardLines(r2.text);
      }
      if (!items.length && /^\s*\[\s*\]\s*$/.test(r.text)) {
        setEmpty(true);
        return null;
      }
      if (!items.length) {
        setBulk(r.text);
        setError('Die KI hat geantwortet, aber nicht im erwarteten Kartenformat. Die Rohantwort steht unten unter „Viele auf einmal einfügen" – dort kannst du sie prüfen, anpassen und übernehmen. Oder versuch es erneut bzw. mit weniger Karten.');
        return null;
      }
      return items;
    } catch (e) {
      setError(`Karten konnten nicht erzeugt werden: ${(e as Error).message}`);
      return null;
    }
  };

  const promptsFor = (index: number) => {
    const s = subjects?.find((x) => x.id === sid); const part = sections[index];
    if (!doc || !part) return null;
    const label = `${doc.name}${part.pages ? `, S. ${part.pages}` : ''}`;
    const prompt = cardsFromTextPrompt(s?.name ?? '', label, part.text, count);
    const retry = textQuality(part.text).readable && part.text.length > 1500
      ? prompt + '\n\nHINWEIS: Dieser Abschnitt enthält fachliche Inhalte. Erstelle mindestens 3 Karten aus den fachlichen Stellen (Deckblatt/Inhaltsverzeichnis ignorieren).'
      : undefined;
    return { prompt, retry, part };
  };
  const toDraft = (items: { front: string; back: string; page?: string }[], index: number) => {
    const part = sections[index];
    if (!doc || !part) return;
    // Karte dem Kapitel-Thema zuordnen (aus dem Inhaltsverzeichnis), sofern kein Thema gewählt ist
    const topicOf = (page?: string) => chapterOfPage(doc, firstPage(page ?? part.pages))?.topicId;
    setDraft(items.map((i) => ({ front: i.front, back: i.back, materialId: doc.id, topicId: topicOf(i.page), source: `${doc.name}${i.page ? `, S. ${i.page}` : part.pages ? `, S. ${part.pages}` : ''}` })));
    setDraftSection({ mid: doc.id, sec: index });
  };

  /**
   * Vorab-Erstellung: Während man die Karten eines Abschnitts prüft, werden die des nächsten
   * offenen Abschnitts schon im Hintergrund erzeugt – „Übernehmen" zeigt sie dann sofort.
   */
  const prefetch = useRef(new Map<string, Promise<{ front: string; back: string; page?: string }[] | null>>());
  const pfKey = (index: number) => `${doc?.id}:${index}:${count}`;
  const [prefetching, setPrefetching] = useState<number | null>(null);
  const startPrefetch = (after: number, alsoDone: number[] = []) => {
    const done = new Set([...(doc?.cardSections ?? []), ...alsoDone, after]);
    const next = sections.findIndex((_, i) => i > after && !done.has(i));
    if (next < 0 || prefetch.current.has(pfKey(next))) return;
    const pr = promptsFor(next);
    if (!pr) return;
    setPrefetching(next);
    const job = (async () => {
      try {
        let items = parseCardLines((await ask({ messages: [{ role: 'user', content: pr.prompt }], task: 'cards', json: { schema: CARD_SCHEMA } })).text);
        if (!items.length && pr.retry) items = parseCardLines((await ask({ messages: [{ role: 'user', content: pr.retry }], task: 'cards', json: { schema: CARD_SCHEMA } })).text);
        return items.length ? items : null;
      } catch { return null; } // z. B. kein API-Zugang → normal auf Knopfdruck
      finally { setPrefetching((p) => (p === next ? null : p)); }
    })();
    prefetch.current.set(pfKey(next), job);
  };

  const genFromSection = async (index = sec) => {
    const pr = promptsFor(index);
    if (!pr) return;
    const pending = prefetch.current.get(pfKey(index));
    if (pending) {
      prefetch.current.delete(pfKey(index));
      setWaiting(true);
      const items = await pending;
      setWaiting(false);
      if (items) { toDraft(items, index); startPrefetch(index); return; }
    }
    const items = await askCards(pr.prompt, pr.retry);
    if (!items) return;
    toDraft(items, index);
    startPrefetch(index);
  };
  const [waiting, setWaiting] = useState(false);

  const genFromTopic = async () => {
    const s = subjects?.find((x) => x.id === sid); const t = topics?.find((x) => x.id === tid);
    const topic = t?.name ?? s?.name ?? '';
    const own = t ? sourceForTopic(t, materials ?? []) : null;
    if (own) {
      // Thema mit Kapitel: genau dessen Seiten
      const items = await askCards(cardsFromTextPrompt(s?.name ?? '', own.label, own.text, count));
      if (!items) return;
      setDraft(items.map((i) => ({ front: i.front, back: i.back, materialId: own.materialId, source: own.label })));
      setDraftSection(null);
    } else if (docs.length) {
      const found = retrieve(docs, `${topic} ${s?.name ?? ''}`, 14000);
      const items = await askCards(cardsFromTextPrompt(s?.name ?? '', `Auszüge zum Thema „${topic}“`, formatSources(found.chunks), count));
      if (!items) return;
      const names = sourceSummary(found.chunks);
      setDraft(items.map((i) => ({ front: i.front, back: i.back, source: names.length === 1 ? names[0] : `Unterlagen zum Thema ${topic}` })));
      setDraftSection(null);
    } else {
      const items = await askCards(cardsPrompt(s?.name ?? '', topic, count));
      if (!items) return;
      setDraft(items.map((i) => ({ front: i.front, back: i.back, source: 'Allgemeinwissen (keine Unterlagen)' })));
      setDraftSection(null);
    }
  };

  const takeDraft = async () => {
    await save(draft);
    if (draftSection) {
      const m = await db.materials.get(draftSection.mid);
      const done = [...new Set([...(m?.cardSections ?? []), draftSection.sec])].sort((a, b) => a - b);
      await db.materials.update(draftSection.mid, { cardSections: done });
      const next = sections.findIndex((_, i) => !done.includes(i));
      setDraft([]); setDraftSection(null);
      if (next >= 0) {
        setSec(next);
        // Liegt der nächste Abschnitt schon vorbereitet bereit, direkt anzeigen
        if (prefetch.current.has(pfKey(next))) void genFromSection(next);
      }
      return;
    }
    setDraft([]); setDraftSection(null);
  };

  const doneSet = new Set(doc?.cardSections ?? []);
  return (
    <div className="space-y-4">
      {ui}
      <button className="text-sm text-violet-500" onClick={onDone}>← Karteikarten</button>
      <h1 className="h1">Karten erstellen</h1>
      <div className="grid grid-cols-2 gap-3">
        <div><label className="label">Fach</label><select className="input" value={sid} onChange={(e) => { setSid(e.target.value); setTid(''); }}>{subjects?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="label">Thema</label><select className="input" value={tid} onChange={(e) => setTid(e.target.value)}><option value="">– ohne –</option>{topics?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
      </div>

      <section className="card space-y-3">
        <h2 className="h2">📚 Aus deinen Unterlagen</h2>
        {!docs.length ? (
          <p className="rounded-xl bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">Für dieses Fach gibt es noch keine Unterlagen mit Text. Lade unter 📎 Materialien ein Studienheft oder Skript hoch und ordne es dem Fach zu – dann entstehen die Karten genau aus deinem Prüfungsstoff.</p>
        ) : (
          <>
            <div><label className="label">Dokument</label><select className="input" value={mid} onChange={(e) => setMid(e.target.value)}>{docs.map((d) => { const n = studySections(d).length; const k = d.cardSections?.length ?? 0; return <option key={d.id} value={d.id}>{d.name} ({k}/{n} Abschnitte erledigt)</option>; })}</select></div>
            {sections.length > 0 && (
              <div>
                <label className="label">Abschnitt</label>
                <select className="input" value={sec} onChange={(e) => { setSec(+e.target.value); setEmpty(false); setError(''); }}>
                  {sections.map((p) => <option key={p.index} value={p.index}>{doneSet.has(p.index) ? '✓ ' : ''}Abschnitt {p.index + 1}{p.pages ? ` · S. ${p.pages}` : ''} – {p.preview}</option>)}
                </select>
                <div className="mt-2"><Bar value={sections.length ? doneSet.size / sections.length : 0} color="bg-emerald-500" /></div>
                <p className="muted mt-1 text-xs">{doneSet.size} von {sections.length} Abschnitten in Karten umgewandelt. Arbeite das Heft Abschnitt für Abschnitt durch.</p>
                {sections[sec] && !textQuality(sections[sec].text).readable && (
                  <p className="mt-2 rounded-xl bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">⚠️ Der Text dieses Abschnitts sieht unlesbar aus (z. B. Zeichensalat aus dem PDF). Dann kann die KI daraus nichts machen. Lösung: Unter 📎 Materialien beim Dokument die Texterkennung (OCR) starten.</p>
                )}
                <button className="mt-1 text-xs text-violet-500" onClick={() => setShowText(!showText)}>{showText ? 'Text ausblenden' : 'Text dieses Abschnitts ansehen'}</button>
                {showText && sections[sec] && <pre className="mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-100 p-2 text-[11px] dark:bg-white/5">{sections[sec].text}</pre>}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select className="input !w-auto" value={count} onChange={(e) => setCount(+e.target.value)}>{[6, 12, 20, 30].map((n) => <option key={n} value={n}>bis {n} Karten</option>)}</select>
              <button className="btn-primary" disabled={busy || waiting || !sections.length} onClick={() => genFromSection()}>{busy || waiting ? '⏳ Erzeuge …' : '✨ Karten aus diesem Abschnitt'}</button>
            </div>
          </>
        )}
        {waiting && <p className="muted animate-pulse text-xs">Fast fertig – dieser Abschnitt wurde schon im Hintergrund vorbereitet …</p>}
        {prefetching != null && !waiting && <p className="muted text-xs">⚡ Abschnitt {prefetching + 1} wird im Hintergrund vorbereitet.</p>}
        {busy && <p className="muted animate-pulse text-xs">KI erstellt Karten … {aiStatus && `(${aiStatus})`} – das kann bei langen Abschnitten bis zu einer Minute dauern.</p>}
        {error && <p className="rounded-xl bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
        {empty && (
          <div className="space-y-2 rounded-xl bg-amber-500/10 p-2 text-xs text-amber-700 dark:text-amber-300">
            <p>In diesem Abschnitt hat die KI keine Lerninhalte gefunden – meist sind das Deckblatt, Impressum oder Inhaltsverzeichnis. Prüfe kurz den Text und mach mit dem nächsten Abschnitt weiter.</p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary !px-3 !py-1.5 text-xs" onClick={async () => {
                if (!doc) return;
                const done = [...new Set([...(doc.cardSections ?? []), sec])].sort((a, b) => a - b);
                await db.materials.update(doc.id, { cardSections: done });
                const next = sections.findIndex((_, i) => !done.includes(i));
                if (next >= 0) setSec(next);
                setEmpty(false);
              }}>Als erledigt markieren & weiter</button>
              <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setShowText(true)}>Text ansehen</button>
            </div>
          </div>
        )}
        <button className="text-xs text-violet-500 disabled:opacity-50" disabled={busy} onClick={genFromTopic}>
          {docs.length ? `… oder Karten zum ${tid ? 'gewählten Thema' : 'Fach'} aus allen passenden Stellen der Unterlagen` : '… oder ohne Unterlagen aus Allgemeinwissen erzeugen'}
        </button>
      </section>

      {draft.length > 0 && (
        <section className="card space-y-2 border-violet-500/50">
          <div className="flex items-center justify-between"><h2 className="h2">Vorschau ({draft.length})</h2><button className="text-xs text-slate-400" onClick={() => { setDraft([]); setDraftSection(null); }}>verwerfen</button></div>
          <p className="muted text-xs">Prüfe die Karten kurz. Was nicht passt, mit ✕ entfernen oder direkt im Text korrigieren.</p>
          {draft.map((c, i) => (
            <div key={i} className="rounded-xl bg-slate-50 p-2 dark:bg-white/5">
              <div className="flex gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <textarea className="input h-14 text-sm" value={c.front} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, front: e.target.value } : x)))} />
                  <textarea className="input h-14 text-sm" value={c.back} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...x, back: e.target.value } : x)))} />
                </div>
                <button className="self-start text-red-500" onClick={() => setDraft(draft.filter((_, j) => j !== i))}>✕</button>
              </div>
              {c.source && <div className="muted mt-1 text-[11px]">📎 {c.source}</div>}
            </div>
          ))}
          <button className="btn-primary w-full" disabled={!draft.length} onClick={takeDraft}>{draft.length} Karte(n) übernehmen</button>
        </section>
      )}

      <section className="card space-y-2">
        <h2 className="h2">Einzelne Karte</h2>
        <textarea className="input h-20" placeholder="Frage / Begriff" value={front} onChange={(e) => setFront(e.target.value)} />
        <textarea className="input h-24" placeholder="Antwort / Definition" value={back} onChange={(e) => setBack(e.target.value)} />
        <button className="btn-primary" disabled={!front.trim() || !back.trim()} onClick={async () => { await save([{ front, back }]); setFront(''); setBack(''); }}>Speichern</button>
      </section>
      <section className="card space-y-2">
        <h2 className="h2">Viele auf einmal einfügen</h2>
        <p className="muted text-xs">Eine Karte pro Zeile: <code>Frage | Antwort</code> – oder ein JSON-Array von einer KI einfügen.</p>
        <textarea className="input h-32 font-mono text-xs" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'Deckungsbeitrag | Erlös minus variable Kosten\nIncoterm FCA | Free Carrier – Übergabe an Frachtführer am benannten Ort'} />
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
          {c.source && <div className="muted text-xs">📎 {c.source}</div>}
          <div className="muted flex items-center justify-between text-xs"><span>Intervall {c.interval} T. · {c.lapses}× falsch · fällig {new Date(c.due).toLocaleDateString('de-DE')}</span><button className="text-red-500" onClick={() => confirm('Karte löschen?') && db.cards.delete(c.id)}>Löschen</button></div>
        </div>
      ))}
    </div>
  );
}
