import { describe, it, expect } from 'vitest';
import { langFor, plainForSpeech } from './speech';

describe('Sprachfunktionen', () => {
  it('wählt die Sprache nach Fach', () => {
    expect(langFor('Englisch')).toBe('en-GB');
    expect(langFor('Spanisch')).toBe('es-ES');
    expect(langFor('Biologie')).toBe('de-DE');
    expect(langFor()).toBe('de-DE');
  });
  it('entfernt Markdown und Quellenangaben beim Vorlesen', () => {
    expect(plainForSpeech('## Frage\n**Was** ist ein *Biotop*? (BIOQ01.pdf, S. 9)')).toBe('Frage Was ist ein Biotop?');
  });
});
