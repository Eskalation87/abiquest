import { useEffect, useState, type ReactNode } from 'react';
import type { Profile } from '../db/types';
import { KeetAvatar, TUTOR_NAME } from './Keet';
import { MathText, Md } from './kit';

/**
 * Kurze Vorführung nach dem Anlegen eines Profils (und jederzeit unter Einstellungen → Tutorial).
 * Alle Beispiele sind fest eingebaut – es wird nichts gespeichert und keine KI aufgerufen.
 */

const NEW_KEY = 'aq-tour-new';
/** Merkt sich, dass das gerade angelegte Profil die Vorführung sehen soll. */
export const markTourForNewProfile = (id: string) => { try { localStorage.setItem(NEW_KEY, id); } catch { /* ignorieren */ } };
/** true, wenn für dieses Profil die Vorführung ansteht (einmalig). */
export function takeTourFlag(id: string) {
  try { if (localStorage.getItem(NEW_KEY) === id) { localStorage.removeItem(NEW_KEY); return true; } } catch { /* ignorieren */ }
  return false;
}

interface Demo {
  file: string; subject: string; topics: string[];
  question: string; answer: string;
  card: { front: string; back: string };
  exam: { afb: string; q: string; options: string[]; correct: number; why: string };
  plan: { day: string; task: string }[];
}

export const DEMOS: Record<Profile['type'], Demo> = {
  wfw: {
    file: 'Kosten- und Leistungsrechnung.pdf',
    subject: 'Betriebswirtschaftliches Handeln',
    topics: ['1.1 Grundbegriffe der KLR', '1.2 Kostenarten', '1.3 Deckungsbeitragsrechnung', '1.4 Break-even-Analyse'],
    question: 'Wie berechne ich die Gewinnschwelle?',
    answer: 'Die Gewinnschwelle (Break-even) ist erreicht, wenn die Deckungsbeiträge genau die Fixkosten decken:\n\n$$x_{BE} = \\frac{K_f}{p - k_v}$$\n\n**Beispiel:** Fixkosten 40.000 €, Preis 25 €, variable Stückkosten 15 € → $\\frac{40000}{25 - 15} = 4000$ Stück.\n\n📄 Quelle: Kosten- und Leistungsrechnung, S. 12',
    card: { front: 'Was ist der Deckungsbeitrag je Stück?', back: 'Preis minus variable Stückkosten ($db = p - k_v$). Er trägt zur Deckung der Fixkosten bei.' },
    exam: { afb: 'AFB II – Anwenden', q: 'Fixkosten 40.000 €, Preis 25 €, variable Stückkosten 15 €. Wie hoch ist die Break-even-Menge?', options: ['1.600 Stück', '2.667 Stück', '4.000 Stück', '10.000 Stück'], correct: 2, why: '40.000 € : (25 € − 15 €) = 4.000 Stück.' },
    plan: [{ day: 'Mo', task: '🃏 20 Karten wiederholen' }, { day: 'Di', task: '📖 Lernzettel 1.3 Deckungsbeitrag' }, { day: 'Mi', task: '📝 Probeklausur KLR (30 Min.)' }],
  },
  abitur: {
    file: 'BIOQ01.pdf',
    subject: 'Biologie',
    topics: ['1.1 Aufbau der Zelle', '1.2 Biomembranen', '1.3 Diffusion und Osmose', '1.4 Enzyme'],
    question: 'Wie leite ich f(x) = x³ ab?',
    answer: 'Mit der Potenzregel: Exponent nach vorne, dann um 1 verringern.\n\n$$f(x) = x^3 \\;\\Rightarrow\\; f\'(x) = 3x^2$$\n\n**Beispiel:** An der Stelle $x = 2$ ist die Steigung $f\'(2) = 3 \\cdot 2^2 = 12$.\n\n📄 Quelle: Mathematik-Heft, Kapitel Ableitungen',
    card: { front: 'Was ist Osmose?', back: 'Diffusion von Wasser durch eine selektiv permeable Membran – hin zur Seite mit der höheren Konzentration gelöster Teilchen.' },
    exam: { afb: 'AFB I – Wiedergeben', q: 'In welchem Zellorganell findet die Fotosynthese statt?', options: ['Mitochondrium', 'Chloroplast', 'Zellkern', 'Ribosom'], correct: 1, why: 'Die Chloroplasten enthalten Chlorophyll und sind der Ort der Fotosynthese.' },
    plan: [{ day: 'Mo', task: '🃏 20 Karten Biologie' }, { day: 'Di', task: '📖 Lernzettel 1.3 Osmose' }, { day: 'Mi', task: '🎤 Mündliche Probeprüfung (15 Min.)' }],
  },
};

const Box = ({ children }: { children: ReactNode }) => <div className="rounded-2xl bg-slate-50 p-3 text-sm dark:bg-white/5">{children}</div>;
const Example = () => <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">Beispiel</span>;

function MaterialsDemo({ d }: { d: Demo }) {
  const [stage, setStage] = useState(0);
  useEffect(() => {
    if (stage !== 1) return;
    const t = setTimeout(() => setStage(2), 1100);
    return () => clearTimeout(t);
  }, [stage]);
  return (
    <Box>
      <div className="flex items-center gap-2"><span className="text-2xl">📄</span><b className="flex-1 truncate">{d.file}</b><Example /></div>
      {stage === 0 && <button className="btn-primary mt-3 w-full" onClick={() => setStage(1)}>📎 Hochladen ausprobieren</button>}
      {stage === 1 && <p className="muted mt-3 animate-pulse">⏳ Text wird gelesen, Inhaltsverzeichnis erkannt …</p>}
      {stage === 2 && (
        <div className="mt-3 space-y-1">
          <p>✅ Fach erkannt: <b>{d.subject}</b></p>
          <ul className="space-y-1">{d.topics.map((t) => <li key={t} className="rounded-lg bg-white px-2 py-1 dark:bg-white/5">📚 {t}</li>)}</ul>
        </div>
      )}
    </Box>
  );
}

function TutorDemo({ d }: { d: Demo }) {
  const [shown, setShown] = useState(false);
  return (
    <Box>
      <div className="mb-2 flex justify-end"><span className="rounded-2xl bg-violet-600 px-3 py-2 text-white">{d.question}</span></div>
      {shown ? (
        <div className="flex gap-2"><KeetAvatar size={28} /><div className="min-w-0 flex-1 rounded-2xl bg-white p-3 dark:bg-white/5"><p className="italic text-violet-500">Mauu…</p><Md text={d.answer} /></div></div>
      ) : <button className="btn-primary w-full" onClick={() => setShown(true)}>💬 Antwort von {TUTOR_NAME} zeigen</button>}
    </Box>
  );
}

function CardDemo({ d }: { d: Demo }) {
  const [flipped, setFlipped] = useState(false);
  const [rated, setRated] = useState<string>();
  return (
    <Box>
      <button className="w-full rounded-2xl bg-white p-4 text-center text-base shadow-sm dark:bg-white/5" onClick={() => setFlipped(!flipped)}>
        <div className="mb-1"><Example /></div>
        <MathText text={flipped ? d.card.back : d.card.front} />
        {!flipped && <p className="muted mt-2 text-xs">Tippen zum Umdrehen</p>}
      </button>
      {flipped && !rated && (
        <div className="mt-3 grid grid-cols-4 gap-1 text-xs">
          {[['Nochmal', 'morgen'], ['Schwer', 'in 2 Tagen'], ['Gut', 'in 4 Tagen'], ['Leicht', 'in 7 Tagen']].map(([l, n]) => <button key={l} className="btn-ghost !px-1 !py-2" onClick={() => setRated(n)}>{l}</button>)}
        </div>
      )}
      {rated && <p className="mt-3">✅ Nächste Wiederholung <b>{rated}</b> – die App plant das automatisch (+XP).</p>}
    </Box>
  );
}

function ExamDemo({ d }: { d: Demo }) {
  const [pick, setPick] = useState<number>();
  const e = d.exam;
  return (
    <Box>
      <div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-500">{e.afb}</span><Example /></div>
      <p className="mb-2 font-medium">{e.q}</p>
      <div className="space-y-1">{e.options.map((o, i) => {
        const state = pick === undefined ? '' : i === e.correct ? 'border-emerald-500 bg-emerald-500/10' : i === pick ? 'border-red-500 bg-red-500/10' : 'opacity-60';
        return <button key={o} disabled={pick !== undefined} onClick={() => setPick(i)} className={`w-full rounded-xl border border-slate-200 px-3 py-2 text-left dark:border-white/10 ${state}`}>{o}</button>;
      })}</div>
      {pick !== undefined && <p className="mt-2">{pick === e.correct ? '🎉 Richtig! ' : '❌ Leider falsch. '}{e.why}</p>}
    </Box>
  );
}

function PlanDemo({ d }: { d: Demo }) {
  return (
    <Box>
      <div className="mb-2 flex items-center justify-between"><b>Diese Woche</b><Example /></div>
      <ul className="space-y-1">{d.plan.map((p) => <li key={p.day} className="flex gap-2 rounded-lg bg-white px-2 py-1 dark:bg-white/5"><b className="w-7">{p.day}</b>{p.task}</li>)}</ul>
      <div className="mt-3 flex items-center gap-3 text-xs">
        <span>🔥 <b>5</b> Tage Serie</span><span>⭐ Level 3</span>
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10"><div className="h-full w-2/3 rounded-full bg-violet-500" /></div>
      </div>
    </Box>
  );
}

export function Tour({ type, onClose }: { type: Profile['type']; onClose: (openAI?: boolean) => void }) {
  const d = DEMOS[type];
  const [i, setI] = useState(0);
  const steps: { title: string; text: string; demo?: ReactNode }[] = [
    { title: `Willkommen bei ABIQUEST!`, text: `Ich bin ${TUTOR_NAME} und begleite dich durchs Lernen – ${type === 'wfw' ? 'bis zur IHK-Prüfung Wirtschaftsfachwirt' : 'bis zum Abitur'}. In einer Minute zeige ich dir an Beispielen, was die App kann. Alles hier ist nur Vorführung, es wird nichts gespeichert.` },
    { title: '📎 Unterlagen hochladen', text: 'Lade deine Hefte als PDF, Word oder PowerPoint hoch. Die App erkennt das Fach und legt die Kapitel als Themen an – alles Weitere baut darauf auf.', demo: <MaterialsDemo d={d} /> },
    { title: `💬 ${TUTOR_NAME} fragen`, text: 'Stell Fragen wie einem Nachhilfelehrer. Ich antworte aus deinen Unterlagen (mit Quelle), erkläre Grundwissen und zeige Formeln sauber an.', demo: <TutorDemo d={d} /> },
    { title: '🃏 Karteikarten', text: 'Die KI erstellt Karten aus deinen Unterlagen. Du bewertest, wie gut du sie wusstest – die App wiederholt sie genau dann, wenn du sie sonst vergessen würdest.', demo: <CardDemo d={d} /> },
    { title: '📝 Prüfung üben', text: 'Probeklausuren nach Anforderungsbereichen (AFB I–III) und mündliche Prüfungen mit Bewertung. Danach siehst du, welche Themen noch wackeln.', demo: <ExamDemo d={d} /> },
    { title: '🗓️ Lernplan & Erfolge', text: 'Der Lernplan verteilt den Stoff bis zur Prüfung. Für echtes Lernen gibt es XP, Level und Serien – Durchklicken bringt nichts.', demo: <PlanDemo d={d} /> },
    { title: '🤖 KI einrichten', text: 'Ohne Einstellung funktioniert alles kostenlos über Kopieren & Einfügen (z. B. ChatGPT Free). Bequemer geht es mit einem kostenlosen Gemini-Schlüssel – dann antworte ich direkt in der App.' },
  ];
  const s = steps[i];
  const last = i === steps.length - 1;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-label="Tutorial">
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col rounded-3xl bg-white text-slate-800 shadow-xl dark:bg-[#121829] dark:text-slate-200">
        <div className="flex items-center justify-between gap-2 p-4 pb-2">
          <div className="flex items-center gap-2"><KeetAvatar size={30} /><span className="muted text-xs">Tutorial · {i + 1}/{steps.length}</span></div>
          <button className="btn-ghost !px-3" aria-label="Tutorial schließen" onClick={() => onClose()}>✕</button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-2">
          <h3 className="h2">{s.title}</h3>
          <p className="text-sm">{s.text}</p>
          {s.demo && <div key={i}>{s.demo}</div>}
        </div>
        <div className="space-y-3 p-4 pt-2">
          <div className="flex justify-center gap-1.5">{steps.map((_, k) => <button key={k} aria-label={`Schritt ${k + 1}`} onClick={() => setI(k)} className={`h-2 rounded-full transition-all ${k === i ? 'w-5 bg-violet-500' : 'w-2 bg-slate-300 dark:bg-white/20'}`} />)}</div>
          <div className="flex gap-2">
            {i > 0 && <button className="btn-ghost flex-1" onClick={() => setI(i - 1)}>Zurück</button>}
            {last
              ? <><button className="btn-ghost flex-1" onClick={() => onClose(true)}>KI einrichten</button><button className="btn-primary flex-1" onClick={() => onClose()}>Los geht's!</button></>
              : <button className="btn-primary flex-1" onClick={() => setI(i + 1)}>Weiter</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
