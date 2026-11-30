import { describe, expect, it } from 'vitest';
import { CAT_SOUNDS } from './Keet';
import { meowRate } from './meow';

describe('Katzenlaute', () => {
  it('variieren die Tonhöhe nur leicht', () => {
    for (const s of CAT_SOUNDS) { const r = meowRate(s); expect(r).toBeGreaterThanOrEqual(0.85); expect(r).toBeLessThanOrEqual(1.15); }
  });
  it('Frage klingt höher, Schnurren tiefer', () => {
    expect(meowRate('Mau?')).toBeGreaterThan(1);
    expect(meowRate('Prrrr…')).toBeLessThan(1);
  });
});
