/**
 * Sprachfunktionen im Browser (kostenlos, ohne Server):
 * - Spracheingabe über die Web-Speech-API (Safari/Chrome), Fallback: Diktierfunktion der Tastatur.
 * - Vorlesen über speechSynthesis.
 */
import { useEffect, useRef, useState } from 'react';
import { extractMath, texToPlain } from './math';

/** Sprache für Spracheingabe/-ausgabe anhand des Fachs. */
export function langFor(subjectName?: string) {
  if (/englisch|english/i.test(subjectName ?? '')) return 'en-GB';
  if (/spanisch|español/i.test(subjectName ?? '')) return 'es-ES';
  if (/französisch/i.test(subjectName ?? '')) return 'fr-FR';
  return 'de-DE';
}

/** Markdown für das Vorlesen entfernen. */
export function plainForSpeech(md: string) {
  // Formeln lesbar machen, bevor Markdown-Zeichen entfernt werden
  const { text, parts } = extractMath(md);
  return text.replace(/\u0000(\d+)\u0000/g, (_, i) => ` ${texToPlain(parts[+i].tex)} `)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>|]/g, ' ')
    .replace(/\(([^)]*\.pdf[^)]*)\)/gi, ' ') // Quellenangaben nicht vorlesen
    .replace(/\s+/g, ' ')
    .replace(/\s+([?.!,;:])/g, '$1')
    .trim();
}

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export function speak(text: string, lang = 'de-DE') {
  if (!canSpeak()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(plainForSpeech(text));
  u.lang = lang;
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang.slice(0, 2)) && /premium|enhanced|anna|helena|daniel|monica/i.test(v.name))
    ?? window.speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang.slice(0, 2)));
  if (voice) u.voice = voice;
  u.rate = 1;
  window.speechSynthesis.speak(u);
}
export const stopSpeaking = () => { if (canSpeak()) window.speechSynthesis.cancel(); };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Recognition: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;

/**
 * Spracheingabe: hängt Erkanntes an den Text an (onText erhält den kompletten neuen Text).
 */
export function useDictation(lang: string, value: string, onText: (t: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rec = useRef<any>(null);
  const base = useRef(value);
  const latest = useRef(onText);
  latest.current = onText;

  useEffect(() => () => rec.current?.stop(), []);

  const start = () => {
    if (!Recognition) return;
    setError('');
    const r = new Recognition();
    r.lang = lang; r.continuous = true; r.interimResults = true;
    base.current = value;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onresult = (e: any) => {
      let fin = '', tmp = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) fin += t; else tmp += t;
      }
      if (fin) { base.current = (base.current ? base.current.trimEnd() + ' ' : '') + fin.trim(); latest.current(base.current); }
      setInterim(tmp);
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    r.onerror = (e: any) => {
      setError(e.error === 'not-allowed' || e.error === 'service-not-allowed'
        ? 'Mikrofon nicht erlaubt. Erlaube es in den iPhone-Einstellungen oder nutze das 🎤 der Tastatur.'
        : e.error === 'no-speech' ? '' : `Spracheingabe: ${e.error}`);
    };
    r.onend = () => { setListening(false); setInterim(''); };
    rec.current = r;
    try { r.start(); setListening(true); } catch (e) { setError((e as Error).message); }
  };
  const stop = () => { rec.current?.stop(); setListening(false); };
  return { supported: !!Recognition, listening, interim, error, start, stop };
}

/** Mikrofon-Knopf für Textfelder. */
export function MicButton({ lang, value, onText, className = '' }: { lang: string; value: string; onText: (t: string) => void; className?: string }) {
  const d = useDictation(lang, value, onText);
  if (!d.supported) return null;
  return (
    <div className={`flex flex-col items-center ${className}`}>
      <button type="button" aria-label={d.listening ? 'Aufnahme stoppen' : 'Spracheingabe starten'}
        className={`btn ${d.listening ? 'animate-pulse bg-red-500 text-white' : 'btn-ghost'} !px-3`}
        onClick={() => (d.listening ? d.stop() : d.start())}>{d.listening ? '⏹' : '🎤'}</button>
      {d.listening && d.interim && <span className="muted mt-1 max-w-[8rem] truncate text-[10px]">{d.interim}</span>}
      {d.error && <span className="mt-1 max-w-[10rem] text-[10px] text-red-500">{d.error}</span>}
    </div>
  );
}

/** Vorlese-Knopf für eine Nachricht. */
export function SpeakButton({ text, lang }: { text: string; lang: string }) {
  if (!canSpeak()) return null;
  return <button type="button" className="text-xs opacity-60 hover:opacity-100" aria-label="Vorlesen" onClick={() => speak(text, lang)}>🔊</button>;
}
