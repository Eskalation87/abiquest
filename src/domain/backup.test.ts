import { describe, expect, it } from 'vitest';
import { backupDue } from './backup';

const day = 86400_000;
const now = Date.UTC(2026, 11, 1);

describe('Backup-Erinnerung', () => {
  it('nicht bei ganz neuen Profilen, danach wenn noch nie gesichert', () => {
    expect(backupDue({ id: 'a', createdAt: now - day }, now)).toBe(false);
    expect(backupDue({ id: 'a', createdAt: now - 3 * day }, now)).toBe(true);
  });
  it('alle 7 Tage nach der letzten Sicherung', () => {
    expect(backupDue({ id: 'a', createdAt: now - 30 * day, lastExportAt: now - 6 * day }, now)).toBe(false);
    expect(backupDue({ id: 'a', createdAt: now - 30 * day, lastExportAt: now - 8 * day }, now)).toBe(true);
  });
});
