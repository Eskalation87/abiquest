import { useEffect, useState, type ReactNode } from 'react';
import { EXTERNAL_TARGETS } from '../ai/providers';
import type { AIConfig } from '../db/types';
import { extractMath, hasMath, katexReady, loadKatex, renderMath } from './math';

export function Bar({ value, color = 'bg-violet-500', h = 'h-2' }: { value: number; color?: string; h?: string }) {
  const [w, setW] = useState(0);
  useEffect(() => { const t = setTimeout(() => setW(Math.max(0, Math.min(1, value))), 30); return () => clearTimeout(t); }, [value]);
  return (
    <div className={`w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10 ${h}`}>
      <div className={`bar-anim ${h} rounded-full ${color}`} style={{ width: `${w * 100}%` }} />
    </div>
  );
}

export function Stat({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: string; icon?: string }) {
  return (
    <div className="card min-w-0">
      <div className="flex items-center justify-between gap-1"><span className="label !mb-0 truncate">{label}</span><span className="text-lg">{icon}</span></div>
      <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{value}</div>
      {sub && <div className="muted mt-0.5 text-xs">{sub}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 dark:bg-[#121829] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between"><h3 className="h2">{title}</h3><button className="btn-ghost !px-3" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ icon, text, children }: { icon: string; text: string; children?: ReactNode }) {
  return <div className="card flex flex-col items-center gap-3 py-10 text-center"><div className="text-4xl">{icon}</div><p className="muted max-w-sm">{text}</p>{children}</div>;
}

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

/** Übergabe-Workflow an eine Web-KI (ChatGPT Free, Claude, Gemini …). */
export function Handoff({ prompt, cfg, onAnswer, onCancel, note }: { prompt: string; cfg: AIConfig; onAnswer: (t: string) => void; onCancel: () => void; note?: string }) {
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [target, setTarget] = useState(cfg.externalTarget);
  return (
    <div className="space-y-3">
      {note && <p className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{note}</p>}
      <p className="muted">1. Anfrage mit Lernkontext kopieren · 2. KI öffnen und einfügen · 3. Antwort hier einfügen.</p>
      <textarea className="input h-32 font-mono text-xs" readOnly value={prompt} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={async () => setCopied(await copy(prompt))}>{copied ? '✓ Kopiert' : '📋 Anfrage kopieren'}</button>
        <select className="input !w-auto" value={target} onChange={(e) => setTarget(e.target.value as AIConfig['externalTarget'])}>
          {Object.entries(EXTERNAL_TARGETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <a className="btn-ghost" href={EXTERNAL_TARGETS[target].url} target="_blank" rel="noreferrer" onClick={() => copy(prompt).then(setCopied)}>↗ {EXTERNAL_TARGETS[target].label} öffnen</a>
      </div>
      <textarea className="input h-36" placeholder="Antwort der KI hier einfügen …" value={answer} onChange={(e) => setAnswer(e.target.value)} />
      <div className="flex gap-2">
        <button className="btn-primary" disabled={!answer.trim()} onClick={() => onAnswer(answer.trim())}>Antwort übernehmen</button>
        <button className="btn-ghost" onClick={onCancel}>Abbrechen</button>
      </div>
    </div>
  );
}

/** Sehr schlanker Markdown-Renderer (Fett, Überschriften, Listen, Code). */
export function Md({ text }: { text: string }) {
  // Formeln: KaTeX bei Bedarf nachladen und danach neu zeichnen
  const math = hasMath(text);
  const [, setReady] = useState(katexReady());
  useEffect(() => { if (math && !katexReady()) loadKatex().then(() => setReady(true)).catch(() => {}); }, [math]);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const { text: body, parts } = math ? extractMath(text) : { text, parts: [] };
  const html = esc(body)
    .replace(/```([\s\S]*?)```/g, '<pre class="my-2 overflow-x-auto rounded-lg bg-black/30 p-2 text-xs">$1</pre>')
    .replace(/^### (.*)$/gm, '<div class="mt-2 font-semibold">$1</div>')
    .replace(/^## (.*)$/gm, '<div class="mt-3 text-base font-bold">$1</div>')
    .replace(/^# (.*)$/gm, '<div class="mt-3 text-lg font-bold">$1</div>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*\n]*?)\*(?!\*)/g, '$1<i>$2</i>')
    .replace(/`([^`]+)`/g, '<code class="rounded bg-black/20 px-1">$1</code>')
    .replace(/^\s*[-*] (.*)$/gm, '<div class="pl-4 -indent-3">• $1</div>')
    .replace(/\n/g, '<br/>')
    // Formeln zuletzt einsetzen (abgesetzte Formeln ohne zusätzliche Zeilenumbrüche drumherum)
    .replace(/(<br\/>)?\u0000(\d+)\u0000(<br\/>)?/g, (_m, a, i, z) => { const p = parts[+i]; return p.display ? renderMath(p) : `${a ?? ''}${renderMath(p)}${z ?? ''}`; });
  return <div className="md text-sm leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Einzelne Zeile mit möglichen Formeln (z. B. Quiz-Antworten). */
export function MathText({ text }: { text: string }) {
  if (!hasMath(text)) return <>{text}</>;
  return <span className="inline-block align-middle [&>div]:inline"><Md text={text} /></span>;
}

export const fmtDate = (iso?: string) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '–');
export const daysUntil = (iso?: string) => (iso ? Math.ceil((new Date(iso + 'T00:00:00').getTime() - Date.now()) / 86_400_000) : undefined);
