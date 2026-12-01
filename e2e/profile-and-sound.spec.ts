import { expect, test } from '@playwright/test';
import { mockGemini, nav, newProfile, setGeminiKey } from './helpers';

test('Profil per langem Drücken löschen ', async ({ page }) => {
  await newProfile(page, 'Versehen');
  await page.locator('button[title="Profil wechseln"]:visible').first().click();
  const card = page.locator('button', { hasText: 'Versehen' });
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up();
  await expect(page.getByText('Profil „Versehen" löschen?')).toBeVisible();
  await page.getByText('Abbrechen').click();
  await expect(card).toBeVisible();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(900); await page.mouse.up();
  await page.getByText('Endgültig löschen').click();
  await expect(card).toHaveCount(0);
});

test('Katzenlaut bei Antwort, in den Einstellungen abschaltbar', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { meows: number }).meows = 0;
    window.addEventListener('aq-meow', () => { (window as unknown as { meows: number }).meows++; });
  });
  await mockGemini(page, (p) => `Antwort auf ${p.trim()}`);
  await newProfile(page, 'Mia', true);
  await setGeminiKey(page);
  const meows = () => page.evaluate(() => (window as unknown as { meows: number }).meows);

  await nav(page, 'Tutor');
  await page.getByPlaceholder('Deine Frage …').fill('Was ist eine Zelle?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Antwort auf Was ist eine Zelle?')).toBeVisible();
  await expect.poll(meows).toBeGreaterThan(0);
  // Die Aufnahme ist ausgeliefert
  const dur = await page.evaluate(async () => {
    const data = await (await fetch('./keet-miau.mp3')).arrayBuffer();
    return (await new OfflineAudioContext(1, 44100, 44100).decodeAudioData(data)).duration;
  });
  expect(dur).toBeGreaterThan(0.5);
  expect(dur).toBeLessThan(1.2);

  await nav(page, 'Einstellungen');
  await page.getByText('👤 Profil').click();
  const sw = page.getByRole('switch', { name: 'Katzenlaute' });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');

  const before = await meows();
  await nav(page, 'Tutor');
  await page.getByPlaceholder('Deine Frage …').fill('Und ein Zellkern?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Antwort auf Und ein Zellkern?')).toBeVisible();
  expect(await meows()).toBe(before);
});

test('Tutor: Antwort per Streaming, Nachfrage-Knöpfe unter der letzten Antwort', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => { if (r.url().includes('generativelanguage')) urls.push(r.url()); });
  await mockGemini(page, (p) => `**Kurz & einfach:** Antwort auf ${p.trim()}`);
  await newProfile(page, 'Sven');
  await setGeminiKey(page);
  await nav(page, 'Tutor');
  await page.getByPlaceholder('Deine Frage …').fill('Was ist ein Deckungsbeitrag?');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Antwort auf Was ist ein Deckungsbeitrag?')).toBeVisible();
  const chips = page.getByLabel('Nachfragen');
  await expect(chips).toHaveCount(1);
  await chips.getByText('💡 Beispiel').click();
  await expect(page.getByText(/Antwort auf Mach ein konkretes Beispiel dazu, gern aus Spedition/)).toBeVisible();
  await expect(chips).toHaveCount(1); // nur unter der neuesten Antwort
  // Ab der zweiten Frage ist das Modell bekannt → Streaming
  expect(urls.some((u) => u.includes(':streamGenerateContent'))).toBe(true);
});
