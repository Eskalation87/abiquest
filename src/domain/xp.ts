import type { XpEvent, XpKind } from '../db/types';

export const XP = { focus: 15, unit: 30, topic: 50, test: 75, exam: 100 } as const;

/** Tageslimits gegen XP-Farming */
export const DAILY_CAP: Partial<Record<XpKind, number>> = { focus: 8, unit: 4, review: 300 };

/** XP, die für Level n insgesamt nötig sind (sanft steigend). */
export const xpForLevel = (n: number) => Math.round(100 * (n - 1) * (1 + (n - 1) * 0.15));

export function levelFromXp(total: number) {
  let lvl = 1;
  while (xpForLevel(lvl + 1) <= total) lvl++;
  const base = xpForLevel(lvl);
  const next = xpForLevel(lvl + 1);
  return { level: lvl, into: total - base, span: next - base, progress: (total - base) / (next - base) };
}

export const LEVEL_TITLES = ['Neuling', 'Lernende:r', 'Entdecker:in', 'Wissensjäger:in', 'Stratege:in', 'Experte:in', 'Meister:in', 'Großmeister:in', 'Legende'];
export const levelTitle = (lvl: number) => LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((lvl - 1) / 3))];

export const totalXp = (events: XpEvent[]) => events.reduce((s, e) => s + e.amount, 0);

/** XP für eine Karten-Wiederholung: nur fällige Karten zählen. */
export function reviewXp(wasDue: boolean, grade: number) {
  if (!wasDue) return 0;
  return grade === 0 ? 1 : grade === 1 ? 2 : 3;
}

/** Prüft, ob ein Ereignis heute noch XP geben darf. */
export function allowedToday(events: XpEvent[], kind: XpKind, now = Date.now(), ref?: string) {
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const today = events.filter((e) => e.at >= start.getTime() && e.kind === kind);
  if (ref && today.some((e) => e.ref === ref)) return false;
  const cap = DAILY_CAP[kind];
  if (kind === 'review') return today.reduce((s, e) => s + e.amount, 0) < (cap ?? Infinity);
  return cap === undefined || today.length < cap;
}

const dkey = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };

/**
 * Lernserie mit Freezes: Ein verpasster Tag verbraucht einen Freeze
 * (Start mit 1 Freeze, +1 je 7 Serientage, max. 3). Ohne Freeze beginnt die
 * Serie neu – XP und Level bleiben immer erhalten. Heute zählt erst als
 * verpasst, wenn der Tag vorbei ist.
 */
export function computeStreak(activeDays: number[], now = Date.now()) {
  const set = new Set(activeDays.map(dkey));
  if (!activeDays.length) return { streak: 0, freezesLeft: 1, activeToday: false };
  const d = new Date(Math.min(...activeDays)); d.setHours(12, 0, 0, 0);
  const end = new Date(now); end.setHours(12, 0, 0, 0);
  let streak = 0, freezes = 1;
  while (d.getTime() <= end.getTime()) {
    const isToday = d.getTime() === end.getTime();
    if (set.has(dkey(d.getTime()))) {
      streak++;
      if (streak % 7 === 0) freezes = Math.min(3, freezes + 1);
    } else if (!isToday) {
      if (freezes > 0) freezes--; else streak = 0;
    }
    d.setDate(d.getDate() + 1);
  }
  return { streak, freezesLeft: freezes, activeToday: set.has(dkey(now)) };
}

export interface AchievementDef { key: string; title: string; desc: string; icon: string; check: (s: StatsSnapshot) => boolean }
export interface StatsSnapshot { totalXp: number; reviews: number; cards: number; streak: number; exams: number; focusMin: number; topicsDone: number; materials: number; chats: number }

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: 'first-card', title: 'Erste Karte', desc: 'Erste Karteikarte erstellt', icon: '🃏', check: (s) => s.cards >= 1 },
  { key: 'cards-100', title: 'Kartensammler', desc: '100 Karteikarten', icon: '📚', check: (s) => s.cards >= 100 },
  { key: 'reviews-50', title: 'Wiederholer', desc: '50 Wiederholungen', icon: '🔁', check: (s) => s.reviews >= 50 },
  { key: 'reviews-500', title: 'Gedächtnisprofi', desc: '500 Wiederholungen', icon: '🧠', check: (s) => s.reviews >= 500 },
  { key: 'streak-3', title: 'Dranbleiber', desc: '3 Tage Lernserie', icon: '🔥', check: (s) => s.streak >= 3 },
  { key: 'streak-14', title: 'Eiserner Wille', desc: '14 Tage Lernserie', icon: '⚡', check: (s) => s.streak >= 14 },
  { key: 'exam-1', title: 'Prüfungsluft', desc: 'Erste Prüfungssimulation', icon: '📝', check: (s) => s.exams >= 1 },
  { key: 'exam-10', title: 'Prüfungsfest', desc: '10 Simulationen', icon: '🏆', check: (s) => s.exams >= 10 },
  { key: 'focus-300', title: 'Tiefenfokus', desc: '5 Stunden Fokuszeit', icon: '⏱️', check: (s) => s.focusMin >= 300 },
  { key: 'topic-1', title: 'Aha-Moment', desc: 'Erstes Thema verstanden', icon: '💡', check: (s) => s.topicsDone >= 1 },
  { key: 'material-1', title: 'Archivar', desc: 'Erstes Material hochgeladen', icon: '📎', check: (s) => s.materials >= 1 },
  { key: 'tutor-1', title: 'Neugierig', desc: 'Erstes Tutor-Gespräch', icon: '💬', check: (s) => s.chats >= 1 },
  { key: 'xp-1000', title: 'Tausender', desc: '1.000 XP gesammelt', icon: '💎', check: (s) => s.totalXp >= 1000 },
];
