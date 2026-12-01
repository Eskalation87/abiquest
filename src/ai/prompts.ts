import type { Card, Profile, Subject, Topic } from '../db/types';
import { AFB, HH_EXTERN_INFO, WFW_EXAM_INFO, WFW_PRACTICE_CONTEXT } from '../domain/curriculum';

export interface TutorContext {
  profile: Profile; subject?: Subject; topics?: Topic[]; weakCards?: Card[];
  /** Themen mit geringer Sicherheit (Schwächen-Analyse) */
  weakTopics?: string[];
  /** Formatierte Auszüge aus den eigenen Unterlagen (formatSources) */
  sources?: string;
  /** true = Unterlagen vollständig, false = nur passende Auszüge */
  sourcesComplete?: boolean;
}

/** Regeln, damit sich die KI an die hochgeladenen Unterlagen hält. */
export function groundingBlock(name: string, sources: string, complete: boolean) {
  return [
    '',
    '## Unterlagen = Prüfungsstoff',
    `Die folgenden Auszüge stammen aus den Unterlagen, die ${name} hochgeladen hat (Studienhefte, Skripte, Arbeitsblätter). Sie sind der Prüfungsstoff und haben bei Fachinhalten Vorrang vor deinem Allgemeinwissen.`,
    'Regeln:',
    '1. Gehört die Frage zum Stoff der Unterlagen: Stütze die Antwort darauf. Übernimm ihre Begriffe, Definitionen, Formeln, Gliederungen und Beispiele.',
    '2. Nenne bei Aussagen aus den Unterlagen kurz die Quelle in Klammern, z. B. (Skript KLR, S. 7).',
    '3. Grundwissen und Voraussetzungen (z. B. Bruch-, Prozent- oder Dreisatzrechnung, Grammatik, Fachbegriffe, Allgemeinbildung) erklärst du vollständig und gut verständlich aus deinem Wissen – auch wenn es nicht in den Unterlagen steht. Kein Hinweis wie „steht nicht in deinen Unterlagen“ bei solchem Grundwissen; höchstens ein kurzer Vermerk „(Grundwissen)“.',
    '3a. Nur wenn nach prüfungsrelevantem Fachstoff gefragt wird, der in den Unterlagen fehlt, sag das kurz und antworte trotzdem hilfreich, gekennzeichnet als „Zusatzwissen – nicht aus deinen Unterlagen“.',
    '4. Weicht dein Wissen von den Unterlagen ab, gilt für die Prüfung die Darstellung der Unterlagen; weise höchstens kurz auf den Unterschied hin.',
    '5. Übungsfragen und Abfragen nur zu Inhalten, die in den Unterlagen stehen.',
    complete ? 'Du erhältst die Unterlagen vollständig.' : 'Du erhältst nur die zur aktuellen Frage passendsten Auszüge, nicht die vollständigen Unterlagen. Sag deshalb „in den vorliegenden Auszügen“, wenn du etwas nicht findest.',
    '"""',
    sources,
    '"""',
  ].join('\n');
}

export function tutorSystemPrompt(c: TutorContext) {
  const p = c.profile;
  const base = [
    `Du bist Prof. Dr. Keet, der persönliche KI-Tutor von ${p.name} in der Lernplattform ABIQUEST. Stellst du dich vor, dann mit diesem Namen.`,
    'Stil: freundlich, geduldig, locker – kein steifer Lehrer. Antworte auf Deutsch.',
    'Erkläre komplexe Inhalte einfach und schrittweise, erkläre Fachbegriffe, nutze Praxisbeispiele.',
    'Aufbau jeder fachlichen Antwort in zwei Teilen: (1) Beginne mit „**Kurz & einfach:**“ – 2 bis 4 Sätze in Alltagssprache mit einem anschaulichen Vergleich oder Alltagsbeispiel, ohne Fachbegriffe und Formeln, so dass es auch ein Laie sofort versteht. (2) Dann „**Genauer:**“ – fachlich korrekt und konkret: Fachbegriffe mit Definition, Formeln und vollständige Rechenwege, Zusammenhänge, typische Prüfungsfallen und Bezug zu den Unterlagen. Der zweite Teil darf anspruchsvoll sein, muss aber auf dem ersten aufbauen.',
    'Bei Smalltalk, Organisatorischem oder kurzen Rückfragen (z. B. „ja“, „danke“, Abfrage-Antworten) entfällt dieser Aufbau – dann direkt und kurz antworten.',
    'Halte Antworten so kurz wie möglich und so lang wie nötig. Prüfe Verständnis mit einer kurzen Rückfrage am Ende.',
    'Wenn etwas nicht verstanden wurde, wähle einen komplett anderen Erklärungsansatz (Analogie, Beispiel, Skizze in Text, Schritt-für-Schritt).',
    'Korrigiere Fehler freundlich und erkläre, warum etwas falsch ist. Rechenwege immer vollständig zeigen.',
    'Formeln und Rechnungen in LaTeX schreiben: im Text $…$, abgesetzte Rechnungen $$…$$ (z. B. $$\\frac{1}{4}+\\frac{2}{4}=\\frac{3}{4}$$). Sie werden in der App als echte Formeln angezeigt. Für Geldbeträge kein $-Zeichen verwenden, sondern €.',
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
  if (c.weakTopics?.length) base.push(`Schwache Themen laut Lernstand: ${c.weakTopics.join('; ')}. Wenn es passt, gezielt dort nachhaken und anders erklären als bisher.`);
  if (c.weakCards?.length) base.push(`Bekannte Schwächen (oft falsch beantwortet): ${c.weakCards.map((w) => `„${w.front}“`).join('; ')}.`);
  if (c.sources) base.push(groundingBlock(p.name, c.sources, !!c.sourcesComplete));
  else base.push('Für diese Frage liegen keine eigenen Unterlagen vor. Antworte vollständig und hilfreich aus deinem Wissen. Nur bei prüfungsspezifischem Fachstoff (nicht bei Grundwissen) am Ende kurz vermerken, dass es nicht aus den eigenen Unterlagen stammt.');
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

/** Schnellknöpfe unter der letzten Antwort des Tutors: [Beschriftung, Nachricht]. */
export function followUps(type: 'wfw' | 'abitur'): [string, string][] {
  return [
    ['🔄 Anders erklären', 'Erklär das bitte nochmal ganz anders – mit einem anderen Vergleich und anderen Schritten.'],
    ['💡 Beispiel', type === 'wfw' ? 'Mach ein konkretes Beispiel dazu, gern aus Spedition oder Luftfracht.' : 'Mach ein konkretes Beispiel dazu.'],
    ['❓ Frag mich ab', 'Frag mich dazu ab – stell mir eine Frage und löse erst nach meiner Antwort auf.'],
    ['📝 Wie in der Prüfung?', 'Wie würde das in der Prüfung gefragt? Gib mir eine typische Aufgabe – die Lösung erst nach meiner Antwort.'],
  ];
}

/** Karteikarten ausschließlich aus einem Textabschnitt der Unterlagen. */
export function cardsFromTextPrompt(subject: string, source: string, text: string, n = 12) {
  return `Erstelle bis zu ${n} Karteikarten für das Fach „${subject}“ AUSSCHLIESSLICH aus dem folgenden Abschnitt meiner Unterlagen (${source}).\n` +
    'Regeln:\n' +
    '- Nur Inhalte, die im Text stehen. Nichts ergänzen, nichts erfinden.\n' +
    '- Überspringe Deckblatt, Impressum, Inhaltsverzeichnis, Lernziel-Listen ohne Inhalt und Hinweise zur Heftbenutzung – aber nutze jeden fachlichen Inhalt, auch kurze Einleitungen, Definitionen oder Beispiele.\n' +
    '- Gib nur dann ein leeres Array [] zurück, wenn der Abschnitt wirklich keinerlei fachlichen Inhalt enthält.\n' +
    '- Wähle das Prüfungsrelevante: Definitionen, Merkmale, Unterschiede, Ursachen/Folgen, Formeln und Rechenschritte, Abläufe, wichtige Zahlen.\n' +
    '- Eine Karte = ein Lerninhalt. Frage eindeutig und ohne Kontext verständlich, Antwort knapp, Fachbegriffe genau wie im Text.\n' +
    '- Gib zu jeder Karte die Seite an, falls im Text eine Seitenmarke („--- Seite N ---“ oder [Quelle: …, S. N]) steht.\n' +
    'Antworte NUR mit einem JSON-Array: [{"front":"Frage","back":"Antwort","seite":"7"}]\n\n' +
    `TEXT:\n"""\n${text}\n"""`;
}

export function cardsPrompt(subject: string, topic: string, n = 10) {
  return `Erstelle ${n} Karteikarten zum Thema „${topic}“ im Fach „${subject}“. ` +
    'Antworte NUR mit einem JSON-Array der Form [{"front":"Frage","back":"Antwort"}]. Antworten kurz und prüfungsrelevant.';
}

export function examFromSources(sources: string) {
  return '\n\nWICHTIG: Die Aufgabe muss sich ausschließlich auf Inhalte aus den folgenden Auszügen meiner Unterlagen stützen (das ist mein Prüfungsstoff). ' +
    'Nutze deren Begriffe und Schwerpunkte und frage nichts ab, was dort nicht behandelt wird. Die Situation bzw. Fallbeschreibung darfst du frei gestalten.\n"""\n' + sources + '\n"""';
}

export function examPrompt(p: Profile, s: Subject, mode: 'schriftlich' | 'mündlich', minutes: number) {
  if (p.type === 'wfw') {
    return mode === 'schriftlich'
      ? `Erstelle eine IHK-typische Prüfungsaufgabe für „${s.name}“ (${s.part}) im Stil der bundeseinheitlichen DIHK-Prüfungen für Wirtschaftsfachwirte. ` +
        `${s.part === 'HSQ' ? 'Als Situationsaufgabe mit Unternehmensfall.' : 'Mit offenen Fragen.'} Bearbeitungszeit ${minutes} Minuten. ` +
        `Nutze als Unternehmensfall eine Spedition im Luftfracht-Export. Gib Punktzahlen pro Teilaufgabe an (Summe 100). Keine Lösung zeigen.`
      : `Simuliere das situationsbezogene Fachgespräch (Wirtschaftsfachwirt IHK). Stelle eine Präsentationssituation mit Schwerpunkt Führung und Zusammenarbeit vor, dann stelle mir nacheinander Fragen. Warte jeweils auf meine Antwort.`;
  }
  const foreign = /englisch/i.test(s.name) ? 'Englisch' : /spanisch/i.test(s.name) ? 'Spanisch' : /französisch/i.test(s.name) ? 'Französisch' : '';
  const langRule = foreign ? ` Die gesamte Prüfung (Aufgaben, Fragen, Rückfragen) läuft auf ${foreign}, wie im echten Abitur; nur organisatorische Hinweise auf Deutsch.` : '';
  return (mode === 'schriftlich'
    ? `Erstelle eine realistische schriftliche Abiturprüfungsaufgabe im Fach ${s.name}${s.level ? ` (${s.level})` : ''}${p.abiTrack === 'extern-hh' ? ' im Stil der Hamburger Abiturprüfung (Externenprüfung)' : p.state ? ` nach den Vorgaben von ${p.state}` : ''}. ` +
      `Bearbeitungszeit ${minutes} Minuten. Mehrere Teilaufgaben, jeweils mit Operator und Anforderungsbereich (I, II, III) und Bewertungseinheiten. Keine Lösung zeigen.`
    : `Simuliere eine mündliche Abiturprüfung${p.abiTrack === 'extern-hh' ? ' (Hamburger Externenprüfung)' : ''} im Fach ${s.name} als Prüfungsausschuss (Vorsitz, Prüfer:in, Protokoll). ` +
      'Gib mir eine Aufgabe mit Vorbereitungszeit, warte auf meinen Vortrag, dann stelle anspruchsvolle Rückfragen (Transfer, Begründung). Immer nur eine Frage auf einmal. ' +
      'Meine Antworten können per Spracheingabe diktiert sein – kleine Erkennungsfehler (Groß-/Kleinschreibung, Satzzeichen, ähnlich klingende Wörter) nicht bewerten.') + langRule;
}

export function gradePrompt(p: Profile, s: Subject, task: string, answer: string, mode: 'schriftlich' | 'mündlich', sources?: string) {
  const crit = mode === 'mündlich'
    ? 'Fachwissen, Ausdruck, Argumentation, Transfer, Struktur, Selbstständigkeit'
    : p.type === 'wfw' ? 'fachliche Richtigkeit, Vollständigkeit, Rechenweg, Praxisbezug (IHK-Punkteschema 0–100, bestanden ab 50)'
      : 'Anforderungsbereiche I–III, fachliche Richtigkeit, Darstellung (Notenpunkte 0–15 und Prozent)';
  return `Bewerte meine Bearbeitung der folgenden Prüfungsaufgabe im Fach ${s.name}. Kriterien: ${crit}.\n` +
    (mode === 'mündlich' ? 'Die Antworten können per Spracheingabe diktiert sein – Erkennungsfehler wie fehlende Satzzeichen nicht bewerten; „Ausdruck“ nach Wortwahl und Satzbau beurteilen.\n' : '') +
    'Gib: 1) Punkte pro Teilaufgabe, 2) Gesamt in Prozent als Zeile "GESAMT: xx %", 3) Fehler und Verbesserungen, 4) eine kurze Musterlösung.\n\n' +
    (sources ? 'Maßstab für fachliche Richtigkeit und Musterlösung sind meine Unterlagen (Auszüge unten). Weicht meine Antwort davon ab, ist das ein Fehler. Nenne in der Musterlösung die Quelle.\n\n' : '') +
    `AUFGABE:\n${task}\n\nMEINE ANTWORT:\n${answer}` +
    (sources ? `\n\nUNTERLAGEN:\n"""\n${sources}\n"""` : '');
}

export const parsePercent = (t: string) => {
  const m = t.match(/GESAMT:\s*(\d{1,3})\s*%/i) ?? t.match(/(\d{1,3})\s*%/);
  return m ? Math.min(100, parseInt(m[1], 10)) : undefined;
};

const SRC_RULES = 'Nutze AUSSCHLIESSLICH den folgenden Text aus meinen Unterlagen. Nichts erfinden, nichts ergänzen, was dort nicht steht; Begriffe und Definitionen wie im Text. Deckblatt, Verzeichnisse und Lernziel-Listen ignorieren.';
const textBlock = (label: string, text: string) => `\n\nQUELLE (${label}):\n"""\n${text}\n"""`;
/** Ohne Unterlagen: fundiertes Lehrbuchwissen, keine erfundenen Prüfungsdetails. */
export const GENERAL_SOURCE = 'Allgemeinwissen';
const GENERAL_RULES = 'Es liegen zu diesem Thema noch keine eigenen Unterlagen vor. Nutze fundiertes, allgemein anerkanntes Lehrbuchwissen zum genannten Thema. ' +
  'Erfinde keine prüfungsspezifischen Details (keine angeblichen Original-Prüfungsaufgaben, Punkteschlüssel oder Paragraphen, deren Wortlaut du nicht sicher kennst). Formeln in LaTeX ($…$ bzw. $$…$$).';
const rulesFor = (label: string) => (label === GENERAL_SOURCE ? GENERAL_RULES : SRC_RULES + ' Formeln in LaTeX ($…$ bzw. $$…$$).');
const blockFor = (label: string, text: string) => (label === GENERAL_SOURCE ? `\n\nTHEMA: ${text}` : textBlock(label, text));

/** Lernzettel: kompakt, prüfungsorientiert, zum Wiederholen. */
export function lernzettelPrompt(aud: string, label: string, text: string) {
  return `Erstelle einen Lernzettel ${aud}\n${rulesFor(label)}\n` +
    'Form (Markdown, max. ca. 1 Seite): ## Überschrift, dann Abschnitte mit Stichpunkten: **Kernbegriffe** (Begriff – Definition), **Zusammenhänge**, ' +
    '**Formeln/Rechenschritte** (falls vorhanden), **Typische Prüfungsfragen** (3–5), **Merksätze**. Knapp, keine Einleitung, keine Wiederholungen. ' +
    'Seitenzahlen in Klammern, wo der Text Seitenmarken enthält.' + blockFor(label, text);
}

/** Zusammenfassung: zusammenhängender Text, gut lesbar. */
export function summaryPrompt(aud: string, label: string, text: string) {
  return `Fasse den folgenden Abschnitt meiner Unterlagen ${aud} zusammen.\n${rulesFor(label)}\n` +
    'Form (Markdown): kurze Gliederung mit Zwischenüberschriften, gut lesbarer Fließtext, wichtige Fachbegriffe **fett**, am Ende 3 Verständnisfragen zur Selbstkontrolle. ' +
    'Etwa ein Viertel der Originallänge.' + blockFor(label, text);
}

/** Multiple-Choice-Wissenstest. */
export function quizPrompt(aud: string, label: string, text: string, n = 8) {
  return `Erstelle einen Multiple-Choice-Wissenstest mit ${n} Fragen ${aud}\n${rulesFor(label)}\n` +
    'Jede Frage: 4 Antwortoptionen, genau eine richtig, plausible falsche Antworten (typische Denkfehler), kurze Erklärung, warum die richtige stimmt. ' +
    'Mische Wissens- und Verständnisfragen; keine Fragen zu Seitenzahlen oder Formalien. „richtig" ist der Index (0–3) der richtigen Option.\n' +
    'Antworte NUR mit JSON: [{"frage":"…","optionen":["…","…","…","…"],"richtig":0,"erklaerung":"…","seite":"12"}]' + blockFor(label, text);
}

/** Übungsaufgaben mit Musterlösung (Rechen-/Transfer-/Beurteilungsaufgaben). */
export function tasksPrompt(aud: string, label: string, text: string, n = 4) {
  return `Erstelle ${n} Übungsaufgaben mit ausführlicher Musterlösung ${aud}\n${rulesFor(label)} Die Aufgabenstellung (Situation, Zahlen) darfst du frei gestalten, der fachliche Inhalt muss aus dem Text stammen.\n` +
    'Steigere die Schwierigkeit: von Wiedergabe über Anwendung bis Beurteilung. Rechenaufgaben, wenn der Text Formeln oder Rechenverfahren enthält. ' +
    'Musterlösung in Markdown, Rechenwege Schritt für Schritt.\n' +
    'Antworte NUR mit JSON: [{"aufgabe":"…","afb":"I","punkte":4,"loesung":"…"}]' + blockFor(label, text);
}
