import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { getStats } from '../domain/actions';
import { ACHIEVEMENTS, levelFromXp } from '../domain/xp';
import { Stat } from '../ui/kit';
import { useApp } from '../ui/state';
import { SubjectStrengths, WeakTopics } from '../ui/Weakness';

export default function Stats() {
  const { profile } = useApp();
  const pid = profile.id;
  const s = useLiveQuery(() => getStats(pid), [pid]);
  const have = useLiveQuery(() => db.achievements.where('profileId').equals(pid).toArray(), [pid]);
  const xp = useLiveQuery(() => db.xpEvents.where('profileId').equals(pid).toArray(), [pid]);
  const reviews = useLiveQuery(() => db.reviews.where('profileId').equals(pid).toArray(), [pid]);
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).toArray(), [pid]);
  if (!s || !xp) return null;

  // XP der letzten 14 Tage
  const days = [...Array(14)].map((_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 13 + i); return d; });
  const perDay = days.map((d) => xp.filter((e) => new Date(e.at).toDateString() === d.toDateString()).reduce((a, e) => a + e.amount, 0));
  const max = Math.max(10, ...perDay);
  const got = new Map(have?.map((a) => [a.key, a.at]));

  return (
    <div className="space-y-5">
      <h1 className="h1">Erfolge & Statistik</h1>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Level" value={levelFromXp(s.totalXp).level} sub={`${s.totalXp} XP`} icon="⭐" />
        <Stat label="Wiederholungen" value={s.reviews} icon="🔁" />
        <Stat label="Fokuszeit" value={`${Math.round(s.focusMin / 6) / 10} h`} icon="⏱️" />
        <Stat label="Simulationen" value={s.exams} icon="📝" />
      </div>
      <section className="card">
        <h2 className="h2 mb-3">XP der letzten 14 Tage</h2>
        <div className="flex h-36 items-end gap-1.5">
          {perDay.map((v, i) => (
            <div key={i} className="group flex flex-1 flex-col items-center gap-1" title={`${days[i].toLocaleDateString('de-DE')}: ${v} XP`}>
              <div className="w-full rounded-t-md bg-gradient-to-t from-violet-600 to-fuchsia-500 transition-all" style={{ height: `${(v / max) * 100}%`, minHeight: v ? 4 : 2, opacity: v ? 1 : 0.2 }} />
              <span className="text-[9px] text-slate-400">{days[i].getDate()}</span>
            </div>
          ))}
        </div>
      </section>
      <WeakTopics />
      <SubjectStrengths />
      <section className="card">
        <h2 className="h2 mb-3">Trefferquote je Fach</h2>
        <div className="space-y-2">{subjects?.map((sub) => {
          const r = reviews?.filter((x) => x.subjectId === sub.id) ?? [];
          if (!r.length) return null;
          const acc = r.filter((x) => x.grade >= 2).length / r.length;
          return <div key={sub.id}><div className="flex justify-between text-sm"><span className="truncate">{sub.name}</span><span className={acc >= 0.7 ? 'text-emerald-500' : 'text-amber-500'}>{Math.round(acc * 100)} %</span></div>
            <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10"><div className={`h-2 rounded-full ${acc >= 0.7 ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${acc * 100}%` }} /></div></div>;
        })}{!reviews?.length && <p className="muted">Noch keine Wiederholungen.</p>}</div>
      </section>
      <section>
        <h2 className="h2 mb-3">Achievements ({got.size}/{ACHIEVEMENTS.length})</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {ACHIEVEMENTS.map((a) => {
            const at = got.get(a.key);
            return (
              <div key={a.key} className={`card text-center transition ${at ? 'ring-2 ring-violet-500/60' : 'opacity-40 grayscale'}`}>
                <div className="text-3xl">{a.icon}</div>
                <div className="mt-1 text-sm font-bold">{a.title}</div>
                <div className="muted text-xs">{a.desc}</div>
                {at && <div className="mt-1 text-[10px] text-violet-500">{new Date(at).toLocaleDateString('de-DE')}</div>}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
