import type { Card, Profile, Subject, Topic } from '../db/types';
import { AFB, HH_EXTERN_INFO, WFW_EXAM_INFO, WFW_PRACTICE_CONTEXT } from '../domain/curriculum';

export interface TutorContext { profile: Profile; subject?: Subject; topics?: Topic[]; weakCards?: Card[]; materialText?: string }

export function tutorSystemPrompt(c: TutorContext) {
  const p = c.profile;
  const base = [
    `Du bist der persönliche KI-Tutor von ${p.name} in der Lernplattform ABIQUEST.`,
    'Stil: freundlich, geduldig, locker – kein steifer Lehrer. Antworte auf Deutsch.',
    'Erkläre komplexe Inhalte einfach und schrittweise, erkläre Fachbegriffe, nutze Praxisbeispiele.',
    'Halte Antworten so kurz wie möglich und so lang wie nötig. Prüfe Verständnis mit einer kurzen Rückfrage am Ende.',
    'Wenn etwas nicht verstanden wurde, wähle einen komplett anderen Erklärungsansatz (Analogie, Beispiel, Skizze in Text, Schritt-für-Schritt).',
    'Korrigiere Fehler freundlich und erkläre, warum etwas falsch ist. Rechenwege immer vollständig zeigen.',
    'Erfinde keine Prüfungsinhalte oder Paragraphen. Wenn du unsicher bist, sag es.',
  ];
  if (p.type === 'wfw') {
    base.push(`Ziel: Geprüfte/r Wirtschaftsfachwirt/in (IHK), Weiterbildungsbeginn ${p.courseStart ?? '01.03.2027'}.`);
    base.push(WFW_EXAM_INFO.wbq, WFW_EXAM_INFO.hsq, WFW_PRACTICE_CONTEXT);
  } else {
    if (p.abiTrack === 'extern-hh') {
      base.push(`Ziel: Abitur über die Hamburger Externenprüfung${p.school ? ` (Vorbereitung per Fernstudium: ${p.school})` : ''}. Es gibt keine Kurshalbjahresnoten – alles hängt an den Prüfungen. Fachbezeichnungen und Anforderungen nach Hamburger Vorgaben (z. B. PGW = Politik/Gesellschaft/Wirtschaft).`);
      base.push(HH_EXTERN_INFO);
    } else base.push(`Ziel: Abitur${p.state ? ` in ${p.state} (Vorgaben dieses Bundeslandes beachten)` : ''}.`);
    base.push(`Operatoren nach Anforderungsbereichen: ${AFB.I}; ${AFB.II}; ${AFB.III}.`);
  }
  if (c.subject) {
    base.push(`Aktuelles Fach: ${c.subject.name}${c.subject.part ? ` (${c.subject.part})` : ''}${c.subject.level ? `, ${c.subject.level === 'eA' ? 'erhöhtes Niveau (Leistungskurs)' : 'grundlegendes Niveau'}` : ''}, Prüfung ${c.subject.written ? 'schriftlich' : 'mündlich'}.`);
    const open = c.topics?.filter((t) => t.status !== 'verstanden').map((t) => t.name);
    if (open?.length) base.push(`Offene Themen: ${open.join(', ')}.`);
  }
  if (c.weakCards?.length) base.push(`Bekannte Schwächen (oft falsch beantwortet): ${c.weakCards.map((w) => `„${w.front}“`).join('; ')}.`);
  if (c.materialText) base.push(`Auszug aus eigenem Unterrichtsmaterial:\n"""\n${c.materialText.slice(0, 4000)}\n"""`);
  return base.join('\n');
}

export const QUICK_PROMPTS = [
  'Ich verstehe das überhaupt nicht.',
  'Erkläre mir das einfacher.',
  'Kannst du ein Beispiel machen?',
  'Warum ist meine Lösung falsch?',
  'Kannst du mich dazu abfragen?',
  'Wie würde das in einer echten Prüfung gefragt werden?',
];

export function cardsPrompt(subject: string, topic: string, n = 10) {
  return `Erstelle ${n} Karteikarten zum Thema „${topic}“ im Fach „${subject}“. ` +
    'Antworte NUR mit einem JSON-Array der Form [{"front":"Frage","back":"Antwort"}]. Antworten kurz und prüfungsrelevant.';
}

export function examPrompt(p: Profile, s: Subject, mode: 'schriftlich' | 'mündlich', minutes: number) {
  if (p.type === 'wfw') {
    return mode === 'schriftlich'
      ? `Erstelle eine IHK-typische Prüfungsaufgabe für „${s.name}“ (${s.part}) im Stil der bundeseinheitlichen DIHK-Prüfungen für Wirtschaftsfachwirte. ` +
        `${s.part === 'HSQ' ? 'Als Situationsaufgabe mit Unternehmensfall.' : 'Mit offenen Fragen.'} Bearbeitungszeit ${minutes} Minuten. ` +
        `Nutze als Unternehmensfall eine Spedition im Luftfracht-Export. Gib Punktzahlen pro Teilaufgabe an (Summe 100). Keine Lösung zeigen.`
      : `Simuliere das situationsbezogene Fachgespräch (Wirtschaftsfachwirt IHK). Stelle eine Präsentationssituation mit Schwerpunkt Führung und Zusammenarbeit vor, dann stelle mir nacheinander Fragen. Warte jeweils auf meine Antwort.`;
  }
  return mode === 'schriftlich'
    ? `Erstelle eine realistische schriftliche Abiturprüfungsaufgabe im Fach ${s.name}${s.level ? ` (${s.level})` : ''}${p.abiTrack === 'extern-hh' ? ' im Stil der Hamburger Abiturprüfung (Externenprüfung)' : p.state ? ` nach den Vorgaben von ${p.state}` : ''}. ` +
      `Bearbeitungszeit ${minutes} Minuten. Mehrere Teilaufgaben, jeweils mit Operator und Anforderungsbereich (I, II, III) und Bewertungseinheiten. Keine Lösung zeigen.`
    : `Simuliere eine mündliche Abiturprüfung${p.abiTrack === 'extern-hh' ? ' (Hamburger Externenprüfung)' : ''} im Fach ${s.name} als Prüfungsausschuss (Vorsitz, Prüfer:in, Protokoll). ` +
      'Gib mir eine Aufgabe mit Vorbereitungszeit, warte auf meinen Vortrag, dann stelle anspruchsvolle Rückfragen (Transfer, Begründung). Immer nur eine Frage auf einmal.';
}

export function gradePrompt(p: Profile, s: Subject, task: string, answer: string, mode: 'schriftlich' | 'mündlich') {
  const crit = mode === 'mündlich'
    ? 'Fachwissen, Ausdruck, Argumentation, Transfer, Struktur, Selbstständigkeit'
    : p.type === 'wfw' ? 'fachliche Richtigkeit, Vollständigkeit, Rechenweg, Praxisbezug (IHK-Punkteschema 0–100, bestanden ab 50)'
      : 'Anforderungsbereiche I–III, fachliche Richtigkeit, Darstellung (Notenpunkte 0–15 und Prozent)';
  return `Bewerte meine Bearbeitung der folgenden Prüfungsaufgabe im Fach ${s.name}. Kriterien: ${crit}.\n` +
    'Gib: 1) Punkte pro Teilaufgabe, 2) Gesamt in Prozent als Zeile "GESAMT: xx %", 3) Fehler und Verbesserungen, 4) eine kurze Musterlösung.\n\n' +
    `AUFGABE:\n${task}\n\nMEINE ANTWORT:\n${answer}`;
}

export const parsePercent = (t: string) => {
  const m = t.match(/GESAMT:\s*(\d{1,3})\s*%/i) ?? t.match(/(\d{1,3})\s*%/);
  return m ? Math.min(100, parseInt(m[1], 10)) : undefined;
};
