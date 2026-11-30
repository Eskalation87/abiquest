import { describe, it, expect } from 'vitest';
import { analyzeStrengths } from './weakness';
import type { Card, Note, Review } from '../db/types';

const now = Date.UTC(2026, 10, 30);
const card = (id: string, topicId: string, lapses = 0) => ({ id, topicId, subjectId: 's', front: `Karte ${id}`, lapses }) as Card;
const rev = (cardId: string, grade: 0 | 1 | 2 | 3, daysAgo = 1) => ({ id: cardId + daysAgo + grade + Math.random(), cardId, subjectId: 's', grade, at: now - daysAgo * 86400000 }) as Review;

describe('Schwächen-Analyse', () => {
  const base = { subjects: [{ id: 's', name: 'Bio' }] as never, topics: [{ id: 't1', subjectId: 's', name: 'Zelle' }, { id: 't2', subjectId: 's', name: 'Ökologie' }, { id: 't3', subjectId: 's', name: 'Neu' }] as never, exams: [], now };
  it('erkennt schwache und starke Themen, ohne Daten keine Bewertung', () => {
    const cards = [card('a', 't1', 3), card('b', 't1'), card('c', 't2')];
    const reviews = [rev('a', 0), rev('a', 0), rev('b', 1), rev('b', 2), rev('c', 3), rev('c', 2), rev('c', 3), rev('c', 2)];
    const r = analyzeStrengths({ ...base, cards, reviews, notes: [] });
    const t1 = r.topics.find((t) => t.topicId === 't1')!;
    expect(t1.mastery).toBeLessThan(0.7);
    expect(t1.troubleCards).toEqual(['Karte a']);
    expect(r.topics.find((t) => t.topicId === 't2')!.mastery).toBe(1);
    expect(r.topics.find((t) => t.topicId === 't3')!.mastery).toBeUndefined();
    expect(r.weakTopics.map((t) => t.topicId)).toEqual(['t1']);
  });
  it('bezieht Quiz-Ergebnisse ein und ignoriert alte Antworten', () => {
    const notes = [{ topicId: 't2', results: [{ at: now, correct: 2, total: 8, wrong: [] }] }] as unknown as Note[];
    const r = analyzeStrengths({ ...base, cards: [card('c', 't2')], reviews: [rev('c', 3, 40), rev('c', 3, 40)], notes });
    const t2 = r.topics.find((t) => t.topicId === 't2')!;
    expect(t2.mastery).toBeCloseTo(0.25);
    expect(t2.lastQuiz).toBe(0.25);
  });
});
