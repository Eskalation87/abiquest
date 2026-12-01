import { expect, test, type Page } from '@playwright/test';
import { nav, newProfile } from './helpers';

// iPhone 13 Pro / 15 Pro: 390 bzw. 393 CSS-Pixel breit
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

const PAGES = ['Start', 'Lernen', 'Karten', 'Tutor', 'Prüfung', 'Lernplan', 'Materialien', 'Erfolge', 'Einstellungen'];

async function overflow(page: Page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => { const r = el.getBoundingClientRect(); if (!(r.width > 0 && r.right > w + 1) || el.closest('.katex-display, .overflow-x-auto, [data-scroll-x]')) return false;
        // von einem Elternteil abgeschnitten (overflow hidden/clip) und dort nicht zu breit → unsichtbar, ok
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === 'hidden' || o === 'clip') return p.getBoundingClientRect().right > w + 1;
        }
        return true; })
      .slice(0, 5).map((el) => `${el.tagName}.${String(el.className).slice(0, 60)} → ${Math.round(el.getBoundingClientRect().right)}px`);
    return { scroll: document.documentElement.scrollWidth, w, wide };
  });
}

for (const type of ['wfw', 'abitur'] as const) {
  test(`iPhone-Breite: keine Seite ist breiter als der Bildschirm (${type})`, async ({ page }) => {
    await newProfile(page, 'Iris', type === 'abitur');
    const close = page.getByLabel('Schließen');
    if (await close.isVisible()) await close.click();
    const problems: string[] = [];
    for (const p of PAGES) {
      await nav(page, p);
      await page.waitForTimeout(300);
      const o = await overflow(page);
      if (o.scroll > o.w || o.wide.length) problems.push(`${p}: scrollWidth ${o.scroll}/${o.w} ${o.wide.join(' | ')}`);
    }
    expect(problems).toEqual([]);
  });
}

test('Eingabefelder lösen auf dem iPhone keinen Auto-Zoom aus (Schrift ≥ 16 px)', async ({ page }) => {
  await newProfile(page, 'Iris');
  const close = page.getByLabel('Schließen');
  if (await close.isVisible()) await close.click();
  const small: string[] = [];
  for (const p of ['Tutor', 'Karten', 'Einstellungen', 'Materialien']) {
    await nav(page, p);
    small.push(...await page.evaluate((p) => [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, select')]
      .filter((el) => (el as HTMLElement).offsetParent && parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${p}: ${el.tagName} ${(el as HTMLInputElement).placeholder ?? ''} ${getComputedStyle(el).fontSize}`), p));
  }
  expect(small).toEqual([]);
  const vp = await page.locator('meta[name=viewport]').getAttribute('content');
  expect(vp).toContain('viewport-fit=cover');
});
