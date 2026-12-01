import { useState } from 'react';
import { backupDue, saveBackupFile, snoozeBackup } from '../domain/backup';
import { useApp } from './state';

/** Wöchentliche Erinnerung auf dem Start-Bildschirm: Sicherung in Dateien/iCloud. */
export function BackupReminder() {
  const { profile, toast } = useApp();
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  if (hidden || !backupDue(profile)) return null;
  const days = profile.lastExportAt ? Math.floor((Date.now() - profile.lastExportAt) / 86400_000) : undefined;
  const save = async () => {
    setBusy(true);
    try { if (await saveBackupFile(profile.id)) { toast('✅ Sicherung gespeichert'); setHidden(true); } }
    catch (e) { toast('Sicherung fehlgeschlagen: ' + (e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card flex flex-col gap-3 border border-amber-500/40 sm:flex-row sm:items-center" aria-label="Backup-Erinnerung">
      <div className="flex-1">
        <b>💾 Zeit für eine Sicherung</b>
        <p className="muted text-sm">{days == null ? 'Du hast deinen Lernstand noch nie außerhalb der App gesichert.' : `Letzte Sicherung vor ${days} Tagen.`} Speichere ihn in „Dateien“ oder iCloud – so geht nichts verloren, auch bei Handywechsel.</p>
      </div>
      <div className="flex gap-2">
        <button className="btn-ghost flex-1" onClick={() => { snoozeBackup(profile.id); setHidden(true); }}>Später</button>
        <button className="btn-primary flex-1" disabled={busy} onClick={save}>{busy ? '⏳ …' : '📤 Jetzt sichern'}</button>
      </div>
    </section>
  );
}
