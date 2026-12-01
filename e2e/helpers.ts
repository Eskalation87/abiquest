import { expect, type Page } from '@playwright/test';

export const FIX = (name: string) => new URL(`./fixtures/${name}`, import.meta.url).pathname;

/** Nachgebildete Gemini-Schnittstelle; `reply` liefert die Antwort zum Prompt. */
export async function mockGemini(page: Page, reply: (prompt: string) => string | object, prompts: string[] = []) {
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    if (route.request().url().includes('/models?')) {
      return route.fulfill({ json: { models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] }] } });
    }
    const body = JSON.parse(route.request().postData() ?? '{}');
    const prompt: string = body.contents?.at(-1)?.parts?.[0]?.text ?? '';
    prompts.push(prompt);
    const r = reply(prompt);
    const text = typeof r === 'string' ? r : JSON.stringify(r);
    if (route.request().url().includes(':streamGenerateContent')) {
      // Antwort in drei Teilen als Server-Sent Events
      const cut = [0, Math.floor(text.length / 3), Math.floor((2 * text.length) / 3), text.length];
      const body = [0, 1, 2].map((k) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: text.slice(cut[k], cut[k + 1]) }] } }] })}\r\n\r\n`).join('');
      return route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body });
    }
    return route.fulfill({ json: { candidates: [{ content: { parts: [{ text }] } }], usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 } } });
  });
  return prompts;
}

/** Navigation über die untere Leiste (oder „Mehr"). */
export async function nav(page: Page, label: string) {
  const b = page.locator('nav.grid button', { hasText: label });
  if (await b.count()) return b.first().click();
  await page.locator('nav.grid button', { hasText: 'Mehr' }).click();
  await page.locator('[role=dialog] button, .fixed button').filter({ hasText: label }).last().click();
}

export async function newProfile(page: Page, name: string, abitur = false, keepTour = false) {
  await page.goto('/');
  await page.getByText('Neues Profil').click();
  await page.locator('input').first().fill(name);
  if (abitur) await page.getByText('📚 Abitur').click();
  await page.getByText('Profil anlegen').click();
  await expect(page.locator('nav.grid')).toBeVisible();
  if (!keepTour) await page.getByLabel('Tutorial schließen').click();
}

export async function setGeminiKey(page: Page) {
  await nav(page, 'Einstellungen');
  await page.getByText('KI-Anbieter').click();
  await page.locator('button', { hasText: 'Google Gemini' }).filter({ hasText: 'einrichten' }).click();
  await page.fill('input[placeholder="AIza…"]', 'AIzaTEST');
  await page.getByText('Speichern & testen').click();
  await expect(page.getByText(/Verbunden ✓/)).toBeVisible();
}
