/**
 * Inhaltsverzeichnis eines Studienhefts erkennen und Kapitel den PDF-Seiten zuordnen.
 * Daraus entstehen automatisch Themen, und Karten/Lernzettel lassen sich Kapiteln zuordnen.
 * Läuft komplett auf dem Gerät.
 */
import type { Material } from '../db/types';

export interface TocEntry { num: string; title: string; level: number; printed: number }
export interface Chapter { num: string; title: string; from: number; to: number; topicId?: string }

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();

/** Zerlegt Text mit Seitenmarken in { Seitennummer → Text }. */
export function splitPages(text: string): { n: number; body: string }[] {
  const parts = text.split(/^--- Seite (\d+) ---\n?/m);
  const out: { n: number; body: string }[] = [];
  for (let i = 1; i < parts.length; i += 2) out.push({ n: +parts[i], body: parts[i + 1] ?? '' });
  return out;
}

/** Liest nummerierte Einträge („2.1 Biosphäre ....... 17") aus den Verzeichnisseiten. */
export function parseToc(text: string): { entries: TocEntry[]; tocPage?: number; appendix?: number } {
  const pages = splitPages(text);
  let tocPage: number | undefined;
  let appendix: number | undefined;
  const entries: TocEntry[] = [];
  for (const p of pages) {
    const lines = p.body.split('\n');
    const found: TocEntry[] = [];
    for (const raw of lines) {
      const l = raw.replace(/\s+/g, ' ').trim();
      const m = l.match(/^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+(.+?)\s*(?:\.\s?){3,}\s*(\d{1,4})$/);
      // Anhang („A. Lösungen …… 59") begrenzt das letzte Kapitel
      const a = !m && l.match(/^[A-H]\.\s+.+?\s*(?:\.\s?){3,}\s*(\d{1,4})$/);
      if (a && appendix == null) appendix = +a[1];
      if (!m) continue;
      found.push({ num: m[1], title: m[2].replace(/\s*\.+$/, '').trim(), level: m[1].split('.').length, printed: +m[3] });
    }
    // Eine Verzeichnisseite hat mehrere solcher Zeilen
    if (found.length >= 3) {
      tocPage ??= p.n;
      entries.push(...found);
    } else if (entries.length) break; // Verzeichnis ist zu Ende
  }
  return { entries, tocPage, appendix };
}

/**
 * Ordnet Kapitel den PDF-Seiten zu: Zuerst wird die Kapitelüberschrift im Text gesucht,
 * sonst über den Abstand zwischen gedruckter und PDF-Seitenzahl geschätzt.
 */
export function chaptersFromToc(text: string): Chapter[] {
  const { entries, tocPage, appendix } = parseToc(text);
  if (!entries.length) return [];
  const pages = splitPages(text).filter((p) => tocPage == null || p.n > tocPage);
  const lastPage = pages.at(-1)?.n ?? 0;
  const top = Math.min(...entries.map((e) => e.level));
  // Unterkapitel (1.1, 1.2 …) als Themen – handliche Lerneinheiten; bei zu vielen/zu wenigen die Hauptkapitel
  const sub = entries.filter((e) => e.level === top + 1);
  let chosen = sub.length >= 2 && sub.length <= 30 ? entries.filter((e) => e.level <= top + 1) : entries.filter((e) => e.level === top);
  // Ein Hauptkapitel mit Unterkapiteln wird durch diese vertreten
  chosen = chosen.filter((e, i) => !(e.level === top && chosen[i + 1]?.level === top + 1 && chosen[i + 1].num.startsWith(e.num + '.')));
  if (!chosen.length) return [];

  const findStart = (e: TocEntry, after: number) => {
    const head = norm(`${e.num} ${e.title}`);
    for (const p of pages) {
      if (p.n < after) continue;
      if (p.body.split('\n').some((l) => { const n = norm(l); return n === head || (n.startsWith(head) && n.length < head.length + 40); })) return p.n;
    }
    return undefined;
  };
  const starts: (number | undefined)[] = [];
  let after = 0;
  for (const e of chosen) { const s = findStart(e, after); starts.push(s); if (s) after = s; }
  // Abstand PDF-Seite – gedruckte Seite aus den Treffern schätzen (Median)
  const offs = chosen.map((e, i) => (starts[i] != null ? starts[i]! - e.printed : null)).filter((x): x is number => x != null).sort((a, b) => a - b);
  const offset = offs.length ? offs[Math.floor(offs.length / 2)] : 0;
  const from = chosen.map((e, i) => starts[i] ?? e.printed + offset);
  // Anhang-Beginn: bevorzugt dessen Überschrift, sonst gedruckte Seite + Abstand
  const end = appendix != null ? Math.min(lastPage, appendix + offset - 1) : lastPage;
  // Das jeweils erste Unterkapitel beginnt mit seinem Hauptkapitel (Lernziele/Einleitung gehören dazu)
  const parentStart = (e: TocEntry) => {
    const parent = entries.find((p) => p.level === e.level - 1 && e.num.startsWith(p.num + '.'));
    const isFirst = parent && chosen.find((c) => c.num.startsWith(parent.num + '.')) === e;
    return isFirst ? findStart(parent!, 0) : undefined;
  };
  const begin = chosen.map((e, i) => Math.min(from[i], parentStart(e) ?? from[i]));
  return chosen.map((e, i) => ({
    num: e.num, title: e.title, from: begin[i],
    to: Math.max(begin[i], Math.min(end, (begin[i + 1] ?? end + 1) - 1)),
  })).filter((c) => c.from > 0 && c.from <= lastPage);
}

/** Kurzname eines Dokuments für Themen, z. B. „BIOQ01" aus „BIOQ01.pdf". */
export function docLabel(name: string) {
  const base = name.replace(/\.[a-z0-9]+$/i, '').trim();
  return base.length > 24 ? base.slice(0, 24) + '…' : base;
}

/** Erste Seitenzahl aus einer Angabe wie „9–10". */
export const firstPage = (pages?: string) => (pages ? parseInt(pages, 10) : NaN);

/** Kapitel, zu dem eine Seite gehört. */
export function chapterOfPage(m: Material, page: number): Chapter | undefined {
  if (!Number.isFinite(page)) return undefined;
  return m.chapters?.find((c) => page >= c.from && page <= c.to);
}

/** Text der Seiten eines Kapitels (für Lernzettel, Quiz usw.). */
export function chapterText(text: string, c: Pick<Chapter, 'from' | 'to'>) {
  return splitPages(text).filter((p) => p.n >= c.from && p.n <= c.to).map((p) => `--- Seite ${p.n} ---\n${p.body}`).join('\n\n');
}
