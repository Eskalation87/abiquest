/**
 * Wirtschaftsfachwirt (IHK) – Struktur nach der Verordnung über die Prüfung zum
 * anerkannten Fortbildungsabschluss Geprüfter Wirtschaftsfachwirt vom 26.08.2008.
 * Themen = oberste Gliederungsebene des DIHK-Rahmenplans (in der App editierbar).
 * Bitte mit den Lehrgangsunterlagen der eigenen IHK / des Bildungsträgers abgleichen.
 */
export interface SeedSubject { name: string; part: string; written: boolean; oral: boolean; examMinutes?: number; topics: string[] }

export const WFW_SUBJECTS: SeedSubject[] = [
  { name: 'Volks- und Betriebswirtschaft', part: 'WBQ', written: true, oral: false, topics: [
    'Volkswirtschaftliche Grundlagen', 'Betriebliche Funktionen und deren Zusammenwirken',
    'Existenzgründung und Unternehmensrechtsformen', 'Unternehmenszusammenschlüsse'] },
  { name: 'Rechnungswesen', part: 'WBQ', written: true, oral: false, topics: [
    'Grundlegende Aspekte des Rechnungswesens', 'Finanzbuchhaltung', 'Kosten- und Leistungsrechnung',
    'Auswertung der betriebswirtschaftlichen Zahlen', 'Planungsrechnung'] },
  { name: 'Recht und Steuern', part: 'WBQ', written: true, oral: false, topics: [
    'Rechtliche Zusammenhänge (BGB, HGB, Arbeitsrecht, Wettbewerbsrecht)', 'Steuerrechtliche Bestimmungen'] },
  { name: 'Unternehmensführung', part: 'WBQ', written: true, oral: false, topics: [
    'Betriebsorganisation', 'Personalführung', 'Personalentwicklung'] },
  { name: 'Betriebliches Management', part: 'HSQ', written: true, oral: false, topics: [
    'Betriebliche Planungsprozesse', 'Organisations- und Personalentwicklung',
    'Informations- und Kommunikationssysteme', 'Managementtechniken inkl. Projektmanagement'] },
  { name: 'Investition, Finanzierung, betriebliches Rechnungswesen und Controlling', part: 'HSQ', written: true, oral: false, topics: [
    'Investitionsplanung und -rechnung', 'Finanzplanung und Finanzierungsarten',
    'Kosten- und Leistungsrechnung', 'Controlling'] },
  { name: 'Logistik', part: 'HSQ', written: true, oral: false, topics: [
    'Einkauf und Beschaffung', 'Materialwirtschaft und Lagerhaltung', 'Wertschöpfungskette',
    'Logistikcontrolling', 'Rechtliche Bestimmungen der Logistik'] },
  { name: 'Marketing und Vertrieb', part: 'HSQ', written: true, oral: false, topics: [
    'Marketingplanung', 'Marketinginstrumentarium', 'Vertriebsmanagement',
    'Internationale Geschäftsbeziehungen', 'Rechtliche Bestimmungen'] },
  { name: 'Führung und Zusammenarbeit', part: 'HSQ', written: true, oral: true, topics: [
    'Kommunikation und Kooperation', 'Mitarbeitergespräche', 'Konfliktmanagement',
    'Mitarbeiterförderung (inkl. Personalmanagement)', 'Ausbildung', 'Moderation von Projektgruppen'] },
  { name: 'Situationsbezogenes Fachgespräch (Präsentation)', part: 'HSQ mündlich', written: false, oral: true, topics: [
    'Präsentation vorbereiten', 'Fachgespräch üben'] },
];

export const WFW_EXAM_INFO = {
  wbq: 'Teil 1 „Wirtschaftsbezogene Qualifikationen“: vier schriftliche Prüfungen mit offenen Fragen (bundeseinheitliche DIHK-Aufgaben).',
  hsq: 'Teil 2 „Handlungsspezifische Qualifikationen“: zwei schriftliche Situationsaufgaben (je 240 Min.) über die fünf Handlungsbereiche, danach situationsbezogenes Fachgespräch mit Präsentation (Schwerpunkt Führung und Zusammenarbeit).',
  pass: 'Bestanden ab 50 Punkten je Prüfungsleistung. Das Fachgespräch findet erst nach bestandenen schriftlichen Teilen statt.',
};

export const ABI_SUBJECT_SUGGESTIONS = [
  'Deutsch', 'Mathematik', 'Englisch', 'Französisch', 'Spanisch', 'Latein', 'Biologie', 'Chemie', 'Physik',
  'Informatik', 'Geschichte', 'Politik/Wirtschaft', 'Geografie', 'Religion', 'Ethik/Philosophie', 'Kunst', 'Musik', 'Sport', 'Pädagogik', 'Psychologie',
];

export const BUNDESLAENDER = [
  'Baden-Württemberg', 'Bayern', 'Berlin', 'Brandenburg', 'Bremen', 'Hamburg', 'Hessen', 'Mecklenburg-Vorpommern',
  'Niedersachsen', 'Nordrhein-Westfalen', 'Rheinland-Pfalz', 'Saarland', 'Sachsen', 'Sachsen-Anhalt', 'Schleswig-Holstein', 'Thüringen',
];

export const AFB = {
  I: 'Anforderungsbereich I – Reproduktion: Wiedergeben, Beschreiben, Nennen',
  II: 'Anforderungsbereich II – Reorganisation und Transfer: Erklären, Analysieren, Anwenden',
  III: 'Anforderungsbereich III – Reflexion und Problemlösung: Beurteilen, Bewerten, Entwickeln',
};

export const WFW_PRACTICE_CONTEXT =
  'Beruflicher Hintergrund: Kaufmann für Spedition und Logistikdienstleistungen, Sachbearbeiter Luftfracht-Export ' +
  '(Transportkalkulation, Auftragsabwicklung, internationale Transportorganisation, Zoll/Exportabwicklung, Gefahrgut, ' +
  'Kundenbetreuung, Reklamationen). Nutze nach Möglichkeit Praxisbeispiele aus Spedition, Luftfracht, Logistik, Export, Zoll, Gefahrgut und Supply Chain Management.';

/**
 * Hamburger Externenprüfung (Vorbereitung z. B. über ILS):
 * 8 Fächer, 4 schriftlich + 4 mündlich. Schriftlich: Deutsch, eine Fremdsprache,
 * Mathematik + ein weiteres Fach; zwei der vier schriftlichen Fächer auf erhöhtem
 * Niveau (eA). Fächerverteilung wird vor der Prüfung mit der Fernschule festgelegt.
 */
export const HH_EXTERN_INFO =
  'Hamburger Externenprüfung: 8 Prüfungsfächer, davon 4 schriftlich und 4 mündlich. Schriftlich: Deutsch, eine Fremdsprache, Mathematik und ein weiteres Fach; ' +
  'zwei der schriftlichen Fächer auf erhöhtem Anforderungsniveau (eA). Die Verteilung wird kurz vor der Prüfung mit der Fernschule festgelegt.';

export const FOREIGN_LANGUAGES = ['Englisch', 'Spanisch', 'Französisch', 'Latein', 'Russisch', 'Italienisch'];

export const DEFAULT_MINUTES = { eA: 300, gA: 240, oral: 20 };

export interface SubjectLike { name: string; written: boolean; oral: boolean; level?: string }

/** Prüft die Fächerwahl gegen die Hamburger Externen-Regeln. Liefert Hinweise (leer = alles ok). */
export function validateHHExtern(subs: SubjectLike[]): string[] {
  const w = subs.filter((s) => s.written);
  const o = subs.filter((s) => s.oral && !s.written);
  const has = (n: string) => w.some((s) => s.name.toLowerCase().startsWith(n.toLowerCase()));
  const out: string[] = [];
  if (subs.length !== 8) out.push(`${subs.length} von 8 Prüfungsfächern angelegt.`);
  if (w.length !== 4) out.push(`${w.length} statt 4 schriftliche Fächer.`);
  if (o.length !== 4) out.push(`${o.length} statt 4 mündliche Fächer.`);
  if (!has('Deutsch')) out.push('Deutsch muss schriftlich geprüft werden.');
  if (!has('Mathe')) out.push('Mathematik muss schriftlich geprüft werden.');
  if (!w.some((s) => FOREIGN_LANGUAGES.some((l) => s.name.startsWith(l)))) out.push('Eine Fremdsprache muss schriftlich geprüft werden.');
  const ea = w.filter((s) => s.level === 'eA').length;
  if (ea !== 2) out.push(`${ea} statt 2 schriftliche Fächer auf erhöhtem Niveau (eA/Leistungskurs) – noch offen.`);
  if (subs.some((s) => s.level === 'eA' && !s.written)) out.push('eA-Fächer müssen schriftliche Fächer sein.');
  return out;
}

/** Startwerte: nur die Pflichtfächer Deutsch und Mathe schriftlich; Sprache, 4. Fach und eA wählt man selbst. */
export const ILS_PRESET_SUBJECTS = ['Deutsch', 'Mathematik', 'Englisch', 'Spanisch', 'Geschichte', 'Biologie', 'Politik/Gesellschaft/Wirtschaft (PGW)', 'Chemie'];
export const ILS_PRESET_WRITTEN = ['Deutsch', 'Mathematik'];
