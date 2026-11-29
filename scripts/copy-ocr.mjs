// Kopiert die OCR-Dateien (Tesseract, deutsche Sprachdaten) nach public/ocr,
// damit die Texterkennung ohne fremde Server und offline funktioniert.
import fs from 'node:fs';
import path from 'node:path';

const out = path.resolve('public/ocr');
fs.mkdirSync(out, { recursive: true });
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz', 'deu.traineddata.gz'],
];
for (const [from, to] of files) {
  const dst = path.join(out, to);
  if (!fs.existsSync(dst) || fs.statSync(dst).size !== fs.statSync(from).size) fs.copyFileSync(from, dst);
}
console.log('OCR-Dateien bereit in public/ocr');
