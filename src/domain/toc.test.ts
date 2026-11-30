import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { chaptersFromToc, parseToc, chapterOfPage, chapterText } from './toc';
import { guessSubject, analyzeMaterial, moveMaterial } from './assign';
import { db } from '../db/db';
import type { Material, Subject } from '../db/types';

const pg = (n: number, b: string) => `--- Seite ${n} ---\n${b}`;
const heft = [
  pg(1, 'BIOQ01\nÖkologie'),
  pg(2, 'Inhaltsverzeichnis\nVorwort ........ 1\n1 Einführung ........ 2\n1.1 Was ist Ökologie? ........ 2\n1.2 Wie arbeiten Ökologen? ........ 3\n2 System Erde ........ 4\n2.1 Biosphäre ........ 4\n2.2 Klima ........ 5\nA. Lösungen ........ 6'),
  pg(3, 'Vorwort\nLiebe Studierende'),
  pg(4, '2 BIOQ01\n1 Einführung\n1.1 Was ist Ökologie?\nDie Ökologie untersucht Wechselbeziehungen zwischen Lebewesen.'),
  pg(5, '3 BIOQ01\n1.2 Wie arbeiten Ökologen?\nÖkologen beobachten Populationen im Biotop.'),
  pg(6, '4 BIOQ01\n2 System Erde\n2.1 Biosphäre\nDie Biosphäre umfasst alle Lebewesen.'),
  pg(7, '5 BIOQ01\n2.2 Klima\nKlima prägt Biome.'),
  pg(8, '6 BIOQ01\nA. Lösungen\n1.1 Ökologie ist …'),
].join('\n\n');

describe('Inhaltsverzeichnis', () => {
  it('liest nummerierte Einträge und erkennt den Anhang', () => {
    const t = parseToc(heft);
    expect(t.tocPage).toBe(2);
    expect(t.entries.map((e) => e.num)).toEqual(['1', '1.1', '1.2', '2', '2.1', '2.2']);
    expect(t.appendix).toBe(6);
  });
  it('ordnet Unterkapitel PDF-Seiten zu, ohne Anhang', () => {
    expect(chaptersFromToc(heft)).toEqual([
      { num: '1.1', title: 'Was ist Ökologie?', from: 4, to: 4 },
      { num: '1.2', title: 'Wie arbeiten Ökologen?', from: 5, to: 5 },
      { num: '2.1', title: 'Biosphäre', from: 6, to: 6 },
      { num: '2.2', title: 'Klima', from: 7, to: 7 },
    ]);
  });
  it('liefert Kapiteltext und Kapitel zu einer Seite', () => {
    const m = { chapters: chaptersFromToc(heft) } as Material;
    expect(chapterOfPage(m, 6)?.title).toBe('Biosphäre');
    expect(chapterText(heft, { from: 6, to: 7 })).toContain('Klima prägt Biome');
  });
  it('liefert nichts ohne Inhaltsverzeichnis', () => {
    expect(chaptersFromToc('--- Seite 1 ---\nNur Text')).toEqual([]);
  });
});

describe('Automatische Zuordnung', () => {
  const subs = ['Deutsch', 'Mathematik', 'Biologie', 'Chemie'].map((name, i) => ({ id: `s${i}`, name }) as Subject);
  it('erkennt das Fach am ILS-Kürzel im Dateinamen', () => {
    expect(guessSubject({ name: 'BIOQ01.pdf', text: '' }, subs)?.name).toBe('Biologie');
    expect(guessSubject({ name: 'CHEQ02.pdf', text: '' }, subs)?.name).toBe('Chemie');
  });
  it('erkennt das Fach an Fachbegriffen und bleibt bei Unklarheit leer', () => {
    expect(guessSubject({ name: 'scan.pdf', text: 'Die Ableitung der Funktion und das Integral. '.repeat(40) }, subs)?.name).toBe('Mathematik');
    expect(guessSubject({ name: 'scan.pdf', text: 'Heute war ein schöner Tag am Meer. '.repeat(40) }, subs)).toBeUndefined();
  });
  it('legt Themen an und zieht sie beim Fachwechsel mit', async () => {
    await db.subjects.bulkAdd(subs.map((s, i) => ({ ...s, profileId: 'pA', order: i }) as Subject));
    await db.materials.add({ id: 'm1', profileId: 'pA', name: 'BIOQ01.pdf', mime: 'application/pdf', size: 1, blob: new Blob([]), text: heft, addedAt: 0 });
    const note = await analyzeMaterial('m1');
    expect(note).toContain('Biologie');
    const m = await db.materials.get('m1');
    expect(m?.subjectId).toBe('s2');
    expect(m?.chapters).toHaveLength(4);
    const topics = await db.topics.where('subjectId').equals('s2').toArray();
    expect(topics.map((t) => t.name)).toContain('BIOQ01 · 2.1 Biosphäre');
    await moveMaterial('m1', 's3');
    expect(await db.topics.where('subjectId').equals('s3').count()).toBe(4);
    await analyzeMaterial('m1'); // erneut: keine doppelten Themen
    expect(await db.topics.where('profileId').equals('pA').count()).toBe(4);
  });
});
