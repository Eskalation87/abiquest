import { db, PROFILE_TABLES, uid } from '../db/db';
import type { Material, Profile } from '../db/types';

export const BACKUP_FORMAT = 'abiquest-backup';
export const BACKUP_VERSION = 1;

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(b); });
const dataUrlToBlob = async (u: string) => (await fetch(u)).blob();

export interface ProfileBackup {
  format: typeof BACKUP_FORMAT; version: number; exportedAt: string;
  profile: Profile; tables: Record<string, unknown[]>;
}

/** Exportiert genau ein Profil inklusive aller zugehörigen Daten. */
export async function exportProfile(profileId: string, opts: { includeFiles?: boolean } = {}): Promise<ProfileBackup> {
  const profile = await db.profiles.get(profileId);
  if (!profile) throw new Error('Profil nicht gefunden');
  const tables: Record<string, unknown[]> = {};
  for (const t of PROFILE_TABLES) {
    const rows = await db.table(t).where('profileId').equals(profileId).toArray();
    if (t === 'materials') {
      tables[t] = await Promise.all((rows as Material[]).map(async (m) => {
        const { blob, ...rest } = m;
        return opts.includeFiles !== false && blob && typeof FileReader !== 'undefined'
          ? { ...rest, blobData: await blobToDataUrl(blob) } : rest;
      }));
    } else tables[t] = rows;
  }
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), profile, tables };
}

export function validateBackup(x: unknown): x is ProfileBackup {
  const b = x as ProfileBackup;
  return !!b && b.format === BACKUP_FORMAT && typeof b.version === 'number' && !!b.profile?.id && typeof b.tables === 'object';
}

/**
 * Importiert ein Profil-Backup. mode "replace" ersetzt das gleichnamige Profil (gleiche ID),
 * "copy" legt eine neue Kopie mit neuer ID an.
 */
export async function importProfile(b: ProfileBackup, mode: 'replace' | 'copy' = 'replace') {
  if (!validateBackup(b)) throw new Error('Keine gültige ABIQUEST-Sicherung');
  const newId = mode === 'copy' ? uid() : b.profile.id;
  const allTables = [db.profiles, ...PROFILE_TABLES.map((t) => db.table(t))];
  await db.transaction('rw', allTables, async () => {
    if (mode === 'replace') await wipeProfileData(newId);
    await db.profiles.put({ ...b.profile, id: newId, name: mode === 'copy' ? b.profile.name + ' (Kopie)' : b.profile.name });
    for (const t of PROFILE_TABLES) {
      const rows = (b.tables[t] ?? []) as Record<string, unknown>[];
      const fixed = [];
      for (const r of rows) {
        const row: Record<string, unknown> = { ...r, profileId: newId };
        if (mode === 'copy' && t !== 'achievements') row.id = uid();
        if (t === 'materials') {
          if (typeof row.blobData === 'string') row.blob = await dataUrlToBlob(row.blobData as string);
          else row.blob = row.blob ?? new Blob([String(row.text ?? '')], { type: 'text/plain' });
          delete row.blobData;
        }
        fixed.push(row);
      }
      if (fixed.length) await db.table(t).bulkPut(fixed);
    }
  });
  return newId;
}

async function wipeProfileData(profileId: string) {
  for (const t of PROFILE_TABLES) await db.table(t).where('profileId').equals(profileId).delete();
}

export async function deleteProfile(profileId: string) {
  await db.transaction('rw', [db.profiles, db.snapshots, ...PROFILE_TABLES.map((t) => db.table(t))], async () => {
    await wipeProfileData(profileId);
    await db.snapshots.where('profileId').equals(profileId).delete();
    await db.profiles.delete(profileId);
  });
}

/** Automatischer Versionsstand (ohne Dateiinhalte). Behält die letzten 10. */
export async function takeSnapshot(profileId: string, reason: string) {
  const data = await exportProfile(profileId, { includeFiles: false });
  await db.snapshots.add({ id: uid(), profileId, at: Date.now(), reason, data: JSON.stringify(data) });
  const all = await db.snapshots.where('profileId').equals(profileId).sortBy('at');
  if (all.length > 10) await db.snapshots.bulkDelete(all.slice(0, all.length - 10).map((s) => s.id));
}

export async function restoreSnapshot(snapshotId: string) {
  const s = await db.snapshots.get(snapshotId);
  if (!s) throw new Error('Version nicht gefunden');
  const b = JSON.parse(s.data) as ProfileBackup;
  // Dateien bleiben erhalten: vorhandene Materialien mit Blob übernehmen
  const existing = await db.materials.where('profileId').equals(s.profileId).toArray();
  await takeSnapshot(s.profileId, 'Vor Wiederherstellung');
  await importProfile(b, 'replace');
  const restoredIds = new Set(((b.tables.materials ?? []) as Material[]).map((m) => m.id));
  for (const m of existing) if (restoredIds.has(m.id)) await db.materials.put(m);
}

/** Tägliche Auto-Sicherung beim Öffnen des Profils. */
export async function autoSnapshotIfNeeded(profileId: string) {
  const last = await db.snapshots.where('profileId').equals(profileId).reverse().sortBy('at');
  if (!last.length || Date.now() - last[0].at > 20 * 3600_000) await takeSnapshot(profileId, 'Automatisch (täglich)');
}

export function downloadJson(obj: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Tage bis zur Backup-Erinnerung. */
export const BACKUP_REMIND_DAYS = 7;
const SNOOZE_KEY = (pid: string) => `aq-backup-snooze-${pid}`;

/**
 * Soll an eine Sicherung erinnert werden? Neue Profile erst nach 2 Tagen, danach
 * alle 7 Tage; „Später" verschiebt um 2 Tage.
 */
export function backupDue(p: { id: string; createdAt: number; lastExportAt?: number }, now = Date.now()) {
  const day = 86400_000;
  try { if (Number(localStorage.getItem(SNOOZE_KEY(p.id)) ?? 0) > now) return false; } catch { /* ignorieren */ }
  if (!p.lastExportAt) return now - p.createdAt > 2 * day;
  return now - p.lastExportAt > BACKUP_REMIND_DAYS * day;
}
export const snoozeBackup = (pid: string, days = 2) => { try { localStorage.setItem(SNOOZE_KEY(pid), String(Date.now() + days * 86400_000)); } catch { /* ignorieren */ } };

/**
 * Sicherung als Datei weitergeben: auf dem iPhone über das Teilen-Menü
 * („In Dateien sichern" → iCloud Drive), sonst als Download.
 * Gibt true zurück, wenn gesichert wurde (Abbruch im Teilen-Menü → false).
 */
export async function saveBackupFile(profileId: string, opts: { includeFiles?: boolean } = {}) {
  const data = await exportProfile(profileId, opts);
  const name = `abiquest-${data.profile.name}-${new Date().toISOString().slice(0, 10)}${opts.includeFiles === false ? '-klein' : ''}.json`;
  const json = JSON.stringify(data);
  const file = new File([json], name, { type: 'application/json' });
  let done = false;
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'ABIQUEST-Sicherung' }); done = true; }
    catch (e) { if ((e as Error).name === 'AbortError') return false; }
  }
  if (!done) downloadJson(data, name);
  await db.profiles.update(profileId, { lastExportAt: Date.now() });
  return true;
}

/** Status für die Anzeige: dauerhafter Speicher und belegter Platz. */
export async function storageStatus() {
  const persisted = (await navigator.storage?.persisted?.().catch(() => undefined)) ?? undefined;
  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  return { persisted, usedMB: est?.usage ? est.usage / 1048576 : undefined };
}
