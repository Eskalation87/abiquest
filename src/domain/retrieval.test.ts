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
