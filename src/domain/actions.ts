import { reportStudied } from './push';
import { db, dayStart, uid } from '../db/db';
import type { Card, XpKind } from '../db/types';
import { newCardState, schedule } from './srs';
import { ACHIEVEMENTS, allowedToday, computeStreak, reviewXp, totalXp, XP, type StatsSnapshot } from './xp';

export type Toast = (msg: string) => void;
let toast: Toast = () => {};
export const setToast = (t: Toast) => { toast = t; };

export async function awardXp(profileId: string, kind: XpKind, amount: number, ref?: string, note?: string) {
  const events = await db.xpEvents.where('[profileId+at]').between([profileId, dayStart()], [profileId, Infinity]).toArray();
  if (kind !== 'achievement' && !allowedToday(events, kind, Date.now(), ref)) return 0;
  if (amount <= 0) return 0;
  await db.xpEvents.add({ id: uid(), profileId, at: Date.now(), kind, amount, ref, note });
  if (kind !== 'achievement') reportStudied();
  if (kind !== 'review') toast(`+${amount} XP · ${note ?? kind}`);
  await checkAchievements(profileId);
  return amount;
}

export async function addCards(profileId: string, subjectId: string, items: { front: string; back: string; source?: string; materialId?: string; topicId?: string }[], topicId?: string) {
  const now = Date.now();
  const cards: Card[] = items.map((i) => ({ id: uid(), profileId, subjectId, topicId: topicId ?? i.topicId, front: i.front, back: i.back, source: i.source, materialId: i.materialId, createdAt: now, ...newCardState(now) }));
  await db.cards.bulkAdd(cards);
  await checkAchievements(profileId);
  return cards.length;
}

/** Bewertet eine Karte. Gibt XP nur für fällige Karten. */
export async function gradeCard(profileId: string, cardIn: Card, grade: 0 | 1 | 2 | 3) {
  const card = (await db.cards.get(cardIn.id)) ?? cardIn;
  if (card.profileId !== profileId) throw new Error('Kein Zugriff');
  const now = Date.now();
  const wasDue = card.due <= now;
  await db.cards.update(card.id, schedule(card, grade, now));
  await db.reviews.add({ id: uid(), profileId, cardId: card.id, subjectId: card.subjectId, at: now, grade, wasDue });
  await awardXp(profileId, 'review', reviewXp(wasDue, grade), undefined, 'Wiederholung');
}

/** Nach einer Lernrunde: mind. 10 echte Wiederholungen → Lerneinheit, ≥70 % gut → Wissenstest. */
export async function finishSession(profileId: string, results: { cardId: string; grade: number; wasDue: boolean }[], subjectId?: string) {
  const real = results.filter((r) => r.wasDue);
  let gained = 0;
  if (real.length >= 10) {
    gained += await awardXp(profileId, 'unit', XP.unit, undefined, 'Lerneinheit abgeschlossen');
    const good = real.filter((r) => r.grade >= 2).length / real.length;
    if (good >= 0.7) gained += await awardXp(profileId, 'test', XP.test, `test-${subjectId ?? 'mix'}`, 'Wissenstest bestanden');
  }
  return gained;
}

export async function logFocus(profileId: string, minutes: number, subjectId?: string) {
  await db.sessions.add({ id: uid(), profileId, start: Date.now() - minutes * 60000, minutes, subjectId });
  const blocks = Math.floor(minutes / 15);
  let g = 0;
  for (let i = 0; i < blocks; i++) g += await awardXp(profileId, 'focus', XP.focus, undefined, '15 Min. Fokus');
  return g;
}

/** Thema „verstanden“: nur wenn ≥5 Karten des Themas zuletzt mit gut/leicht bewertet. */
export async function markTopicUnderstood(profileId: string, topicId: string) {
  const cards = await db.cards.where('profileId').equals(profileId).filter((c) => c.topicId === topicId).toArray();
  const good = cards.filter((c) => (c.lastGrade ?? -1) >= 2).length;
  if (good < 5) return { ok: false, reason: `Noch ${5 - good} Karte(n) dieses Themas mit „Gut“ beantworten.` };
  await db.topics.update(topicId, { status: 'verstanden' });
  const all = await db.xpEvents.where('profileId').equals(profileId).filter((e) => e.ref === `topic-${topicId}`).count();
  if (!all) await awardXp(profileId, 'topic', XP.topic, `topic-${topicId}`, 'Thema verstanden');
  return { ok: true };
}

export async function finishExam(profileId: string, examId: string, data: { answer: string; feedback?: string; points?: number }) {
  const ex = await db.exams.get(examId);
  if (!ex || ex.profileId !== profileId) throw new Error('Kein Zugriff');
  const finishedAt = Date.now();
  await db.exams.update(examId, { ...data, finishedAt });
  const minutes = (finishedAt - ex.startedAt) / 60000;
  if (minutes >= ex.plannedMin * 0.5) return awardXp(profileId, 'exam', XP.exam, `exam-${examId}`, 'Prüfungssimulation abgeschlossen');
  toast('Simulation gespeichert – XP gibt es ab 50 % der Prüfungszeit.');
  return 0;
}

export async function getStats(profileId: string): Promise<StatsSnapshot & { activeDays: number[] }> {
  const [xp, reviews, cards, exams, sessions, topicsDone, materials, chats] = await Promise.all([
    db.xpEvents.where('profileId').equals(profileId).toArray(),
    db.reviews.where('profileId').equals(profileId).toArray(),
    db.cards.where('profileId').equals(profileId).count(),
    db.exams.where('profileId').equals(profileId).filter((e) => !!e.finishedAt).count(),
    db.sessions.where('profileId').equals(profileId).toArray(),
    db.topics.where('profileId').equals(profileId).filter((t) => t.status === 'verstanden').count(),
    db.materials.where('profileId').equals(profileId).count(),
    db.chats.where('profileId').equals(profileId).count(),
  ]);
  const activeDays = [...reviews.map((r) => r.at), ...sessions.map((s) => s.start), ...xp.filter((e) => e.kind !== 'achievement').map((e) => e.at)];
  return {
    totalXp: totalXp(xp), reviews: reviews.length, cards, exams, topicsDone, materials, chats,
    focusMin: sessions.reduce((s, x) => s + x.minutes, 0), streak: computeStreak(activeDays).streak, activeDays,
  };
}

export async function checkAchievements(profileId: string) {
  const s = await getStats(profileId);
  const have = new Set((await db.achievements.where('profileId').equals(profileId).toArray()).map((a) => a.key));
  for (const a of ACHIEVEMENTS) {
    if (!have.has(a.key) && a.check(s)) {
      await db.achievements.put({ profileId, key: a.key, at: Date.now() });
      await db.xpEvents.add({ id: uid(), profileId, at: Date.now(), kind: 'achievement', amount: 25, ref: a.key, note: a.title });
      toast(`${a.icon} Achievement: ${a.title} (+25 XP)`);
    }
  }
}

export interface Quest { key: string; title: string; progress: number; goal: number; reward: number; period: 'Tag' | 'Woche' }

const weekStart = (t = Date.now()) => { const d = new Date(dayStart(t)); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return d.getTime(); };

export async function getQuests(profileId: string): Promise<(Quest & { claimed: boolean })[]> {
  const d0 = dayStart(), w0 = weekStart();
  const [reviewsD, reviewsW, sessD, chatsD, examsW, xpW] = await Promise.all([
    db.reviews.where('[profileId+at]').between([profileId, d0], [profileId, Infinity]).filter((r) => r.wasDue).count(),
    db.reviews.where('[profileId+at]').between([profileId, w0], [profileId, Infinity]).filter((r) => r.wasDue).count(),
    db.sessions.where('profileId').equals(profileId).filter((s) => s.start >= d0 - 3600_000 * 6).toArray(),
    db.chats.where('profileId').equals(profileId).filter((c) => c.updatedAt >= d0).count(),
    db.exams.where('profileId').equals(profileId).filter((e) => !!e.finishedAt && e.finishedAt >= w0).count(),
    db.xpEvents.where('[profileId+at]').between([profileId, w0], [profileId, Infinity]).toArray(),
  ]);
  const focusD = sessD.reduce((s, x) => s + x.minutes, 0);
  const activeDaysW = new Set(xpW.filter((e) => e.kind !== 'achievement').map((e) => new Date(e.at).toDateString())).size;
  const dk = new Date(d0).toISOString().slice(0, 10), wk = new Date(w0).toISOString().slice(0, 10);
  const qs: Quest[] = [
    { key: `d-rev-${dk}`, title: '20 fällige Karten wiederholen', progress: reviewsD, goal: 20, reward: 20, period: 'Tag' },
    { key: `d-focus-${dk}`, title: '30 Minuten fokussiert lernen', progress: focusD, goal: 30, reward: 20, period: 'Tag' },
    { key: `d-tutor-${dk}`, title: 'Dem Tutor eine Frage stellen', progress: chatsD, goal: 1, reward: 10, period: 'Tag' },
    { key: `w-rev-${wk}`, title: '150 Wiederholungen diese Woche', progress: reviewsW, goal: 150, reward: 60, period: 'Woche' },
    { key: `w-exam-${wk}`, title: 'Eine Prüfungssimulation abschließen', progress: examsW, goal: 1, reward: 60, period: 'Woche' },
    { key: `w-days-${wk}`, title: 'An 5 Tagen lernen', progress: activeDaysW, goal: 5, reward: 80, period: 'Woche' },
  ];
  const claimed = new Set((await db.xpEvents.where('profileId').equals(profileId).filter((e) => e.ref?.startsWith('quest:') ?? false).toArray()).map((e) => e.ref));
  return qs.map((q) => ({ ...q, claimed: claimed.has('quest:' + q.key) }));
}

export async function claimQuest(profileId: string, q: Quest) {
  if (q.progress < q.goal) return;
  const ref = 'quest:' + q.key;
  if (await db.xpEvents.where('profileId').equals(profileId).filter((e) => e.ref === ref).count()) return;
  await db.xpEvents.add({ id: uid(), profileId, at: Date.now(), kind: 'achievement', amount: q.reward, ref, note: q.title });
  toast(`🎯 Quest geschafft: +${q.reward} XP`);
}
