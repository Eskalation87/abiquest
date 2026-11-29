import type { Card } from '../db/types';

const DAY = 86_400_000;

/** Neue Karte mit Standard-SRS-Zustand (sofort fällig). */
export function newCardState(now = Date.now()) {
  return { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now };
}

/**
 * SM-2-Variante mit vier Stufen.
 * 0 = Nochmal (falsch), 1 = Schwer, 2 = Gut, 3 = Leicht
 */
export function schedule(card: Pick<Card, 'ease' | 'interval' | 'reps' | 'lapses'>, grade: 0 | 1 | 2 | 3, now = Date.now()) {
  let { ease, interval, reps, lapses } = card;
  if (grade === 0) {
    lapses += 1;
    reps = 0;
    interval = 0;
    ease = Math.max(1.3, ease - 0.2);
    return { ease, interval, reps, lapses, due: now + 10 * 60_000, lastGrade: grade };
  }
  const q = grade + 2; // 3..5 in SM-2-Skala
  ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  reps += 1;
  if (reps === 1) interval = grade === 3 ? 3 : 1;
  else if (reps === 2) interval = grade === 1 ? 3 : 6;
  else interval = Math.round(interval * ease * (grade === 1 ? 0.8 : grade === 3 ? 1.3 : 1));
  interval = Math.max(1, interval);
  return { ease, interval, reps, lapses, due: now + interval * DAY, lastGrade: grade };
}

export const isDue = (c: Card, now = Date.now()) => c.due <= now;

/** Parst "Frage | Antwort" oder "Frage;Antwort" bzw. "Frage<TAB>Antwort" – eine Karte pro Zeile. Auch JSON-Arrays. */
export function parseCardLines(text: string): { front: string; back: string; page?: string }[] {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const json = t.match(/\[[\s\S]*\]/);
  // Fallback: einzelne {…}-Objekte lesen, falls das Array als Ganzes kaputt ist (z. B. abgeschnitten)
  const objects = () => (t.match(/\{[^{}]*\}/g) ?? []).flatMap((o) => { try { return [JSON.parse(o)]; } catch { return []; } })
    .map((x) => ({ front: String(x.front ?? x.frage ?? x.q ?? '').trim(), back: String(x.back ?? x.antwort ?? x.a ?? '').trim(), page: x.seite != null && String(x.seite).trim() ? String(x.seite).trim() : undefined }))
    .filter((x) => x.front && x.back);
  if (json) {
    try {
      const arr = JSON.parse(json[0]);
      if (Array.isArray(arr)) {
        const out = arr
          .map((x) => ({ front: String(x.front ?? x.frage ?? x.q ?? '').trim(), back: String(x.back ?? x.antwort ?? x.a ?? '').trim(), page: x.seite != null && String(x.seite).trim() ? String(x.seite).trim() : undefined }))
          .filter((x) => x.front && x.back);
        if (out.length) return out;
      }
    } catch { /* weiter mit Einzelobjekten */ }
  }
  const objs = objects();
  if (objs.length) return objs;
  return t
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-*\d.)]+\s*/, ''))
    .map((l) => l.split(/\s*\|\s*|\t|\s*;\s*/))
    .filter((p) => p.length >= 2 && p[0].trim() && p.slice(1).join(' ').trim())
    .map((p) => ({ front: p[0].trim(), back: p.slice(1).join(' | ').trim() }));
}
