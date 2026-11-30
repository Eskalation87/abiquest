import { test, expect } from '@playwright/test';
import { FIX, mockGemini, nav, newProfile, setGeminiKey } from './helpers';

test('Heft hochladen → Fach und Themen erkannt → Lernzettel, Quiz, Karten', async ({ page }) => {
  const prompts = await mockGemini(page, (p) => {
    if (p.startsWith('Erstelle einen Lernzettel')) return '## Was ist Ökologie?\n**Kernbegriffe**\n- Ökologie – Wechselbeziehungen';
    if (p.includes('Multiple-Choice')) return [
      { frage: 'Woher stammt das Wort Ökologie?', optionen: ['Latein', 'Griechisch', 'Arabisch', 'Englisch'], richtig: 1, erklaerung: 'oikos = Haus' },
      { frage: 'Was untersucht die Ökologie?', optionen: ['Wechselbeziehungen', 'Gesteine', 'Sterne', 'Sprachen'], richtig: 0 },
      { frage: 'oikos bedeutet …', optionen: ['Haus', 'Baum', 'Wasser', 'Licht'], richtig: 0 },
      { frage: 'Ökologie gehört zur …', optionen: ['Biologie', 'Chemie', 'Physik', 'Geschichte'], richtig: 0 }];
    if (p.includes('Karteikarten')) return [{ front: 'Was ist ein Biotop?', back: 'Lebensraum einer Lebensgemeinschaft', seite: '5' }];
    return 'OK';
  });
  await newProfile(page, 'Freundin', true);
  await setGeminiKey(page);

  await nav(page, 'Materialien');
  await page.setInputFiles('input[type=file]', FIX('testheft-bio.pdf'));
  await expect(page.getByText(/Fach automatisch erkannt.*4 Themen aus dem Inhaltsverzeichnis/)).toBeVisible({ timeout: 30_000 });

  await nav(page, 'Lernen');
  await page.locator('main button', { hasText: 'Biologie' }).first().click();
  await expect(page.getByText('testheft-bio · 1.1 Was ist Ökologie?')).toBeVisible();
  await page.locator('button', { hasText: '1.1 Was ist Ökologie?' }).click();
  await expect(page.getByText(/Grundlage: testheft-bio, S\. 4/)).toBeVisible();

  await page.getByText('📄 Lernzettel').click();
  await expect(page.getByText('Kernbegriffe')).toBeVisible();
  const lz = prompts.at(-1)!;
  expect(lz).toContain('Die Ökologie untersucht die Wechselbeziehungen');
  expect(lz).not.toContain('Nahrungsketten'); // nur das Kapitel
  expect(lz).not.toContain('____'); // Antwortlinien bereinigt
  await page.locator('[role=dialog] button, .fixed button').filter({ hasText: '✕' }).last().click();

  await page.getByText('❓ Quiz').click();
  for (const a of ['B) Griechisch', 'A) Wechselbeziehungen', 'A) Haus', 'A) Biologie']) {
    await page.getByText(a).click();
    await page.getByRole('button', { name: /Weiter|Auswerten/ }).click();
  }
  await expect(page.getByText('4 von 4 richtig (100 %)')).toBeVisible();
  await expect(page.getByText(/\+75 XP/)).toBeVisible();
  await page.locator('[role=dialog] button, .fixed button').filter({ hasText: '✕' }).last().click();

  await page.getByText('🃏 Karteikarten zu diesem Thema erstellen').click();
  await expect(page.getByText('Aus deinen Unterlagen')).toBeVisible();
  await page.getByText('✨ Karten aus diesem Abschnitt').click();
  await expect(page.getByText('📎 testheft-bio.pdf, S. 5')).toBeVisible();
  await page.getByRole('button', { name: '1 Karte(n) übernehmen' }).click();
  await expect(page.getByText(/1 Karte\(n\) gespeichert/)).toBeVisible();
});

test('Word- und PowerPoint-Dateien werden ausgelesen', async ({ page }) => {
  await newProfile(page, 'Freundin', true);
  await nav(page, 'Materialien');
  await page.setInputFiles('input[type=file]', [FIX('arbeitsblatt.docx'), FIX('folien.pptx')]);
  await expect(page.getByText(/Zeichen aus Datei/)).toHaveCount(2, { timeout: 15_000 });
  await page.getByText('Text ansehen').first().click();
  await expect(page.locator('textarea').first()).toHaveValue(/Stoffkreislauf|Destruenten \| zersetzen tote Substanz/);
});
