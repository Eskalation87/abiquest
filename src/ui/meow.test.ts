import { describe, expect, it } from 'vitest';
import { CAT_SOUNDS } from './Keet';
import { meowParams } from './meow';

describe('Katzenlaute', () => {
  it('haben für jeden Laut sinnvolle, kurze Klangparameter', () => {
    for (const s of CAT_SOUNDS) {
      const p = meowParams(s);
      expect(p.duration).toBeGreaterThan(0.2);
      expect(p.duration).toBeLessThanOrEqual(0.8);
      expect(p.pitch.every((f) => f > 200 && f < 1200)).toBe(true);
    }
  });
  it('schnurrt bei „Prrrr" und „Mrrp", miaut sonst; Frage steigt an', () => {
    expect(meowParams('Prrrr…').purr).toBe(true);
    expect(meowParams('Mrrp?').purr).toBe(true);
    expect(meowParams('Miau!').purr).toBe(false);
    const q = meowParams('Mau?').pitch;
    expect(q[2]).toBeGreaterThan(q[0]);
  });
});
