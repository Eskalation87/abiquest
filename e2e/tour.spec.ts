import { expect, test } from '@playwright/test';
import { nav, newProfile } from './helpers';

test('Tutorial erscheint nach dem Anlegen und ist in den Einstellungen wiederholbar', async ({ page }) => {
  await newProfile(page, 'Tina', true, true);
  const tour = page.getByRole('dialog', { name: 'Tutorial' });
  await expect(tour).toBeVisible();
  await expect(tour.getByText('Willkommen bei ABIQUEST!')).toBeVisible();

  await tour.getByRole('button', { name: 'Weiter' }).click();
  await tour.getByText('Hochladen ausprobieren').click();
  await expect(tour.getByText('Fach erkannt:')).toBeVisible();

  await tour.getByRole('button', { name: 'Weiter' }).click();
  await tour.getByText(/Antwort von Prof\. Dr\. Keet zeigen/).click();
  await expect(tour.locator('.katex-display')).toHaveCount(1);

  await tour.getByRole('button', { name: 'Weiter' }).click();
  await tour.getByText('Was ist Osmose?').click();
  await tour.getByText('Gut', { exact: true }).click();
  await expect(tour.getByText('in 4 Tagen')).toBeVisible();

  await tour.getByRole('button', { name: 'Weiter' }).click();
  await tour.getByText('Chloroplast', { exact: true }).click();
  await expect(tour.getByText(/Richtig!/)).toBeVisible();

  await tour.getByRole('button', { name: 'Weiter' }).click();
  await tour.getByRole('button', { name: 'Weiter' }).click();
  await tour.getByText('KI einrichten', { exact: true }).last().click();
  await expect(tour).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Modus', exact: true })).toBeVisible(); // KI-Tab geöffnet

  // Kein zweites automatisches Tutorial nach Neuladen
  await page.reload();
  await expect(page.locator('nav.grid')).toBeVisible();
  await expect(tour).toBeHidden();

  // Wiederholen über Einstellungen
  const close = page.getByLabel('Schließen');
  if (await close.isVisible()) await close.click();
  await nav(page, 'Einstellungen');
  await page.getByText('🎓 Tutorial').click();
  await expect(tour.getByText('Willkommen bei ABIQUEST!')).toBeVisible();
  await tour.getByLabel('Tutorial schließen').click();
  await expect(tour).toBeHidden();
});
