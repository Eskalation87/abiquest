/**
 * Update-Hinweise für das Info-Fenster nach einem Update.
 *
 * REGEL für jedes Update: neuen Eintrag OBEN einfügen.
 * - `id`: eindeutig, z. B. Datum + laufende Nummer („2026-11-30-1“)
 * - `highlights`: nur die großen, spürbaren Änderungen, höchstens 4 kurze Zeilen
 * - Kleinere Korrekturen nicht einzeln nennen – dafür `minor: true`
 *   (wird als „Sicherheits- und Performance-Updates“ angezeigt)
 * - Ein Update nur mit Kleinigkeiten: `highlights: []`, `minor: true`
 */
export interface Release { id: string; date: string; highlights: string[]; minor?: boolean }

export const RELEASES: Release[] = [
  {
    id: '2026-12-01-3',
    date: '01.12.2026',
    highlights: ['🔔 Lern-Erinnerungen: Prof. Dr. Keet ruft dich mit „Miau!“ (Einstellungen → Profil)'],
    minor: true,
  },
  {
    id: '2026-12-01-2',
    date: '01.12.2026',
    highlights: [
      '💾 Sicherung mit einem Tipp in Dateien/iCloud + wöchentliche Erinnerung',
      '💬 Nachfrage-Knöpfe unter jeder Tutor-Antwort',
      '⚡ Antworten erscheinen live, während Prof. Dr. Keet schreibt',
    ],
    minor: true,
  },
  {
    id: '2026-12-01-1',
    date: '01.12.2026',
    highlights: [
      '💡 Prof. Dr. Keet erklärt erst „Kurz & einfach“, danach „Genauer“',
      '📱 iPhone: kein ungewolltes Reinzoomen mehr',
    ],
    minor: true,
  },
  {
    id: '2026-11-30-7',
    date: '30.11.2026',
    highlights: ['🐱 Prof. Dr. Keet miaut jetzt mit echtem Katzenlaut'],
    minor: true,
  },
  {
    id: '2026-11-30-6',
    date: '30.11.2026',
    highlights: [
      '🐱 Prof. Dr. Keet miaut hörbar – abschaltbar unter Einstellungen → Profil',
      '🗑️ Profile lassen sich per langem Drücken löschen',
    ],
    minor: true,
  },
  {
    id: '2026-11-30-5',
    date: '30.11.2026',
    highlights: [
      '🎓 Neues Tutorial mit Beispielen – wiederholbar unter Einstellungen → Tutorial',
    ],
    minor: true,
  },
  {
    id: '2026-11-30-4',
    date: '30.11.2026',
    highlights: [
      '🧮 Mathe-Formeln werden jetzt als echte Formeln angezeigt',
      '🧠 Prof. Dr. Keet erklärt Grundwissen auch ohne passende Unterlagen',
      '📄 Lernzettel, Quiz & Aufgaben auch für Themen ohne Heft (z. B. vor Kursbeginn)',
    ],
    minor: true,
  },
  {
    id: '2026-11-30-3',
    date: '30.11.2026',
    highlights: ['🐾 Prof. Dr. Keet beginnt seine Antworten jetzt mit einem kurzen Miau'],
  },
  {
    id: '2026-11-30-2',
    date: '30.11.2026',
    highlights: ['🐱 Dein Tutor heißt jetzt Prof. Dr. Keet – mit eigenem Profilbild'],
    minor: true,
  },
  {
    id: '2026-11-30-1',
    date: '30.11.2026',
    highlights: [
      '📑 Themen entstehen automatisch aus dem Inhaltsverzeichnis deiner Hefte',
      '📄 Lernzettel, Zusammenfassung, Quiz und Übungsaufgaben je Thema',
      '🎯 Schwachstellen auf der Startseite – mit Sprung zum Üben',
      '🎤 Sprachtraining für die mündliche Prüfung, Word- und PowerPoint-Dateien',
    ],
    minor: true,
  },
];

export const LATEST = RELEASES[0];
const KEY = 'aq-seen-release';

/** Welches Update-Fenster soll gezeigt werden? (null = keins) */
export function pendingRelease(hasProfiles: boolean): Release | null {
  let seen: string | null = null;
  try { seen = localStorage.getItem(KEY); } catch { return null; }
  if (seen === LATEST.id) return null;
  // Neu eingerichtete App: nichts zeigen, nur merken
  if (!hasProfiles) { markSeen(); return null; }
  // Alle verpassten Updates zusammenfassen (neueste zuerst), höchstens 4 Zeilen
  const idx = RELEASES.findIndex((r) => r.id === seen);
  const missed = idx < 0 ? RELEASES : RELEASES.slice(0, idx);
  const all = missed.flatMap((r) => r.highlights);
  return {
    id: LATEST.id, date: LATEST.date,
    highlights: all.slice(0, 4),
    minor: missed.some((r) => r.minor) || all.length > 4,
  };
}

export function markSeen() { try { localStorage.setItem(KEY, LATEST.id); } catch { /* egal */ } }
