import { describe, it, expect } from 'vitest';
import { parseCardLines } from './srs';

describe('Karten aus KI-Antworten lesen', () => {
  it('liest JSON in Codeblock mit Begleittext', () => {
    const t = 'Hier sind deine Karten:\n```json\n[{"front":"A?","back":"B","seite":7}]\n```\nViel Erfolg!';
    expect(parseCardLines(t)).toEqual([{ front: 'A?', back: 'B', page: '7' }]);
  });
  it('rettet die vollständigen Karten aus einer abgeschnittenen Antwort', () => {
    const t = '[{"front":"Was ist DB?","back":"Erlöse minus variable Kosten"},{"front":"Break-even?","back":"Fixkosten / db"},{"front":"Kaputt","ba';
    expect(parseCardLines(t)).toHaveLength(2);
  });
  it('liest deutsche Feldnamen', () => {
    expect(parseCardLines('[{"frage":"F","antwort":"A"}]')).toEqual([{ front: 'F', back: 'A', page: undefined }]);
  });
  it('liest Zeilenformat', () => {
    expect(parseCardLines('Begriff | Erklärung')).toEqual([{ front: 'Begriff', back: 'Erklärung' }]);
  });
});
