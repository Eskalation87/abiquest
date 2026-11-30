import { todayISO, uid } from '../db/db';
import type { PlanItem, Profile, Subject, Topic } from '../db/types';
import { examDateOf } from './dates';

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return todayISO(d); };
const diffDays = (a: string, b: string) => Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86_400_000);

/**
 * Erzeugt einen Lernplan für die nächsten `horizon` Tage.
 * Abitur: Rückwärtsplanung ab Prüfungsterminen (näher = häufiger), Simulationen in den letzten 4 Wochen.
 * WfW: Vorbereitung vor Kursbeginn, danach begleitende Wiederholung; schwache Themen priorisiert.
 */
export function buildPlan(profile: Profile, subjects: Subject[], topics: Topic[], weakSubjectIds: string[], opts: { from?: string; horizon?: number; perDay?: number; weakTopicIds?: string[] } = {}): PlanItem[] {
  const from = opts.from ?? todayISO();
  const horizon = opts.horizon ?? 28;
  const perDay = opts.perDay ?? 2;
  const items: PlanItem[] = [];
  const subs = subjects.filter((s) => s.written || s.oral);
  if (!subs.length) return items;

  const weight = (s: Subject, day: string) => {
    let w = 1;
    const ed = examDateOf(s, profile);
    if (ed) {
      const left = diffDays(day, ed);
      if (left < 0) return 0;
      w += Math.max(0, 120 - left) / 20; // je näher, desto mehr
    }
    if (weakSubjectIds.includes(s.id)) w += 1.5;
    const open = topics.filter((t) => t.subjectId === s.id && t.status !== 'verstanden').length;
    w += Math.min(2, open / 4);
    return w;
  };

  const counters = new Map<string, number>();
  const topicIdx = new Map<string, number>();
  for (let i = 0; i < horizon; i++) {
    const day = addDays(from, i);
    const dow = new Date(day + 'T12:00:00').getDay();
    const preCourse = profile.type === 'wfw' && profile.courseStart && day < profile.courseStart;
    const ranked = subs
      .map((s) => ({ s, w: weight(s, day) / (1 + (counters.get(s.id) ?? 0) * 0.35) }))
      .filter((x) => x.w > 0)
      .sort((a, b) => b.w - a.w)
      .slice(0, perDay);
    for (const { s } of ranked) {
      counters.set(s.id, (counters.get(s.id) ?? 0) + 1);
      // Schwache Themen zuerst, auch wenn sie schon als „verstanden" markiert waren
      const weakIds = opts.weakTopicIds ?? [];
      const sTopics = topics.filter((t) => t.subjectId === s.id && (t.status !== 'verstanden' || weakIds.includes(t.id)))
        .sort((a, b) => Number(weakIds.includes(b.id)) - Number(weakIds.includes(a.id)) || a.name.localeCompare(b.name, 'de', { numeric: true }));
      const ti = topicIdx.get(s.id) ?? 0;
      const topic = sTopics.length ? sTopics[ti % sTopics.length] : undefined;
      topicIdx.set(s.id, ti + 1);
      const ed = examDateOf(s, profile);
      const examSoon = ed && diffDays(day, ed) <= 28;
      const kind: PlanItem['kind'] = preCourse ? 'vorbereitung' : examSoon && dow === 6 ? 'simulation' : (counters.get(s.id)! % 3 === 0 ? 'wiederholen' : 'lernen');
      const title =
        kind === 'simulation' ? `Prüfungssimulation ${s.name}` :
        kind === 'wiederholen' ? `Fällige Karten ${s.name} wiederholen (Active Recall)` :
        kind === 'vorbereitung' ? `Vorbereitung: ${topic?.name ?? s.name} – Grundbegriffe` :
        topic && (opts.weakTopicIds ?? []).includes(topic.id) ? `Schwachstelle üben: ${topic.name} (Quiz + Lernzettel)` :
        `${topic?.name ?? s.name} lernen + 10 Karten erstellen`;
      items.push({ id: uid(), profileId: profile.id, date: day, subjectId: s.id, title, kind, done: false });
    }
    // Sonntags immer Spaced-Repetition-Block
    if (dow === 0) items.push({ id: uid(), profileId: profile.id, date: day, title: 'Wochenwiederholung aller fälligen Karten', kind: 'wiederholen', done: false });
  }
  return items;
}
