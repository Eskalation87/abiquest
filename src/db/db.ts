import Dexie, { type Table } from 'dexie';
import type {
  AchievementRow, AIConfig, Card, Chat, Exam, Material, Note, PlanItem, Profile, Review,
  Session, Snapshot, Subject, Topic, XpEvent,
} from './types';

export class AbiquestDB extends Dexie {
  profiles!: Table<Profile, string>;
  subjects!: Table<Subject, string>;
  topics!: Table<Topic, string>;
  cards!: Table<Card, string>;
  reviews!: Table<Review, string>;
  materials!: Table<Material, string>;
  chats!: Table<Chat, string>;
  exams!: Table<Exam, string>;
  xpEvents!: Table<XpEvent, string>;
  sessions!: Table<Session, string>;
  achievements!: Table<AchievementRow, [string, string]>;
  plans!: Table<PlanItem, string>;
  snapshots!: Table<Snapshot, string>;
  aiConfig!: Table<AIConfig, string>;
  notes!: Table<Note, string>;

  constructor(name = 'abiquest') {
    super(name);
    this.version(1).stores({
      profiles: 'id',
      subjects: 'id, profileId',
      topics: 'id, profileId, subjectId',
      cards: 'id, profileId, subjectId, due, [profileId+due]',
      reviews: 'id, profileId, cardId, at, [profileId+at]',
      materials: 'id, profileId, subjectId',
      chats: 'id, profileId, updatedAt',
      exams: 'id, profileId, subjectId',
      xpEvents: 'id, profileId, at, kind, [profileId+at]',
      sessions: 'id, profileId, start',
      achievements: '[profileId+key], profileId',
      plans: 'id, profileId, date',
      snapshots: 'id, profileId, at',
      aiConfig: 'id',
    });
    // v2: Lernzettel, Zusammenfassungen, Quiz, Übungsaufgaben (bestehende Daten bleiben unverändert)
    this.version(2).stores({ notes: 'id, profileId, subjectId, topicId' });
  }
}

export const db = new AbiquestDB();

/** Tabellen, die pro Profil getrennt sind (alles außer profiles/aiConfig). */
export const PROFILE_TABLES = [
  'subjects', 'topics', 'cards', 'reviews', 'materials', 'chats', 'exams',
  'xpEvents', 'sessions', 'achievements', 'plans', 'notes',
] as const;
export type ProfileTable = (typeof PROFILE_TABLES)[number];

export const uid = (): string =>
  (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

export const todayISO = (d = new Date()) => {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
};
export const dayStart = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
