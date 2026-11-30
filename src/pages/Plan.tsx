import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, todayISO, uid } from '../db/db';
import { buildPlan } from '../domain/planner';
import { Empty, fmtDate } from '../ui/kit';
import { useApp } from '../ui/state';
import { loadStrengths } from '../domain/weakness';

export default function Plan() {
  const { profile, toast } = useApp();
  const pid = profile.id;
  const items = useLiveQuery(() => db.plans.where('profileId').equals(pid).sortBy('date'), [pid]);
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).toArray(), [pid]);
  const [perDay, setPerDay] = useState(2);
  const [horizon, setHorizon] = useState(28);
  const [title, setTitle] = useState(''); const [date, setDate] = useState(todayISO());

  const generate = async () => {
    const [subs, topics, cards] = await Promise.all([
      db.subjects.where('profileId').equals(pid).toArray(), db.topics.where('profileId').equals(pid).toArray(), db.cards.where('profileId').equals(pid).toArray()]);
    const lapses = new Map<string, number>();
    for (const c of cards) lapses.set(c.subjectId, (lapses.get(c.subjectId) ?? 0) + c.lapses);
    // Schwächen-Analyse (Karten, Quiz, Prüfungen) hat Vorrang; sonst Fächer mit den meisten Fehlern
    const st = await loadStrengths(pid);
    const weak = st.weakSubjects.length
      ? st.weakSubjects.slice(0, 3).map((s) => s.subjectId)
      : [...lapses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).filter(([, n]) => n > 0).map(([id]) => id);
    const weakTopicIds = st.weakTopics.map((t) => t.topicId);
    for (const t of st.weakTopics) if (!weak.includes(t.subjectId) && weak.length < 4) weak.push(t.subjectId);
    const plan = buildPlan(profile, subs, topics, weak, { perDay, horizon, weakTopicIds });
    await db.transaction('rw', db.plans, async () => {
      const t = todayISO();
      await db.plans.where('profileId').equals(pid).filter((p) => p.date >= t && !p.done).delete();
      await db.plans.bulkAdd(plan);
    });
    toast(`${plan.length} Einträge geplant`);
  };

  const today = todayISO();
  const upcoming = (items ?? []).filter((i) => i.date >= today);
  const byDay = upcoming.reduce<Record<string, typeof upcoming>>((a, i) => ((a[i.date] ??= []).push(i), a), {});
  const icon = { lernen: '📖', wiederholen: '🔁', simulation: '📝', vorbereitung: '🧭' };

  return (
    <div className="space-y-4">
      <h1 className="h1">Lernplan</h1>
      <section className="card space-y-3">
        <p className="muted text-sm">{profile.type === 'wfw'
          ? `Vor dem ${fmtDate(profile.courseStart)}: Vorbereitung auf Grundbegriffe. Danach begleitende Wiederholung; schwache Bereiche (viele Fehler) werden priorisiert.`
          : 'Rückwärtsplanung ab den Prüfungsterminen: Je näher eine Prüfung, desto häufiger das Fach; in den letzten 4 Wochen samstags Simulationen.'} Sonntags: Spaced-Repetition-Block.</p>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Einheiten pro Tag</label><input className="input" type="number" min={1} max={5} value={perDay} onChange={(e) => setPerDay(+e.target.value)} /></div>
          <div><label className="label">Tage im Voraus</label><input className="input" type="number" min={7} max={120} value={horizon} onChange={(e) => setHorizon(+e.target.value)} /></div>
        </div>
        <button className="btn-primary w-full" disabled={!subjects?.length} onClick={generate}>🗓️ Plan (neu) erstellen</button>
        <div className="flex gap-2"><input className="input" placeholder="Eigener Termin, z. B. Unterricht Rechnungswesen" value={title} onChange={(e) => setTitle(e.target.value)} /><input className="input !w-40" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn-ghost" onClick={async () => { if (!title.trim()) return; await db.plans.add({ id: uid(), profileId: pid, date, title: title.trim(), kind: 'lernen', done: false }); await db.plans.add({ id: uid(), profileId: pid, date: shift(date, 1), title: `Wiederholung: ${title.trim()}`, kind: 'wiederholen', done: false }); setTitle(''); }}>＋</button></div>
        <p className="muted text-xs">Eigene Unterrichtstermine erzeugen automatisch eine Wiederholung am Folgetag.</p>
      </section>
      {!upcoming.length ? <Empty icon="🗓️" text="Noch kein Plan vorhanden." /> : Object.entries(byDay).map(([d, list]) => (
        <section key={d} className="card">
          <div className="label">{d === today ? 'Heute' : new Date(d + 'T12:00:00').toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: '2-digit' })}</div>
          <ul className="space-y-1.5">{list.map((p) => (
            <li key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={p.done} onChange={() => db.plans.update(p.id, { done: !p.done })} />
              <span className={`flex-1 ${p.done ? 'line-through opacity-50' : ''}`}>{icon[p.kind]} {p.title}</span>
              <button className="text-xs text-slate-400" onClick={() => db.plans.delete(p.id)}>✕</button>
            </li>))}</ul>
        </section>
      ))}
    </div>
  );
}
const shift = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return todayISO(d); };
