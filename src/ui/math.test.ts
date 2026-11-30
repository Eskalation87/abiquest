import { describe, it, expect } from 'vitest';
import { extractMath, hasMath, texToPlain } from './math';
import { plainForSpeech } from './speech';

describe('Formeln', () => {
  it('erkennt abgesetzte und eingebettete Formeln, aber keine Geldbeträge', () => {
    const r = extractMath('Es gilt $$\\frac{1}{4}+\\frac{2}{4}=\\frac{3}{4}$$ und $a \\cdot b$ bzw. \\(x^2\\).');
    expect(r.parts).toEqual(expect.arrayContaining([
      { tex: '\\frac{1}{4}+\\frac{2}{4}=\\frac{3}{4}', display: true },
      { tex: 'a \\cdot b', display: false },
      { tex: 'x^2', display: false },
    ]));
    expect(r.parts).toHaveLength(3);
    expect(r.text).not.toContain('$');
    expect(hasMath('Das kostet 5 $ und 10 $.')).toBe(false);
    expect(hasMath('Kein Mathe hier')).toBe(false);
  });
  it('macht Formeln lesbar für Vorlesen und Ersatzanzeige', () => {
    expect(texToPlain('\\frac{1}{4}+\\frac{2}{4}=\\frac{3}{4}')).toBe('1/4+2/4=3/4');
    expect(texToPlain('Zähler \\cdot Zähler')).toBe('Zähler · Zähler');
    expect(texToPlain('x^{2} + \\sqrt{9}')).toBe('x² + √(9)');
    expect(plainForSpeech('**Merke:** $$\\frac{3}{4}$$')).toBe('Merke: 3/4');
  });
});
