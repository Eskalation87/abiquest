/**
 * Mathe-Formeln in KI-Antworten darstellen (KaTeX, MIT-Lizenz).
 * Erkennt $$…$$ und \[…\] (abgesetzt) sowie $…$ und \(…\) (im Text).
 * KaTeX wird erst geladen, wenn wirklich eine Formel vorkommt – der App-Start bleibt schnell.
 */
type Katex = { renderToString: (tex: string, opts: Record<string, unknown>) => string };
let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;

export const hasMath = (s: string) => /\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^\s$][^$\n]*?\$/.test(s);

export function loadKatex(): Promise<Katex> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([m]) => (katex = (m.default ?? m) as Katex));
  return loading;
}
export const katexReady = () => !!katex;

export interface MathPart { tex: string; display: boolean }

/**
 * Ersetzt Formeln durch Platzhalter (\u0000n\u0000), damit die Markdown-Umwandlung sie nicht verändert.
 */
export function extractMath(text: string): { text: string; parts: MathPart[] } {
  const parts: MathPart[] = [];
  const put = (tex: string, display: boolean) => { parts.push({ tex: tex.trim(), display }); return `\u0000${parts.length - 1}\u0000`; };
  const out = text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => put(t, true))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => put(t, true))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => put(t, false))
    // $…$ im Text: nicht bei Beträgen wie „5 $ und 10 $“ (direkt nach $ kein Leerzeichen, vor dem schließenden $ auch nicht)
    .replace(/\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (_, t) => put(t, false));
  return { text: out, parts };
}

/** Formel als HTML (KaTeX) oder – solange KaTeX lädt – lesbarer Ersatztext. */
export function renderMath(p: MathPart): string {
  if (katex) {
    try { return katex.renderToString(p.tex, { displayMode: p.display, throwOnError: false, strict: 'ignore', output: 'html' }); }
    catch { /* Ersatztext */ }
  }
  const plain = texToPlain(p.tex).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return p.display ? `<div class="my-2 text-center">${plain}</div>` : plain;
}

/** Einfache Umwandlung für Vorlesen und Ersatzanzeige: \frac{1}{4} → 1/4, \cdot → ·, x^{2} → x² … */
export function texToPlain(tex: string): string {
  const sup: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', n: 'ⁿ', '-': '⁻' };
  let s = tex;
  for (let i = 0; i < 5; i++) s = s.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)');
  return s
    .replace(/\(([^()\s+\-]*)\)\/\(([^()\s+\-]*)\)/g, '$1/$2')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\^\{?([0-9n-]+)\}?/g, (_, e: string) => [...e].map((c) => sup[c] ?? c).join(''))
    .replace(/_\{([^{}]*)\}/g, '_$1')
    .replace(/\\cdot|\\times/g, '·').replace(/\\div/g, ':').replace(/\\pm/g, '±').replace(/\\approx/g, '≈')
    .replace(/\\leq?/g, '≤').replace(/\\geq?/g, '≥').replace(/\\neq/g, '≠').replace(/\\infty/g, '∞')
    .replace(/\\pi/g, 'π').replace(/\\Delta/g, 'Δ').replace(/\\alpha/g, 'α').replace(/\\beta/g, 'β').replace(/\\sum/g, 'Σ')
    .replace(/\\rightarrow|\\to/g, '→').replace(/\\Rightarrow/g, '⇒').replace(/\\%/g, '%').replace(/\\text\{([^{}]*)\}/g, '$1')
    .replace(/\\left|\\right/g, '').replace(/\\[,;!: ]/g, ' ').replace(/[{}]/g, '').replace(/\\([a-zA-Z]+)/g, '$1')
    .replace(/\s+/g, ' ').trim();
}
