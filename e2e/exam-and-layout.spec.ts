import { test, expect } from '@playwright/test';
import { mockGemini, nav, newProfile, setGeminiKey } from './helpers';
import { LATEST } from '../src/changelog';

test('mündliche Englisch-Prüfung: Zielsprache, Spracheingabe, Vorlesen', async ({ page }) => {
  await page.addInitScript(() => {
    // Mikrofon und Sprachausgabe nachbilden (Testbrowser hat keine)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    w.SpeechRecognition = w.webkitSpeechRecognition = class {
      onresult?: (e: unknown) => void; onend?: () => void;
      start() { setTimeout(() => { this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'A lake is an ecosystem' }], { isFinal: true })] }); this.onend?.(); }, 200); }
      stop() { this.onend?.(); }
    };
    w.__spoken = [];
    window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => { w.__spoken.push(`${u.lang}:${u.text}`); };
  });
  const prompts = await mockGemini(page, (p) => (p.includes('mündliche Abiturprüfung') ? 'Describe a lake ecosystem.' : '**Why** is it an ecosystem?'));
  await newProfile(page, 'Freundin', true);
  await setGeminiKey(page);
  await nav(page, 'Prüfung');
  await page.locator('select').first().selectOption({ label: 'Englisch' });
  await page.locator('select').nth(1).selectOption('mündlich');
  await page.getByText('Simulation starten').click();
  await expect(page.getByText('Describe a lake ecosystem.')).toBeVisible();
  expect(prompts.at(-1)).toContain('läuft auf Englisch');
  await page.getByText('🔊 Vorlesen aus').click();
  await page.getByRole('button', { name: 'Spracheingabe starten' }).click();
  await expect(page.locator('textarea').last()).toHaveValue('A lake is an ecosystem');
  await page.getByRole('button', { name: '➤' }).click();
  await expect(page.getByText('is it an ecosystem?')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken)).toEqual(['en-GB:Why is it an ecosystem?']);
});

test('untere Navigation bleibt beim Scrollen am Bildschirmrand', async ({ page }) => {
  await newProfile(page, 'Freundin', true);
  await nav(page, 'Lernen');
  const nb = page.locator('nav.grid');
  const before = await nb.boundingBox();
  await page.mouse.move(200, 400);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 500);
  await expect.poll(() => page.evaluate(() => document.querySelector('main')!.scrollTop)).toBeGreaterThan(300);
  expect(await nb.boundingBox()).toEqual(before);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('Claude-Schlüssel wird verschlüsselt gespeichert und getestet', async ({ page }) => {
  await page.route('https://api.anthropic.com/**', (route) => route.fulfill(route.request().url().includes('/models')
    ? { json: { data: [{ id: 'claude-sonnet-5-5' }] } }
    : { json: { content: [{ type: 'text', text: 'OK' }], usage: { input_tokens: 5, output_tokens: 1 } } }));
  await newProfile(page, 'Martin');
  await nav(page, 'Einstellungen');
  await page.getByText('KI-Anbieter').click();
  await page.locator('button', { hasText: '➕ Anthropic Claude' }).click();
  await page.fill('input[placeholder="sk-ant-…"]', 'sk-ant-test-123');
  await page.getByText('Speichern & testen').click();
  await expect(page.getByText(/Verbunden ✓ Modell claude-sonnet-5-5/)).toBeVisible();
  const stored = await page.evaluate(() => new Promise<string>((res) => {
    const r = indexedDB.open('abiquest');
    r.onsuccess = () => { const g = r.result.transaction('aiConfig').objectStore('aiConfig').get('main'); g.onsuccess = () => res(g.result.anthropicKey); };
  }));
  expect(stored.startsWith('enc:')).toBe(true);
  expect(stored).not.toContain('sk-ant');
});

test('Update-Fenster erscheint einmal nach einem Update und lässt sich mit ✕ schließen', async ({ page }) => {
  await newProfile(page, 'Martin');
  await expect(page.getByRole('dialog', { name: 'Neu in ABIQUEST' })).toHaveCount(0); // neue Einrichtung: kein Fenster
  await page.evaluate(() => localStorage.setItem('aq-seen-release', 'alte-version'));
  await page.reload();
  const pick0 = page.getByRole('button', { name: /Martin/ }).first();
  if (await pick0.isVisible()) await pick0.click();
  const dlg = page.getByRole('dialog', { name: 'Neu in ABIQUEST' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText(LATEST.highlights[0])).toBeVisible();
  const box = await dlg.locator('div').first().boundingBox();
  expect(box!.height).toBeLessThan(600); // kurz, ohne Scrollen
  await dlg.getByRole('button', { name: 'Schließen' }).click();
  await expect(dlg).toHaveCount(0);
  await page.reload();
  // Nach dem Neuladen ist das Profil evtl. noch angemeldet – sonst auswählen
  const pick = page.getByRole('button', { name: /Martin/ }).first();
  if (!(await page.locator('nav.grid').isVisible()) && (await pick.isVisible())) await pick.click();
  await expect(page.locator('nav.grid')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Neu in ABIQUEST' })).toHaveCount(0);
});

test('Tutor stellt Formeln dar und erklärt Grundwissen auch ohne Unterlagen', async ({ page }) => {
  const prompts: string[] = [];
  let system = '';
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().url().includes('/models?')) return route.fulfill({ json: { models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] } });
    const b = JSON.parse(route.request().postData() ?? '{}');
    system = b.systemInstruction?.parts?.[0]?.text ?? system;
    prompts.push(b.contents.at(-1).parts[0].text);
    return route.fulfill({ json: { candidates: [{ content: { parts: [{ text: 'Du rechnest nur die Zähler zusammen:\n\n$$\\frac{1}{4} + \\frac{2}{4} = \\frac{3}{4}$$\n\n2. **Malnehmen:** Zähler $\\cdot$ Zähler und Nenner $\\cdot$ Nenner.' }] } }] } });
  });
  await newProfile(page, 'Freundin', true);
  await setGeminiKey(page);
  await nav(page, 'Tutor');
  await page.fill('textarea[placeholder="Deine Frage …"]', 'Wie rechne ich mit Brüchen?');
  await page.keyboard.press('Enter');
  await expect(page.locator('.katex-display')).toHaveCount(1);
  await expect(page.locator('.katex')).toHaveCount(3);
  await expect(page.getByText('$$')).toHaveCount(0);
  expect(system).toContain('Grundwissen');
  expect(system).toContain('Kurz & einfach');
  expect(system).toContain('Genauer');
  expect(system).toContain('LaTeX');
});
