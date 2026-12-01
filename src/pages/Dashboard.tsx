import { useLiveQuery } from 'dexie-react-hooks';
import { db, todayISO } from '../db/db';
import { claimQuest, getQuests, getStats } from '../domain/actions';
import { examDateOf } from '../domain/dates';
import { computeStreak, levelFromXp, levelTitle } from '../domain/xp';
import { Bar, daysUntil, fmtDate, Stat } from '../ui/kit';
import FocusTimer from '../ui/FocusTimer';
import { useApp } from '../ui/state';
import { WeakTopics } from '../ui/Weakness';
import { BackupReminder } from '../ui/BackupReminder';

export default function Dashboard() {
  const { profile, go } = useApp();
  const pid = profile.id;
  const stats = useLiveQuery(() => getStats(pid), [pid]);
  const quests = useLiveQuery(() => getQuests(pid), [pid]);
  const due = useLiveQuery(() => db.cards.where('[profileId+due]').between([pid, 0], [pid, Date.now()]).count(), [pid]);
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const topics = useLiveQuery(() => db.topics.where('profileId').equals(pid).toArray(), [pid]);
  const todayPlan = useLiveQuery(() => db.plans.where('profileId').equals(pid).filter((p) => p.date === todayISO()).toArray(), [pid]);
  const focusToday = useLiveQuery(async () => (await db.sessions.where('profileId').equals(pid).toArray()).filter((s) => new Date(s.start).toDateString() === new Date().toDateString()).reduce((a, s) => a + s.minutes, 0), [pid]);

  if (!stats) return null;
  const lvl = levelFromXp(stats.totalXp);
  const streak = computeStreak(stats.activeDays);
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend';

  const countdown = profile.type === 'wfw'
    ? { label: 'Kursbeginn', date: profile.courseStart }
    : { label: 'Prüfung', date: subjects?.map((s) => examDateOf(s, profile)).filter((d): d is string => !!d && d >= todayISO()).sort()[0] };
  const left = daysUntil(countdown.date);

  return (
    <div className="space-y-5">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-pink-500 p-5 text-white shadow-xl">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="text-sm opacity-90">{greet}, {profile.name} 👋</div>
        <div className="mt-1 flex items-end justify-between gap-4">
          <div>
            <div className="text-3xl font-black">Level {lvl.level}</div>
            <div className="text-sm opacity-90">{levelTitle(lvl.level)} · {stats.totalXp} XP</div>
          </div>
          <div className="text-right"><div className="text-3xl font-black">🔥 {streak.streak}</div><div className="text-xs opacity-90">Tage Serie · {streak.freezesLeft}× ❄️ Schutz</div></div>
        </div>
        <div className="mt-4"><Bar value={lvl.progress} color="bg-white" h="h-3" /><div className="mt-1 text-xs opacity-90">{lvl.into} / {lvl.span} XP bis Level {lvl.level + 1}</div></div>
      </div>

      <BackupReminder />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <button className="text-left" onClick={() => go('cards', 'review')}><Stat label="Fällig" value={due ?? 0} sub="Karten jetzt wiederholen" icon="🃏" /></button>
        <Stat label="Heute" value={`${focusToday ?? 0} Min.`} sub={`Ziel ${profile.settings.dailyGoalMin} Min.`} icon="⏱️" />
        <Stat label={countdown.label} value={left == null ? '–' : left > 0 ? `${left} T.` : 'läuft'} sub={fmtDate(countdown.date)} icon="📅" />
        <Stat label="Themen" value={`${stats.topicsDone}/${topics?.length ?? 0}`} sub="verstanden" icon="💡" />
      </div>

      <FocusTimer />

      <div className="grid gap-5 md:grid-cols-2">
        <section className="card">
          <div className="mb-3 flex items-center justify-between"><h2 className="h2">Quests</h2><span className="muted text-xs">Belohnt echten Fortschritt</span></div>
          <div className="space-y-3">
            {quests?.map((q) => {
              const done = q.progress >= q.goal;
              return (
                <div key={q.key} className="flex items-center gap-3">
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-500 dark:bg-white/10">{q.period}</span>
                  <div className="flex-1">
                    <div className="flex justify-between text-sm"><span>{q.title}</span><span className="muted text-xs">{Math.min(q.progress, q.goal)}/{q.goal}</span></div>
                    <Bar value={q.progress / q.goal} color={done ? 'bg-emerald-500' : 'bg-violet-500'} />
                  </div>
                  {q.claimed ? <span className="text-xs text-emerald-500">✓</span>
                    : <button disabled={!done} onClick={() => claimQuest(pid, q)} className="btn-primary !px-2 !py-1 text-xs">+{q.reward}</button>}
                </div>
              );
            })}
          </div>
        </section>

        <section className="card">
          <div className="mb-3 flex items-center justify-between"><h2 className="h2">Heute geplant</h2><button className="text-sm text-violet-500" onClick={() => go('plan')}>Lernplan →</button></div>
          {todayPlan?.length ? (
            <ul className="space-y-2">{todayPlan.map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={p.done} onChange={() => db.plans.update(p.id, { done: !p.done })} className="h-4 w-4 accent-violet-600" />
                <span className={p.done ? 'line-through opacity-50' : ''}>{p.title}</span>
              </li>))}
            </ul>
          ) : <p className="muted">Noch kein Plan. <button className="text-violet-500" onClick={() => go('plan')}>Jetzt erstellen</button></p>}
        </section>
      </div>

      <WeakTopics compact />

      <section className="card">
        <div className="mb-3 flex items-center justify-between"><h2 className="h2">{profile.type === 'wfw' ? 'Handlungsbereiche' : 'Prüfungsfächer'}</h2><button className="text-sm text-violet-500" onClick={() => go('learn')}>Alle →</button></div>
        {subjects?.length ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {subjects.map((s) => {
              const st = topics?.filter((t) => t.subjectId === s.id) ?? [];
              const done = st.filter((t) => t.status === 'verstanden').length;
              return (
                <button key={s.id} onClick={() => go('learn', s.id)} className="min-w-0 rounded-xl border border-slate-200 p-3 text-left hover:border-violet-500 dark:border-white/10">
                  <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold">{s.name}</span>{s.part && <span className="shrink-0 rounded bg-violet-500/15 px-1.5 text-[10px] font-bold text-violet-500">{s.part}</span>}</div>
                  <div className="mt-2"><Bar value={st.length ? done / st.length : 0} /></div>
                  <div className="muted mt-1 text-xs">{done}/{st.length} Themen{examDateOf(s, profile) ? ` · Prüfung ${fmtDate(examDateOf(s, profile))}` : ''}</div>
                </button>
              );
            })}
          </div>
        ) : <p className="muted">Noch keine Fächer. <button className="text-violet-500" onClick={() => go('learn')}>Fächer anlegen</button></p>}
      </section>
    </div>
  );
}
