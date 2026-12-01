export type ProfileType = 'wfw' | 'abitur';

export interface Profile {
  id: string;
  name: string;
  type: ProfileType;
  color: string;
  pinHash?: string;
  pinSalt?: string;
  createdAt: number;
  /** Zeitpunkt der letzten Sicherung außerhalb der App (Datei/iCloud) */
  lastExportAt?: number;
  settings: { dailyGoalMin: number; theme: 'dark' | 'light' | 'system'; /** Katzenlaute von Prof. Dr. Keet (Standard: an) */ catSounds?: boolean };
  /** WfW: Weiterbildungsbeginn; Abitur: Bundesland */
  courseStart?: string;
  state?: string;
  /** Abitur: Prüfungsweg und gemeinsame Termine (jederzeit änderbar, optional) */
  abiTrack?: 'schule' | 'extern-hh';
  school?: string;
  writtenExamDate?: string;
  oralExamDate?: string;
}

export interface Subject {
  id: string;
  profileId: string;
  name: string;
  part?: string; // z. B. "WBQ", "HSQ", "Prüfungsfach 1"
  written: boolean;
  oral: boolean;
  level?: 'eA' | 'gA' | '';
  examDate?: string; // ISO-Datum
  examMinutes?: number;
  order: number;
}

export type TopicStatus = 'neu' | 'in Arbeit' | 'verstanden';
export interface Topic {
  id: string;
  profileId: string;
  subjectId: string;
  name: string;
  status: TopicStatus;
}

export interface Card {
  id: string;
  profileId: string;
  subjectId: string;
  topicId?: string;
  front: string;
  back: string;
  createdAt: number;
  // SRS
  ease: number;
  interval: number; // Tage
  reps: number;
  lapses: number;
  due: number; // ms
  lastGrade?: number;
  /** Herkunft der Karte, z. B. „Skript KLR, S. 7“ */
  source?: string;
  materialId?: string;
}

export interface Review {
  id: string;
  profileId: string;
  cardId: string;
  subjectId: string;
  at: number;
  grade: 0 | 1 | 2 | 3; // nochmal, schwer, gut, leicht
  wasDue: boolean;
}

export interface Material {
  id: string;
  profileId: string;
  subjectId?: string;
  name: string;
  mime: string;
  size: number;
  blob: Blob;
  text?: string;
  textSource?: 'datei' | 'pdf' | 'ocr' | 'manuell';
  needsOcr?: boolean;
  /** Abschnitte (studySections), aus denen schon Karten erzeugt wurden */
  cardSections?: number[];
  /** Kapitel aus dem Inhaltsverzeichnis (PDF-Seiten) und zugehörige Themen */
  chapters?: { num: string; title: string; from: number; to: number; topicId?: string }[];
  /** Inhaltsverzeichnis/Zuordnung wurde schon ausgewertet */
  analyzed?: boolean;
  /** Fach wurde automatisch erkannt (zur Anzeige) */
  autoSubject?: boolean;
  addedAt: number;
}

export interface ChatMessage { role: 'user' | 'assistant' | 'system'; content: string; at: number; provider?: string; sources?: string[] }
export interface Chat {
  id: string;
  profileId: string;
  subjectId?: string;
  /** '' = alle Unterlagen des Fachs, 'none' = ohne Unterlagen, sonst ein Dokument */
  materialScope?: string;
  title: string;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface Exam {
  id: string;
  profileId: string;
  subjectId: string;
  mode: 'schriftlich' | 'mündlich';
  task: string;
  /** Auszüge aus den Unterlagen, auf denen die Aufgabe beruht */
  sources?: string;
  sourceNames?: string[];
  answer: string;
  feedback?: string;
  points?: number; // 0-100
  plannedMin: number;
  startedAt: number;
  finishedAt?: number;
}

export type XpKind = 'focus' | 'unit' | 'topic' | 'test' | 'exam' | 'review' | 'achievement';
export interface XpEvent {
  id: string;
  profileId: string;
  at: number;
  kind: XpKind;
  amount: number;
  ref?: string;
  note?: string;
}

export interface Session { id: string; profileId: string; start: number; minutes: number; subjectId?: string }

export interface AchievementRow { profileId: string; key: string; at: number }

export interface PlanItem {
  id: string;
  profileId: string;
  date: string; // YYYY-MM-DD
  subjectId?: string;
  title: string;
  kind: 'lernen' | 'wiederholen' | 'simulation' | 'vorbereitung';
  done: boolean;
}

export interface Snapshot { id: string; profileId: string; at: number; reason: string; data: string }

export interface AIConfig {
  id: 'main';
  mode: 'auto' | 'manual' | 'free' | 'external';
  proxyUrl: string;
  ollamaUrl: string;
  selectedProvider: string; // provider id
  selectedModel: string;
  taskModels: Partial<Record<AITask, string>>; // "providerId::model"
  externalTarget: 'chatgpt' | 'claude' | 'gemini';
  /** Optional: Gemini-Schlüssel, nur auf diesem Gerät gespeichert (direkter Aufruf ohne Proxy). */
  geminiKey?: string;
  /** Zuletzt funktionierendes Gemini-Modell – wird zuerst gefragt. */
  geminiModel?: string;
  /** Modelle, die für diesen Schlüssel dauerhaft nicht verfügbar sind. */
  geminiBlocked?: string[];
  /** Weitere API-Schlüssel – verschlüsselt gespeichert („enc:…", siehe ai/secrets.ts) */
  anthropicKey?: string;
  openaiKey?: string;
  compatKey?: string;
  /** OpenAI-kompatibler Anbieter, z. B. https://openrouter.ai/api/v1 */
  compatBaseUrl?: string;
  compatModel?: string;
  /** Zugangs-Token für den eigenen Proxy (Cloudflare-Worker), verschlüsselt */
  proxyToken?: string;
  /** Eigene Preise in € je 1 Mio. Tokens (Eingabe/Ausgabe) je Anbieter – für die Kostenanzeige */
  prices?: Record<string, { in: number; out: number }>;
  usage: UsageEntry[];
}
export type AITask = 'explain' | 'quiz' | 'grade' | 'cards';
export interface UsageEntry { at: number; provider: string; model: string; ok: boolean; inTok?: number; outTok?: number; error?: string }

/** Gespeicherter Lernstoff: Lernzettel, Zusammenfassung, Quiz oder Übungsaufgaben (aus den Unterlagen erzeugt). */
export type NoteKind = 'lernzettel' | 'zusammenfassung' | 'quiz' | 'aufgaben';
export interface QuizQuestion { frage: string; optionen: string[]; richtig: number; erklaerung?: string; seite?: string }
export interface PracticeTask { aufgabe: string; afb?: string; punkte?: number; loesung: string }
export interface Note {
  id: string;
  profileId: string;
  subjectId: string;
  topicId?: string;
  materialId?: string;
  kind: NoteKind;
  title: string;
  /** Markdown für Lernzettel/Zusammenfassung */
  content?: string;
  quiz?: QuizQuestion[];
  tasks?: PracticeTask[];
  /** Ergebnisse der Quiz-Durchläufe (für Schwächen-Analyse) */
  results?: { at: number; correct: number; total: number; wrong: number[] }[];
  /** Quellenangabe, z. B. „BIOQ01.pdf, S. 9–12" */
  source?: string;
  createdAt: number;
}
