import { expect, test } from '@playwright/test';
import { nav, newProfile } from './helpers';

test('Backup: Erinnerung nach einigen Tagen, Sicherung als Datei, danach Ruhe', async ({ page }) => {
  await newProfile(page, 'Ben');
  const close = page.getByLabel('Schließen');
  if (await close.isVisible()) await close.click();
  const reminder = page.getByLabel('Backup-Erinnerung');
  await expect(page.getByText('Level 1')).toBeVisible();
  await expect(reminder).toHaveCount(0); // neues Profil: noch keine Erinnerung

  // 3 Tage später
  await page.clock.install({ time: new Date(Date.now() + 3 * 86400_000) });
  await page.reload();
  await expect(reminder).toBeVisible();
  await expect(reminder).toContainText('noch nie');

  const dl = page.waitForEvent('download');
  await reminder.getByText('Jetzt sichern').click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^abiquest-Ben-.*\.json$/);
  const data = JSON.parse(await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'));
  expect(data.format).toBe('abiquest-backup');
  await expect(reminder).toHaveCount(0);

  await nav(page, 'Einstellungen');
  await page.getByText('💾 Backup').click();
  await expect(page.getByText(/Letzte Sicherung: /)).toBeVisible();
  await expect(page.getByText(/Dauerhafter Speicher/)).toBeVisible();

  await nav(page, 'Start');
  await expect(reminder).toHaveCount(0);
});
