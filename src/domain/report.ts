import { db } from '../db/db';
import { getStats } from './actions';
import { levelFromXp } from './xp';
import { examDateOf } from './dates';

/** Lernstandsbericht als Markdown – direkt in jeden KI-Dienst kopierbar. */
export async function buildReport(profileId: string) {
  const p = await db.profiles.get(profileId);
  if (!p) return '';
  const [subjects, topics, cards, reviews, exams, s] = await Promise.all([
    db.subjects.where('profileId').equals(profileId).sortBy('order'),
    db.topics.where('profileId').equals(profileId).toArray(),
    db.cards.where('profileId').equals(profileId).toArray(),
    db.reviews.where('profileId').equals(profileId).toArray(),
    db.exams.where('profileId').equals(profileId).toArray(),
    getStats(profileId),
  ]);
  const lvl = levelFromXp(s.totalXp);
  const lines: string[] = [];
  lines.push(`# Lernstandsbericht ABIQUEST – ${p.name}`);
  lines.push(`Stand: ${new Date().toLocaleString('de-DE')}`);
  lines.push(`Ziel: ${p.type === 'wfw' ? `Geprüfte/r Wirtschaftsfachwirt/in (IHK), Beginn ${p.courseStart ?? 'offen'}` : `Abitur${p.abiTrack === 'extern-hh' ? ' – Externenprüfung Hamburg' + (p.school ? ' (' + p.school + ')' : '') : p.state ? ' in ' + p.state : ''}`}`);
  lines.push(`Level ${lvl.level} · ${s.totalXp} XP · Serie ${s.streak} Tage · Fokuszeit ${Math.round(s.focusMin / 60 * 10) / 10} h · ${s.reviews} Wiederholungen · ${s.exams} Simulationen`);
  lines.push('');
  lines.push('## Fächer / Handlungsbereiche');
  for (const sub of subjects) {
    const st = topics.filter((t) => t.subjectId === sub.id);
    const sc = cards.filter((c) => c.subjectId === sub.id);
    const sr = reviews.filter((r) => r.subjectId === sub.id);
    const acc = sr.length ? Math.round((sr.filter((r) => r.grade >= 2).length / sr.length) * 100) : null;
    const ex = exams.filter((e) => e.subjectId === sub.id && e.points != null);
    const avg = ex.length ? Math.round(ex.reduce((a, e) => a + (e.points ?? 0), 0) / ex.length) : null;
    lines.push(`### ${sub.name}${sub.part ? ` (${sub.part}${sub.level ? ', ' + sub.level : ''})` : ''}${examDateOf(sub, p) ? ` – Prüfung ${examDateOf(sub, p)}` : ' – Termin offen'}`);
    lines.push(`- Themen: ${st.filter((t) => t.status === 'verstanden').length}/${st.length} verstanden`);
    lines.push(`- Karten: ${sc.length}, Trefferquote: ${acc == null ? '–' : acc + ' %'}, Ø Simulation: ${avg == null ? '–' : avg + ' Punkte'}`);
    const weak = sc.filter((c) => c.lapses >= 2).sort((a, b) => b.lapses - a.lapses).slice(0, 5);
    if (weak.length) lines.push(`- Häufige Fehler: ${weak.map((c) => `„${c.front.slice(0, 80)}“ (${c.lapses}×)`).join('; ')}`);
    const open = st.filter((t) => t.status !== 'verstanden').map((t) => t.name);
    if (open.length) lines.push(`- Offene Themen: ${open.join(', ')}`);
  }
  lines.push('');
  lines.push('Bitte nutze diesen Bericht als Kontext, um mich gezielt weiterzubringen.');
  return lines.join('\n');
}
