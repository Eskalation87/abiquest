import type { Profile, Subject } from '../db/types';

/** Prüfungstermin eines Fachs: eigener Termin, sonst gemeinsamer schriftlicher/mündlicher Termin des Profils. */
export const examDateOf = (s: Pick<Subject, 'examDate' | 'written'>, p?: Pick<Profile, 'writtenExamDate' | 'oralExamDate'>) =>
  s.examDate || (s.written ? p?.writtenExamDate : p?.oralExamDate) || undefined;
