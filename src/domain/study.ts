/**
 * Lernstoff zu einem Thema: Quelltext aus den Unterlagen bestimmen und Ergebnisse speichern.
 */
import { db, uid } from '../db/db';
import type { Material, Note, NoteKind, PracticeTask, Profile, QuizQuestion, Subject, Topic } from '../db/types';
import { formatSources, materialsFor, retrieve, sourceSummary, studyText } from './retrieval';
import { chapterText, docLabel } from './toc';

export interface TopicSource { text: string; label: string; materialId?: string; complete: boolean }

/** Maximal so viel Text geht pro Auftrag an die KI (Kapitel sind meist deutlich kürzer). */
const MAX_CHARS = 30000;

/**
 * Text, auf dem Lernzettel/Quiz/Aufgaben zu einem Thema beruhen:
 * 1. Kapitel aus dem Inhaltsverzeichnis → genau dessen Seiten.
 * 2. Sonst die passendsten Stellen in den Unterlagen des Fachs.
 */
export function sourceForTopic(topic: Topic, materials: Material[]): TopicSource | null {
  for (const m of materials) {
    const c = m.chapters?.find((x) => x.topicId === topic.id);
    if (c && m.text) {
      const text = chapterText(studyText(m), c);
      if (text.trim()) {
        return { text: text.slice(0, MAX_CHARS), label: `${docLabel(m.name)}, S. ${c.from}${c.to > c.from ? `–${c.to}` : ''}`, materialId: m.id, complete: text.length <= MAX_CHARS };
      }
    }
  }
  const pool = materialsFor(materials, topic.subjectId);
  if (!pool.length) return null;
  const found = retrieve(pool, topic.name.replace(/^.*·\s*[\d.]+\s*/, ''), 16000);
  if (!found.chunks.length) return null;
  return { text: formatSources(found.chunks), label: sourceSummary(found.chunks).join(' · '), complete: false };
}

export const NOTE_LABEL: Record<NoteKind, { icon: string; name: string }> = {
  lernzettel: { icon: '📄', name: 'Lernzettel' },
  zusammenfassung: { icon: '📝', name: 'Zusammenfassung' },
  quiz: { icon: '❓', name: 'Quiz' },
  aufgaben: { icon: '✏️', name: 'Übungsaufgaben' },
};

export async function saveNote(n: Omit<Note, 'id' | 'createdAt'>) {
  const note: Note = { ...n, id: uid(), createdAt: Date.now() };
  await db.notes.add(note);
  return note;
}

/** Quiz-Antworten aus KI-JSON lesen (tolerant gegenüber Feldnamen und Begleittext). */
export function parseQuiz(text: string): QuizQuestion[] {
  const arr = extractArray(text);
  return arr.map((x) => {
    const optionen = (x.optionen ?? x.options ?? x.antworten ?? []).map((o: unknown) => String(o).trim()).filter(Boolean);
    let richtig = Number(x.richtig ?? x.correct ?? x.loesung ?? -1);
    if (!Number.isInteger(richtig) && typeof x.richtig === 'string') richtig = optionen.indexOf(x.richtig);
    // 1-basiert geliefert?
    if (richtig === optionen.length && optionen.length) richtig -= 1;
    return { frage: String(x.frage ?? x.question ?? '').trim(), optionen, richtig, erklaerung: x.erklaerung ?? x.explanation, seite: x.seite != null ? String(x.seite) : undefined };
  }).filter((q) => q.frage && q.optionen.length >= 2 && q.richtig >= 0 && q.richtig < q.optionen.length);
}

export function parseTasks(text: string): PracticeTask[] {
  return extractArray(text).map((x) => ({
    aufgabe: String(x.aufgabe ?? x.task ?? '').trim(),
    afb: x.afb ? String(x.afb) : undefined,
    punkte: x.punkte != null ? Number(x.punkte) : undefined,
    loesung: String(x.loesung ?? x.musterloesung ?? x.solution ?? '').trim(),
  })).filter((t) => t.aufgabe && t.loesung);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractArray(text: string): any[] {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const m = t.match(/\[[\s\S]*\]/);
  if (m) { try { const v = JSON.parse(m[0]); if (Array.isArray(v)) return v; } catch { /* weiter */ } }
  try { const v = JSON.parse(t); if (Array.isArray(v)) return v; if (Array.isArray(v?.fragen)) return v.fragen; if (Array.isArray(v?.aufgaben)) return v.aufgaben; } catch { /* leer */ }
  return [];
}

/** Profil-spezifischer Hinweis für die Erstellung (IHK vs. Abitur). */
export function audience(p: Profile, s: Subject) {
  return p.type === 'wfw'
    ? `für die IHK-Weiterbildung Geprüfte/r Wirtschaftsfachwirt/in, Handlungsbereich „${s.name}“. Rechenwege immer vollständig zeigen; Praxisbeispiele aus Spedition/Luftfracht, wo es zum Text passt.`
    : `für die Abiturprüfung im Fach ${s.name}${s.level ? ` (${s.level})` : ''}. Operatoren und Anforderungsbereiche (I Reproduktion, II Transfer, III Beurteilung) berücksichtigen.`;
}
