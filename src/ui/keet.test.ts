import { describe, it, expect } from 'vitest';
import { CAT_SOUNDS, catSound } from './Keet';

describe('Katzenlaute', () => {
  it('liefert je Nachricht einen festen, kurzen Laut', () => {
    expect(catSound(1764500000123)).toBe(catSound(1764500000123));
    expect(CAT_SOUNDS).toContain(catSound(42));
    expect(new Set([0, 1, 2, 3, 4, 5].map(catSound)).size).toBeGreaterThan(3);
    for (const s of CAT_SOUNDS) expect(s.length).toBeLessThanOrEqual(10);
  });
});
