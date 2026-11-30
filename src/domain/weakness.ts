/**
 * Schwächen-Analyse: Wie sicher sitzt jedes Thema?
 * Grundlage: Karteikarten-Antworten (letzte 30 Tage, neuere zählen mehr), Quiz-Ergebnisse und
 * Prüfungssimulationen (pro Fach). Ergebnis fließt in Statistik, Dashboard, Lernplan und Tutor.
 */
import { db } from '../db/db';
import type { Card, Exam, Note, Review, Subject, Topic } from '../db/types';

export interface TopicStrength {
  topicId: string;
  subjectId: string;
  name: string;
  /** 0–1, Anteil richtig (gewichtet); undefined = zu wenig Daten */
  mastery?: number;
  /** Anzahl ausgewerteter Antworten */
  evidence: number;
  /** Karten mit vielen Fehlern (Vorderseiten) */
  troubleCards: string[];
  lastQuiz?: number;
}
export interface SubjectStrength { subjectId: string; name: string; mastery?: number; exam?: number; weakTopics: number }

const DAY = 86400000;
export const WEAK = 0.7;
export const MIN_EVIDENCE = 4;

export function analyzeStrengths(input: { subjects: Subject[]; topics: Topic[]; cards: Card[]; reviews: Review[]; notes: Note[]; exams: Exam[]; now?: number }) {
  const now = input.now ?? Date.now();
  const cardById = new Map(input.cards.map((c) => [c.id, c]));
  const recent = input.reviews.filter((r) => now - r.at < 30 * DAY);

  const topics: TopicStrength[] = input.topics.map((t) => {
    let w = 0, ok = 0, n = 0;
    for (const r of recent) {
      const c = cardById.get(r.cardId);
      if (c?.topicId !== t.id) continue;
      const weight = 1 + (1 - (now - r.at) / (30 * DAY)); // neuere Antworten zählen bis doppelt
      w += weight; ok += r.grade >= 2 ? weight : 0; n++;
    }
    // Quiz: letzte zwei Durchläufe je Quiz
    let lastQuiz: number | undefined;
    for (const note of input.notes) {
      if (note.topicId !== t.id || !note.results?.length) continue;
      for (const res of note.results.slice(-2)) {
        // Jede Quizfrage zählt wie 1,5 Karten-Antworten (Quiz prüft Verständnis breiter)
        w += 1.5 * res.total; ok += 1.5 * res.correct; n += res.total;
        lastQuiz = res.correct / res.total;
      }
    }
    const troubleCards = input.cards.filter((c) => c.topicId === t.id && c.lapses >= 2).sort((a, b) => b.lapses - a.lapses).slice(0, 5).map((c) => c.front);
    return { topicId: t.id, subjectId: t.subjectId, name: t.name, mastery: n >= MIN_EVIDENCE && w ? ok / w : undefined, evidence: n, troubleCards, lastQuiz };
  });

  const subjects: SubjectStrength[] = input.subjects.map((s) => {
    const rs = recent.filter((r) => r.subjectId === s.id);
    const exams = input.exams.filter((e) => e.subjectId === s.id && e.points != null).sort((a, b) => b.startedAt - a.startedAt).slice(0, 3);
    const exam = exams.length ? exams.reduce((a, e) => a + e.points!, 0) / exams.length / 100 : undefined;
    const cardAcc = rs.length >= MIN_EVIDENCE ? rs.filter((r) => r.grade >= 2).length / rs.length : undefined;
    const parts = [cardAcc, exam].filter((x): x is number => x != null);
    return {
      subjectId: s.id, name: s.name,
      mastery: parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : undefined,
      exam,
      weakTopics: topics.filter((t) => t.subjectId === s.id && t.mastery != null && t.mastery < WEAK).length,
    };
  });

  const weakTopics = topics.filter((t) => t.mastery != null && t.mastery < WEAK).sort((a, b) => a.mastery! - b.mastery!);
  const weakSubjects = subjects.filter((s) => s.mastery != null && s.mastery < WEAK).sort((a, b) => a.mastery! - b.mastery!);
  return { topics, subjects, weakTopics, weakSubjects };
}

/** Lädt alle nötigen Daten eines Profils und analysiert sie. */
export async function loadStrengths(profileId: string) {
  const [subjects, topics, cards, reviews, notes, exams] = await Promise.all([
    db.subjects.where('profileId').equals(profileId).toArray(),
    db.topics.where('profileId').equals(profileId).toArray(),
    db.cards.where('profileId').equals(profileId).toArray(),
    db.reviews.where('profileId').equals(profileId).toArray(),
    db.notes.where('profileId').equals(profileId).toArray(),
    db.exams.where('profileId').equals(profileId).toArray(),
  ]);
  return analyzeStrengths({ subjects, topics, cards, reviews, notes, exams });
}
