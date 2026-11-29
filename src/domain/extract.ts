/**
 * Texterkennung für Lernmaterialien – läuft komplett im Browser, keine Daten verlassen das Gerät.
 * 1. PDF mit Textebene → pdf.js liest den Text direkt aus (schnell).
 * 2. Gescannte PDFs und Fotos → Tesseract-OCR (deutsch), Dateien liegen selbst gehostet unter ./ocr/.
 */
export type Progress = (info: { label: string; value: number }) => void;

/** Mindestzeichen pro Seite, ab denen ein PDF als „hat Text“ gilt. */
const MIN_CHARS_PER_PAGE = 40;

async function loadPdf(blob: Blob) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
}

export const isPdf = (mime: string, name: string) => mime === 'application/pdf' || /\.pdf$/i.test(name);
export const isImage = (mime: string, name: string) => mime.startsWith('image/') || /\.(png|jpe?g|webp|heic|gif|bmp)$/i.test(name);

/** Liest die Textebene eines PDFs aus. needsOcr = true, wenn das PDF praktisch keinen Text enthält (Scan). */
export async function extractPdfText(blob: Blob, onProgress?: Progress) {
  const doc = await loadPdf(blob);
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress?.({ label: `PDF Seite ${i}/${doc.numPages}`, value: i / doc.numPages });
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    let text = '';
    for (const item of content.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof item.str !== 'string') continue;
      text += item.str + (item.hasEOL ? '\n' : ' ');
    }
    pages.push(cleanup(text));
  }
  const chars = pages.join('').replace(/\s/g, '').length;
  await doc.destroy();
  return { text: joinPages(pages), pages: pages.length, needsOcr: chars < MIN_CHARS_PER_PAGE * Math.max(1, pages.length) * 0.5 };
}

let workerPromise: Promise<import('tesseract.js').Worker> | null = null;
let currentProgress: Progress | undefined;

async function getOcrWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const T = await import('tesseract.js');
      const base = new URL('./ocr/', document.baseURI).href;
      return T.createWorker('deu', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base,
        langPath: base,
        gzip: true,
        workerBlobURL: false,
        logger: (m: { status: string; progress: number }) => {
          const label = m.status === 'recognizing text' ? 'Texterkennung' : 'OCR wird vorbereitet';
          currentProgress?.({ label, value: m.progress ?? 0 });
        },
      });
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

async function ocrSource(src: Blob | HTMLCanvasElement, onProgress?: Progress) {
  currentProgress = onProgress;
  const w = await getOcrWorker();
  const { data } = await w.recognize(src);
  return cleanup(data.text);
}

/** OCR für ein Foto oder Bild. */
export async function ocrImage(blob: Blob, onProgress?: Progress) {
  return ocrSource(blob, onProgress);
}

/** OCR für ein gescanntes PDF: jede Seite wird gerendert und erkannt. */
export async function ocrPdf(blob: Blob, onProgress?: Progress, maxPages = 60) {
  const doc = await loadPdf(blob);
  const n = Math.min(doc.numPages, maxPages);
  const pages: string[] = [];
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width; canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
    pages.push(await ocrSource(canvas, (p) => onProgress?.({ label: `Seite ${i}/${n}: ${p.label}`, value: (i - 1 + p.value) / n })));
    canvas.width = canvas.height = 0;
  }
  await doc.destroy();
  return { text: joinPages(pages), pages: n, truncated: doc.numPages > maxPages };
}

function cleanup(t: string) {
  return t.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}
function joinPages(pages: string[]) {
  return pages.map((p, i) => (pages.length > 1 ? `--- Seite ${i + 1} ---\n${p}` : p)).join('\n\n').trim();
}
