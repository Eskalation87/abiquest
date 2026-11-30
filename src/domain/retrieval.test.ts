import { describe, it, expect } from 'vitest';
import { chunkText, retrieve, tokenize, sourceSummary, studySections } from './retrieval';
import type { Material } from '../db/types';

const mat = (id: string, name: string, text: string): Material => ({ id, profileId: 'p', name, mime: 'application/pdf', size: 1, blob: new Blob([]), text, addedAt: 0 });
const filler = (n: number) => Array.from({ length: n }, (_, i) => `Absatz ${i}: Allgemeine Ausführungen zur Organisation von Betrieben und Märkten in der Volkswirtschaft.`).join('\n\n');

describe('Unterlagen-Suche', () => {
  it('normalisiert deutsche Wörter', () => {
    expect(tokenize('Die Deckungsbeiträge der Spedition')).toEqual(tokenize('Deckungsbeitrag Speditionen'));
  });
  it('merkt sich Seitenzahlen beim Zerlegen', () => {
    const c = chunkText('--- Seite 1 ---\nEinleitung\n\n--- Seite 2 ---\nMitochondrien sind die Kraftwerke der Zelle.', 30);
    expect(c.at(-1)?.pages).toBe('2');
    expect(c[0].pages).toBe('1');
  });
  it('gibt kleine Unterlagen vollständig mit', () => {
    const r = retrieve([mat('a', 'Bio.pdf', 'Die Zelle ist die kleinste Einheit des Lebens.')], 'Was ist eine Zelle?');
    expect(r.complete).toBe(true);
    expect(r.chunks).toHaveLength(1);
  });
  it('findet in großen Unterlagen den passenden Abschnitt', () => {
    const text = `--- Seite 1 ---\n${filler(40)}\n\n--- Seite 7 ---\nDer Deckungsbeitrag ist die Differenz aus Umsatzerlösen und variablen Kosten.\n\n--- Seite 8 ---\n${filler(40)}`;
    const r = retrieve([mat('a', 'KLR.pdf', text)], 'Wie berechne ich den Deckungsbeitrag?', 3000);
    expect(r.complete).toBe(false);
    expect(r.chunks.some((c) => c.text.includes('Deckungsbeitrag ist'))).toBe(true);
    expect(sourceSummary(r.chunks)[0]).toContain('S. 7');
  });
  it('teilt Dokumente in Lernabschnitte', () => {
    const s = studySections(mat('a', 'x', filler(300)), 9000);
    expect(s.length).toBeGreaterThan(1);
    expect(s.every((x) => x.text.length <= 9000)).toBe(true);
  });
});

describe('Textqualität', async () => {
  const { textQuality } = await import('./retrieval');
  it('erkennt normalen deutschen Text als lesbar', () => {
    expect(textQuality('Die Ökologie untersucht die Beziehungen der Lebewesen untereinander und mit ihrer Umwelt. Das Ökosystem besteht aus Biotop und Biozönose.').readable).toBe(true);
  });
  it('erkennt Zeichensalat', () => {
    expect(textQuality('ÿþ#~^°§$€¥¤¶•ª±×÷¿¡ ÿþ#~^°§$€¥¤¶•ª±×÷¿¡ ÿþ#~^°§$€¥¤¶•ª±×÷¿¡').readable).toBe(false);
  });
});

describe('Heft-Bereinigung', async () => {
  const { cleanStudyText } = await import('./retrieval');
  const page = (n: number, body: string) => `--- Seite ${n} ---\n${body}`;
  const heft = [
    page(1, 'BIOQ01\nÖkologie\nTeil 1'),
    page(2, '© Fernstudienzentrum Hamburg\nAlle Rechte vorbehalten. Das Studienheft ist urheberrechtlich geschützt.'),
    page(3, 'Inhaltsverzeichnis\n1 Einführung ........................ 3\n1.1 Was ist Ökologie? ........... 4'),
    ...[4, 5, 6, 7, 8].map((n) => page(n, `${n} BIOQ01\n1 Einführung\nDie Ökologie untersucht Wechselbeziehungen. Seepferdchen werden von ih -\nren Fressfeinden kaum entdeckt.\n2.${n} Definieren Sie Begriff ${n}.\n${'_'.repeat(300)}\n© Fernstudienzentrum Hamburg`)),
    page(9, 'F. Sachwortverzeichnis\nabiotisch ........ 8\nBiom ........ 22'),
  ].join('\n\n');
  const clean = cleanStudyText(heft);
  it('entfernt Antwortlinien, Kopfzeilen und Silbentrennung', () => {
    expect(clean).not.toContain('___');
    expect(clean).not.toMatch(/BIOQ01|Fernstudienzentrum/);
    expect(clean).toContain('ihren Fressfeinden');
    expect(clean).toContain('2.6 Definieren Sie Begriff 6.');
  });
  it('lässt Titel, Impressum und Verzeichnisse weg, behält Seitenmarken', () => {
    expect(clean).not.toMatch(/Inhaltsverzeichnis|Sachwortverzeichnis|Rechte vorbehalten/);
    expect(clean.startsWith('--- Seite 4 ---')).toBe(true);
  });
  it('lässt kurze eigene Notizen unverändert', () => {
    expect(cleanStudyText('Mitochondrien = Kraftwerke der Zelle')).toBe('Mitochondrien = Kraftwerke der Zelle');
  });
});
