import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { docxText, pptxText } from './office';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

describe('Word und PowerPoint', () => {
  it('liest Absätze, Aufzählungen und Sonderzeichen aus .docx', () => {
    const xml = `<w:document ${W}><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Kosten &amp; Leistungen</w:t></w:r></w:p>
      <w:p><w:r><w:t xml:space="preserve">Der Deckungsbeitrag </w:t></w:r><w:r><w:t>ist Erlös − variable Kosten.</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Fixkosten</w:t></w:r></w:p>
      <w:p></w:p></w:body></w:document>`;
    const t = docxText(zipSync({ 'word/document.xml': strToU8(xml) }));
    expect(t).toBe('Kosten & Leistungen\n\nDer Deckungsbeitrag ist Erlös − variable Kosten.\n\n• Fixkosten');
  });
  it('liest Folien in richtiger Reihenfolge samt Notizen aus .pptx', () => {
    const slide = (t: string) => strToU8(`<p:sld ${A}><a:p><a:r><a:t>${t}</a:t></a:r></a:p><a:p><a:pPr lvl="1"/><a:r><a:t>Unterpunkt</a:t></a:r></a:p></p:sld>`);
    const zip = zipSync({
      'ppt/slides/slide10.xml': slide('Zehn'), 'ppt/slides/slide2.xml': slide('Zwei'), 'ppt/slides/slide1.xml': slide('Eins'),
      'ppt/notesSlides/notesSlide2.xml': strToU8(`<p:notes ${A}><a:p><a:r><a:t>Sprechernotiz</a:t></a:r></a:p><a:p><a:r><a:t>2</a:t></a:r></a:p></p:notes>`),
    });
    const r = pptxText(zip);
    expect(r.slides).toBe(3);
    expect(r.text.indexOf('Eins')).toBeLessThan(r.text.indexOf('Zwei'));
    expect(r.text.indexOf('Zwei')).toBeLessThan(r.text.indexOf('Zehn'));
    expect(r.text).toContain('--- Seite 2 ---\nZwei\n• Unterpunkt\n\nNotizen: Sprechernotiz');
  });
  it('meldet ungültige Dateien verständlich', () => {
    expect(() => docxText(zipSync({ 'x.txt': strToU8('a') }))).toThrow(/Word-Datei/);
  });
});
