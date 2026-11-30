/**
 * Suche in den eigenen Unterlagen (läuft komplett auf dem Gerät).
 * Dokumente werden in Abschnitte mit Seitenangabe zerlegt; zu einer Frage werden
 * die passendsten Abschnitte per BM25-Stichwortsuche (mit leichter deutscher
 * Wortstamm-Bildung) gefunden und als Quellen an die KI übergeben.
 */
import type { Material } from '../db/types';

export interface Chunk {
  materialId: string;
  materialName: string;
  index: number; // laufende Nummer im Dokument
  pages?: string; // z. B. "3" oder "3–4"
  text: string;
}

const STOP = new Set(('der die das den dem des ein eine einer eines einem einen und oder aber nicht kein keine ist sind war waren wird werden wurde '
  + 'hat haben hatte mit von zu zum zur im in an am auf aus bei für fur über uber unter nach vor bis durch als wie was wer wo warum weshalb '
  + 'ich du er sie es wir ihr mich mir dich dir uns euch sich mein dein sein ihr unser euer man auch noch nur schon sehr mehr so dann denn '
  + 'dass daß diese dieser dieses diesem diesen jene jener welche welcher welches kann können konnen muss müssen soll sollen will bitte mal '
  + 'erkläre erklaere erklär erklaer frage fragen antwort beispiel einfach einfacher verstehe verstehen genau ganz gibt geben etwa etwas').split(' '));

/** Kleinbuchstaben, Umlaute normalisieren, Stoppwörter weg, einfache Endungen kürzen. */
export function tokenize(text: string): string[] {
  return text.toLowerCase()
    .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w))
    .map((w) => stem(stem(w)));
}

function stem(w: string) {
  if (/^\d+$/.test(w)) return w;
  for (const suf of ['ungen', 'heiten', 'keiten', 'ung', 'heit', 'keit', 'ern', 'en', 'er', 'es', 'em', 'e', 'n', 's']) {
    if (w.length - suf.length >= 4 && w.endsWith(suf)) return w.slice(0, -suf.length);
  }
  return w;
}

/**
 * Bereinigt ausgelesenen Heft-Text für Lernzwecke (typisch für Studienhefte):
 * Antwortlinien (____), Punktlinien im Verzeichnis, wiederkehrende Kopf-/Fußzeilen,
 * Silbentrennung am Zeilenende, Impressum-, Titel-, Inhalts- und Stichwortverzeichnis-Seiten.
 * Seitenmarken („--- Seite N ---") bleiben erhalten.
 */
export function cleanStudyText(text: string): string {
  const parts = text.split(/^--- Seite (\d+) ---\n?/m);
  const pages: { n?: number; body: string }[] = [];
  if (parts[0].trim()) pages.push({ body: parts[0] });
  for (let i = 1; i < parts.length; i += 2) pages.push({ n: +parts[i], body: parts[i + 1] ?? '' });

  // Zeilen ohne Ziffern vergleichen: „3 Ökosysteme" und „Ökosysteme 3" sind dieselbe Kopfzeile
  const key = (l: string) => l.replace(/[\d_.]+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const edge = (b: string) => { const ls = b.split('\n').map((x) => x.trim()).filter(Boolean); return [...ls.slice(0, 3), ...ls.slice(-2)]; };
  const freq = new Map<string, number>();
  for (const p of pages) for (const k of new Set(edge(p.body).map(key))) if (k) freq.set(k, (freq.get(k) ?? 0) + 1);
  const minRepeat = Math.max(3, Math.ceil(pages.length * 0.12));
  const isHeader = (l: string) => {
    const k = key(l);
    if (!k) return /^\s*\d{1,4}\s*$/.test(l); // reine Seitenzahl
    return k.length <= 60 && (freq.get(k) ?? 0) >= minRepeat;
  };

  const out: string[] = [];
  for (const p of pages) {
    let b = p.body
      .replace(/_{3,}/g, ' ')              // Antwortlinien
      .replace(/(?:\.\s?){4,}\s*\d*/g, ' ') // Punktlinien im Verzeichnis
      .replace(/(\p{L}) ?-\n(\p{Ll})/gu, '$1$2'); // Silbentrennung („ih -\nren")
    const lines = b.split('\n');
    const n = lines.length;
    b = lines.filter((l, i) => !((i < 4 || i >= n - 3) && (isHeader(l) || /^\s*\p{Lu}\s*$/u.test(l)))).join('\n')
      .replace(/^[ \t]+$/gm, '').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const plain = b.replace(/\s+/g, ' ');
    const paged = p.n != null && pages.length > 3; // Filter nur für Hefte mit mehreren Seiten
    const short = paged && plain.length < 60;
    const legal = paged && /alle rechte vorbehalten|urheberrechtlich geschützt|personenbezeichnungen/i.test(plain) && plain.length < 2500;
    const index = paged && (/^(?:[A-Z]\.\s*)?(?:inhaltsverzeichnis|sachwortverzeichnis|stichwortverzeichnis|literaturverzeichnis|abbildungsverzeichnis|register|index)\b/im.test(b)
      || (() => { const ls = b.split('\n').filter((l) => l.trim()); return ls.length > 8 && ls.filter((l) => /\s\d{1,3}\s*$/.test(l)).length / ls.length > 0.5; })());
    if (short || legal || index) continue;
    if (!b) continue;
    out.push(p.n != null ? `--- Seite ${p.n} ---\n${b}` : b);
  }
  return out.join('\n\n');
}

/** Zerlegt einen Text in Abschnitte (~size Zeichen) an Absatzgrenzen und merkt sich die Seiten. */
export function chunkText(text: string, size = 1800, pageBreakAt = 0.3): { text: string; pages?: string }[] {
  const out: { text: string; pages?: string }[] = [];
  let page: number | undefined;
  let buf = '';
  let first: number | undefined;
  let last: number | undefined;
  const flush = () => {
    const t = buf.trim();
    if (t) out.push({ text: t, pages: first == null ? undefined : first === last ? `${first}` : `${first}–${last}` });
    buf = ''; first = undefined; last = undefined;
  };
  for (const para of text.split(/\n\s*\n/)) {
    const m = para.match(/^--- Seite (\d+) ---\s*/);
    if (m) {
      page = +m[1];
      // An Seitenwechseln neu beginnen, damit Seitenangaben genau bleiben
      if (buf.length > size * pageBreakAt) flush();
    }
    const body = m ? para.slice(m[0].length) : para;
    if (!body.trim()) continue;
    // sehr lange Absätze an Satzgrenzen teilen
    const pieces = body.length > size ? body.match(new RegExp(`[\\s\\S]{1,${size}}(?:[.!?](?=\\s)|$)`, 'g')) ?? [body] : [body];
    for (const piece of pieces) {
      if (buf.length + piece.length > size && buf.trim()) flush();
      if (first == null) first = page;
      last = page;
      buf += (buf ? '\n\n' : '') + piece.trim();
    }
  }
  flush();
  return out;
}

const cleanCache = new Map<string, { src: string; clean: string }>();
/** Bereinigter Text eines Materials (zwischengespeichert, da bei jeder Frage gebraucht). */
export function studyText(m: Material): string {
  const c = cleanCache.get(m.id);
  if (c && c.src === m.text) return c.clean;
  const clean = cleanStudyText(m.text ?? '');
  cleanCache.set(m.id, { src: m.text ?? '', clean });
  return clean;
}

export function chunksOf(materials: Material[], size = 1800): Chunk[] {
  return materials.filter((m) => m.text?.trim()).flatMap((m) =>
    chunkText(studyText(m), size).map((c, i) => ({ materialId: m.id, materialName: m.name, index: i, pages: c.pages, text: c.text })));
}

/** BM25-Bewertung aller Abschnitte zu einer Anfrage. */
export function rank(chunks: Chunk[], query: string): { chunk: Chunk; score: number }[] {
  const q = [...new Set(tokenize(query))];
  if (!q.length || !chunks.length) return chunks.map((chunk) => ({ chunk, score: 0 }));
  const docs = chunks.map((c) => tokenize(c.text));
  const avg = docs.reduce((a, d) => a + d.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length, k1 = 1.4, b = 0.75;
  return chunks.map((chunk, i) => {
    const d = docs[i];
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    for (const t of q) {
      // auch Teilwörter zählen (Komposita: „Deckungsbeitrag" ↔ „beitrag")
      let f = tf.get(t) ?? 0;
      if (!f && t.length >= 5) for (const [w, n] of tf) if (w.includes(t) || (w.length >= 5 && t.includes(w))) f += n * 0.5;
      if (!f) continue;
      const n = df.get(t) ?? 1;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.length / avg));
    }
    return { chunk, score };
  });
}

export interface Retrieved { chunks: Chunk[]; complete: boolean; totalChars: number }

/**
 * Liefert die Quellen für eine Anfrage.
 * Passen alle Unterlagen ins Budget, werden sie vollständig übergeben (beste Qualität).
 * Sonst die relevantesten Abschnitte; ohne Treffer die Anfänge der Dokumente.
 */
export function retrieve(materials: Material[], query: string, budget = 24000): Retrieved {
  const all = chunksOf(materials);
  const totalChars = all.reduce((a, c) => a + c.text.length, 0);
  if (totalChars <= budget) return { chunks: all, complete: true, totalChars };
  const ranked = rank(all, query).sort((a, b) => b.score - a.score);
  const picked: Chunk[] = [];
  let used = 0;
  const hits = ranked.filter((r) => r.score > 0);
  for (const r of hits) {
    if (used + r.chunk.text.length > budget) continue;
    picked.push(r.chunk); used += r.chunk.text.length;
    // Nachbarabschnitt mitnehmen, wenn Platz ist (Zusammenhang)
    const next = all.find((c) => c.materialId === r.chunk.materialId && c.index === r.chunk.index + 1);
    if (next && r.score > (hits[0]?.score ?? 0) * 0.6 && !picked.includes(next) && used + next.text.length <= budget) { picked.push(next); used += next.text.length; }
  }
  if (!picked.length) {
    // Keine Stichworttreffer: erste Abschnitte jedes Dokuments als Überblick
    for (let i = 0; used < budget * 0.5; i++) {
      const round = all.filter((c) => c.index === i);
      if (!round.length) break;
      for (const c of round) if (used + c.text.length <= budget * 0.5) { picked.push(c); used += c.text.length; }
    }
  }
  picked.sort((a, b) => (a.materialName === b.materialName ? a.index - b.index : a.materialName.localeCompare(b.materialName)));
  return { chunks: picked, complete: false, totalChars };
}

export const sourceLabel = (c: Chunk) => `${c.materialName}${c.pages ? `, S. ${c.pages}` : ''}`;

/** Quellenblock für den Prompt. */
export function formatSources(chunks: Chunk[]): string {
  return chunks.map((c) => `[Quelle: ${sourceLabel(c)}]\n${c.text}`).join('\n\n');
}

/** Kurze Liste der verwendeten Dokumente (für die Anzeige unter Antworten). */
export function sourceSummary(chunks: Chunk[]): string[] {
  const byDoc = new Map<string, Set<string>>();
  for (const c of chunks) {
    const s = byDoc.get(c.materialName) ?? new Set<string>();
    if (c.pages) s.add(c.pages);
    byDoc.set(c.materialName, s);
  }
  return [...byDoc].map(([name, pages]) => (pages.size ? `${name} (S. ${[...pages].slice(0, 6).join(', ')}${pages.size > 6 ? ' …' : ''})` : name));
}

/** Größere Abschnitte für die Karten-/Aufgabenerstellung (ein Abschnitt = ein KI-Auftrag). */
export function studySections(m: Material, size = 5000) {
  return chunkText(studyText(m), size, 0.6).map((c, i) => ({ index: i, pages: c.pages, text: c.text, preview: c.text.replace(/\s+/g, ' ').slice(0, 80) }));
}

/**
 * Grobe Prüfung, ob ein Text lesbar ist (z. B. kaputte PDF-Schriftkodierung erzeugt Zeichensalat).
 * Liefert den Anteil normaler Zeichen und ob typische deutsche/englische Funktionswörter vorkommen.
 */
export function textQuality(text: string) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return { readable: false, ratio: 0 };
  const normal = (t.match(/[A-Za-zÄÖÜäöüß0-9 .,;:!?()\-–„“"'%/]/g) ?? []).length;
  const ratio = normal / t.length;
  const words = t.toLowerCase().split(/[^a-zäöüß]+/).filter(Boolean);
  const common = words.filter((w) => ['der', 'die', 'das', 'und', 'ist', 'in', 'von', 'mit', 'the', 'and', 'of', 'el', 'la', 'de', 'y'].includes(w)).length;
  return { readable: ratio > 0.85 && (words.length < 30 || common / words.length > 0.03), ratio };
}

/** Materialien eines Fachs (inkl. noch keinem Fach zugeordneter). */
export function materialsFor(materials: Material[], subjectId?: string) {
  return materials.filter((m) => m.text?.trim() && (!subjectId || !m.subjectId || m.subjectId === subjectId));
}

/** Zufällige, über die Dokumente verteilte Abschnitte (z. B. für Prüfungsaufgaben ohne Schwerpunkt). */
export function sampleChunks(materials: Material[], budget = 14000, rnd: () => number = Math.random): Chunk[] {
  const all = chunksOf(materials).filter((c) => c.text.length > 300);
  const pool = all.length ? all : chunksOf(materials);
  const shuffled = pool.map((c) => ({ c, k: rnd() })).sort((a, b) => a.k - b.k).map((x) => x.c);
  const picked: Chunk[] = [];
  let used = 0;
  for (const c of shuffled) {
    if (used + c.text.length > budget) continue;
    picked.push(c); used += c.text.length;
    if (used > budget * 0.9) break;
  }
  return picked.sort((a, b) => (a.materialName === b.materialName ? a.index - b.index : a.materialName.localeCompare(b.materialName)));
}
