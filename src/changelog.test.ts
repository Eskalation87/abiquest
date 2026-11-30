import { describe, it, expect, beforeEach } from 'vitest';
import { RELEASES, LATEST, pendingRelease, markSeen } from './changelog';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as unknown as { localStorage: Storage }).localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) } as Storage;
});

describe('Update-Hinweise', () => {
  it('bleiben kurz und eindeutig', () => {
    for (const r of RELEASES) {
      expect(r.highlights.length).toBeLessThanOrEqual(4);
      expect(r.highlights.length > 0 || r.minor).toBeTruthy();
      for (const h of r.highlights) expect(h.length).toBeLessThanOrEqual(90);
    }
    expect(new Set(RELEASES.map((r) => r.id)).size).toBe(RELEASES.length);
  });
  it('erscheint einmal nach einem Update, nicht bei Neuinstallation', () => {
    expect(pendingRelease(false)).toBeNull(); // neu eingerichtet → nur merken
    expect(pendingRelease(true)).toBeNull();
    store.set('aq-seen-release', 'alt');
    expect(pendingRelease(true)?.highlights[0]).toBe(LATEST.highlights[0]);
    markSeen();
    expect(pendingRelease(true)).toBeNull();
  });
});

describe('Verpasste Updates', () => {
  it('fasst mehrere verpasste Updates zusammen, höchstens 4 Zeilen', () => {
    if (RELEASES.length < 2) return;
    store.set('aq-seen-release', RELEASES[RELEASES.length - 1].id);
    const r = pendingRelease(true)!;
    const expected = RELEASES.slice(0, -1).flatMap((x) => x.highlights);
    expect(r.highlights).toEqual(expected.slice(0, 4));
    expect(r.highlights.length).toBeLessThanOrEqual(4);
  });
});
