/**
 * Material automatisch einem Fach zuordnen und Themen aus dem Inhaltsverzeichnis anlegen.
 * Erkennung über Dateinamen-Kürzel (z. B. ILS „BIOQ01") und typische Fachbegriffe im Text.
 */
import { db, uid } from '../db/db';
import type { Material, Subject } from '../db/types';
import { tokenize } from './retrieval';
import { chaptersFromToc, docLabel } from './toc';

/** Fachkennung → Muster für den Fachnamen und typische Begriffe (Wortstämme genügen). */
const LEXICON: { name: RegExp; codes: RegExp; words: string[] }[] = [
  { name: /bio/i, codes: /^bio/i, words: ['zelle', 'enzym', 'oekosystem', 'okosystem', 'evolution', 'genetik', 'dna', 'protein', 'organism', 'populat', 'photosynth', 'stoffwechsel', 'nerv', 'hormon', 'biotop', 'lebewes', 'biozono', 'nahrungsket'] },
  { name: /chem/i, codes: /^ch(e|em)/i, words: ['reaktion', 'molekul', 'atom', 'saur', 'base', 'redox', 'ionen', 'element', 'bindung', 'losung', 'stoffmeng', 'elektron', 'periodensystem', 'katalys'] },
  { name: /mathe/i, codes: /^ma(t|th)/i, words: ['funktion', 'ableitung', 'integral', 'gleichung', 'vektor', 'wahrscheinlich', 'matrix', 'graph', 'stochast', 'parabel', 'geometr', 'extrem'] },
  { name: /deutsch/i, codes: /^de(u|ut)/i, words: ['gedicht', 'roman', 'epoche', 'erorterung', 'lyrik', 'drama', 'erzahl', 'interpretation', 'sprach', 'autor', 'novell', 'aufklarung', 'romantik'] },
  { name: /engl/i, codes: /^en(g|gl)/i, words: ['the', 'and', 'with', 'this', 'that', 'which', 'english', 'society', 'people'] },
  { name: /span/i, codes: /^sp(a|an)/i, words: ['los', 'las', 'para', 'por', 'una', 'que', 'espan', 'como', 'esta'] },
  { name: /gesch/i, codes: /^ge(s|sch)/i, words: ['krieg', 'weimar', 'revolution', 'reich', 'kaiser', 'jahrhundert', 'diktatur', 'nationalsozial', 'mittelalter', 'antik', 'imperial', 'epoch'] },
  { name: /politik|pgw|gesellschaft/i, codes: /^(pgw|pol|wir|sow)/i, words: ['demokrat', 'parlament', 'bundestag', 'wahl', 'partei', 'grundgesetz', 'markt', 'gesellschaft', 'sozial', 'europa', 'globalis', 'verfassung'] },
  // Wirtschaftsfachwirt
  { name: /rechnungswesen/i, codes: /^(rw|kl?r|buch)/i, words: ['bilanz', 'buchung', 'kost', 'deckungsbeitrag', 'abschreib', 'konto', 'gewinn', 'aufwand', 'ertrag', 'kalkulation', 'jahresabschluss'] },
  { name: /volks|betriebswirtschaft/i, codes: /^(vwl|bwl)/i, words: ['nachfrag', 'angebot', 'konjunktur', 'inflation', 'geldpolit', 'wirtschaftskreislauf', 'markt', 'wettbewerb', 'unternehmensform'] },
  { name: /recht/i, codes: /^(re|ust|st)/i, words: ['vertrag', 'bgb', 'hgb', 'steuer', 'umsatzsteuer', 'haftung', 'kaufvertrag', 'arbeitsrecht', 'gesetz', 'paragraf', 'klausel'] },
  { name: /unternehmensf|betriebliches management/i, codes: /^(uf|bm)/i, words: ['organisation', 'strateg', 'planung', 'zielsystem', 'aufbauorganisation', 'ablauforganisation', 'management'] },
  { name: /investition|finanzierung|controlling/i, codes: /^(ifc|inv|fin|con)/i, words: ['investition', 'finanzierung', 'kapitalwert', 'liquidit', 'kredit', 'controlling', 'kennzahl', 'rentabilit', 'budget'] },
  { name: /logistik/i, codes: /^log/i, words: ['lager', 'beschaffung', 'transport', 'supply', 'kommissionier', 'spedition', 'bestell', 'materialfluss'] },
  { name: /marketing|vertrieb/i, codes: /^(mar|mkt|ver)/i, words: ['marketing', 'kunde', 'vertrieb', 'marktforschung', 'werbung', 'preispolit', 'produktpolit', 'absatz'] },
  { name: /führung|zusammenarbeit/i, codes: /^(fz|fu)/i, words: ['fuhrung', 'mitarbeit', 'motivation', 'konflikt', 'kommunikation', 'team', 'personal', 'ausbildung', 'moderation'] },
];

/**
 * Schätzt das Fach eines Materials. Liefert nur ein Ergebnis, wenn es eindeutig ist.
 */
export function guessSubject(m: Pick<Material, 'name' | 'text'>, subjects: Subject[]): Subject | undefined {
  if (!subjects.length) return undefined;
  const base = m.name.replace(/\.[a-z0-9]+$/i, '');
  // 1) Dateiname enthält den Fachnamen oder ein typisches Kürzel
  for (const s of subjects) if (base.toLowerCase().includes(s.name.toLowerCase())) return s;
  for (const lex of LEXICON) {
    if (!lex.codes.test(base)) continue;
    const s = subjects.find((x) => lex.name.test(x.name));
    if (s) return s;
  }
  // 2) Typische Begriffe im Text zählen
  const words = tokenize((m.text ?? '').slice(0, 30000));
  if (words.length < 50) return undefined;
  const scores = subjects.map((s) => {
    const lex = LEXICON.find((l) => l.name.test(s.name));
    // Begriffe genauso normalisieren wie den Text (Wortstämme), sonst passt „ableitung“ nicht zu „ableit“
    const terms = [...(lex?.words ?? []).map((w) => tokenize(w)[0] ?? w), ...tokenize(s.name)];
    let score = 0;
    for (const w of words) if (terms.some((t) => w.startsWith(t))) score++;
    return { s, score: score / words.length * 1000 };
  }).sort((a, b) => b.score - a.score);
  const [a, b] = scores;
  return a && a.score >= 8 && a.score >= (b?.score ?? 0) * 1.6 ? a.s : undefined;
}

/**
 * Wertet ein Material aus: Fach erkennen (falls leer) und Themen aus dem Inhaltsverzeichnis anlegen.
 * Gibt eine kurze Beschreibung des Ergebnisses zurück.
 */
export async function analyzeMaterial(materialId: string): Promise<string | null> {
  const m = await db.materials.get(materialId);
  if (!m?.text) return null;
  const subjects = await db.subjects.where('profileId').equals(m.profileId).toArray();
  const notes: string[] = [];
  let subjectId = m.subjectId;
  let autoSubject = m.autoSubject;
  if (!subjectId) {
    const s = guessSubject(m, subjects);
    if (s) { subjectId = s.id; autoSubject = true; notes.push(`Fach erkannt: ${s.name}`); }
  }
  let chapters = m.chapters;
  if (subjectId && !chapters?.length) {
    const found = chaptersFromToc(m.text);
    if (found.length) {
      const existing = await db.topics.where('subjectId').equals(subjectId).toArray();
      const label = docLabel(m.name);
      chapters = [];
      for (const c of found) {
        const name = `${label} · ${c.num} ${c.title}`;
        let t = existing.find((x) => x.name === name);
        if (!t) { t = { id: uid(), profileId: m.profileId, subjectId, name, status: 'neu' }; await db.topics.add(t); }
        chapters.push({ ...c, topicId: t.id });
      }
      notes.push(`${chapters.length} Themen aus dem Inhaltsverzeichnis`);
    }
  }
  await db.materials.update(m.id, { subjectId, autoSubject, chapters, analyzed: true });
  return notes.length ? `${m.name}: ${notes.join(' · ')}` : null;
}

/** Fach eines Materials ändern – zugehörige Themen und Karten ziehen mit. */
export async function moveMaterial(materialId: string, subjectId: string | undefined) {
  const m = await db.materials.get(materialId);
  if (!m) return;
  await db.materials.update(materialId, { subjectId, autoSubject: false });
  const topicIds = (m.chapters ?? []).map((c) => c.topicId).filter((x): x is string => !!x);
  if (subjectId) {
    await db.topics.where('id').anyOf(topicIds).modify({ subjectId });
    await db.cards.where('profileId').equals(m.profileId).filter((c) => c.materialId === materialId).modify({ subjectId });
    if (!topicIds.length) await analyzeMaterial(materialId); // Themen jetzt anlegen
  }
}
