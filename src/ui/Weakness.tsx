import { useLiveQuery } from 'dexie-react-hooks';
import { loadStrengths, WEAK } from '../domain/weakness';
import { useApp } from './state';

const pct = (x?: number) => (x == null ? '–' : `${Math.round(x * 100)} %`);
const color = (x?: number) => (x == null ? 'bg-slate-300 dark:bg-white/20' : x >= 0.85 ? 'bg-emerald-500' : x >= WEAK ? 'bg-lime-500' : x >= 0.5 ? 'bg-amber-500' : 'bg-red-500');

/** Schwächste Themen mit Sprung zum Üben. compact = Startseite (max. 3). */
export function WeakTopics({ compact = false }: { compact?: boolean }) {
  const { profile, go } = useApp();
  const st = useLiveQuery(() => loadStrengths(profile.id), [profile.id]);
  if (!st) return null;
  const list = st.weakTopics.slice(0, compact ? 3 : 12);
  if (compact && !list.length) return null;
  return (
    <section className="card space-y-3">
      <div className="flex items-center justify-between"><h2 className="h2">🎯 {compact ? 'Schwachstellen' : 'Schwächen je Thema'}</h2>{compact && <button className="text-sm text-violet-500" onClick={() => go('stats')}>Alle →</button>}</div>
      {!list.length && <p className="muted text-sm">Noch keine Schwächen erkannt. Die Analyse braucht mindestens {4} Antworten pro Thema (Karteikarten oder Quiz).</p>}
      {list.map((t) => (
        <div key={t.topicId} className="space-y-1">
          <div className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{t.name}</span><span className="text-xs text-red-500">{pct(t.mastery)}</span></div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10"><div className={`h-2 rounded-full ${color(t.mastery)}`} style={{ width: `${(t.mastery ?? 0) * 100}%` }} /></div>
          {!compact && t.troubleCards.length > 0 && <p className="muted text-xs">Oft falsch: {t.troubleCards.slice(0, 3).map((f) => `„${f.slice(0, 60)}“`).join(', ')}</p>}
          <div className="flex gap-3 text-xs">
            <button className="text-violet-500" onClick={() => go('learn', `${t.subjectId}:${t.topicId}`)}>▶ Quiz & Lernzettel</button>
            <button className="text-violet-500" onClick={() => go('tutor', `ask:${t.subjectId}|Mit dem Thema „${t.name}“ habe ich Schwierigkeiten${t.troubleCards.length ? `, z. B. bei: ${t.troubleCards.slice(0, 3).join('; ')}` : ''}. Erkläre es mir bitte anders als bisher und frag mich danach ab.`)}>💬 Tutor</button>
          </div>
        </div>
      ))}
    </section>
  );
}

/** Sicherheit je Fach (Karten + Prüfungssimulationen). */
export function SubjectStrengths() {
  const { profile } = useApp();
  const st = useLiveQuery(() => loadStrengths(profile.id), [profile.id]);
  if (!st) return null;
  const rows = st.subjects.filter((s) => s.mastery != null);
  return (
    <section className="card space-y-2">
      <h2 className="h2 mb-1">Sicherheit je Fach</h2>
      {!rows.length && <p className="muted text-sm">Noch keine Daten – lerne Karten oder mache ein Quiz bzw. eine Prüfungssimulation.</p>}
      {rows.map((s) => (
        <div key={s.subjectId}>
          <div className="flex justify-between text-sm"><span className="truncate">{s.name}</span><span className="text-xs">{pct(s.mastery)}{s.exam != null ? ` · Prüfung ${pct(s.exam)}` : ''}{s.weakTopics ? ` · ${s.weakTopics} schwache Themen` : ''}</span></div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10"><div className={`h-2 rounded-full ${color(s.mastery)}`} style={{ width: `${(s.mastery ?? 0) * 100}%` }} /></div>
        </div>
      ))}
    </section>
  );
}
