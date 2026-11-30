/**
 * Text aus Word- (.docx) und PowerPoint-Dateien (.pptx) lesen – im Browser, ohne Upload.
 * Beide Formate sind ZIP-Archive mit XML; gelesen werden Absätze bzw. Folientexte und Notizen.
 */
import { unzipSync, strFromU8 } from 'fflate';

export const isDocx = (mime: string, name: string) => /wordprocessingml/.test(mime) || /\.docx$/i.test(name);
export const isPptx = (mime: string, name: string) => /presentationml/.test(mime) || /\.pptx$/i.test(name);

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&amp;/g, '&');

/** Absätze (<w:p> bzw. <a:p>) mit ihren Textläufen (<w:t> bzw. <a:t>) zu Zeilen. */
function paragraphs(xml: string, ns: 'w' | 'a') {
  const out: string[] = [];
  const pRe = new RegExp(`<${ns}:p[ >][\\s\\S]*?</${ns}:p>`, 'g');
  for (const p of xml.match(pRe) ?? []) {
    const text = p
      .replace(new RegExp(`<${ns}:tab/>`, 'g'), '\t')
      .replace(new RegExp(`<${ns}:br[^>]*/>`, 'g'), '\n')
      .match(new RegExp(`<${ns}:t(?:\\s[^>]*)?>[^<]*</${ns}:t>|\\t|\\n`, 'g'))
      ?.map((t) => (t === '\t' || t === '\n' ? t : decode(t.replace(/<[^>]+>/g, ''))))
      .join('') ?? '';
    // Aufzählungen erkennen (Word: numPr, PowerPoint: Einrückungsebene)
    const bullet = ns === 'w' ? /<w:numPr>|<w:pStyle w:val="[^"]*(List|Aufz)/i.test(p) : /<a:pPr[^>]*lvl="[1-9]"/.test(p) || /<a:buChar/.test(p);
    if (text.trim()) out.push((bullet ? '• ' : '') + text.trim());
  }
  return out;
}

export function docxText(data: Uint8Array): string {
  const files = unzipSync(data, { filter: (f) => /^word\/(document|footnotes|endnotes)\.xml$/.test(f.name) });
  const main = files['word/document.xml'];
  if (!main) throw new Error('Keine gültige Word-Datei (document.xml fehlt).');
  // Tabellen zeilenweise als „Zelle | Zelle" lesen, damit Begriff und Erklärung zusammenbleiben
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = strFromU8(main).replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (tbl) =>
    (tbl.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? []).map((tr) => {
      const cells = (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map((tc) => paragraphs(tc, 'w').join(' '));
      return `<w:p><w:r><w:t>${esc(cells.join(' | '))}</w:t></w:r></w:p>`;
    }).join(''));
  const parts = [paragraphs(body, 'w').join('\n\n')];
  for (const extra of ['word/footnotes.xml', 'word/endnotes.xml']) {
    if (files[extra]) { const t = paragraphs(strFromU8(files[extra]), 'w').join('\n'); if (t.trim()) parts.push(`Fußnoten:\n${t}`); }
  }
  return parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function pptxText(data: Uint8Array): { text: string; slides: number } {
  const files = unzipSync(data, { filter: (f) => /^ppt\/(slides|notesSlides)\/[a-zA-Z]+\d+\.xml$/.test(f.name) });
  const num = (n: string) => +(n.match(/(\d+)\.xml$/)?.[1] ?? 0);
  const slides = Object.keys(files).filter((n) => n.startsWith('ppt/slides/')).sort((a, b) => num(a) - num(b));
  if (!slides.length) throw new Error('Keine Folien gefunden.');
  const text = slides.map((s) => {
    const n = num(s);
    const body = paragraphs(strFromU8(files[s]), 'a').join('\n');
    const notesFile = files[`ppt/notesSlides/notesSlide${n}.xml`];
    // Notizen ohne die automatische Foliennummer
    const notes = notesFile ? paragraphs(strFromU8(notesFile), 'a').filter((l) => !/^\d+$/.test(l)).join('\n') : '';
    return `--- Seite ${n} ---\n${body}${notes ? `\n\nNotizen: ${notes}` : ''}`;
  }).join('\n\n');
  return { text, slides: slides.length };
}

/** Liest Word/PowerPoint aus einem Blob. */
export async function extractOffice(blob: Blob, mime: string, name: string): Promise<{ text: string; info: string } | null> {
  const data = new Uint8Array(await blob.arrayBuffer());
  if (isDocx(mime, name)) { const text = docxText(data); return { text, info: `${text.length.toLocaleString('de-DE')} Zeichen aus Word gelesen` }; }
  if (isPptx(mime, name)) { const r = pptxText(data); return { text: r.text, info: `${r.slides} Folien gelesen` }; }
  return null;
}
