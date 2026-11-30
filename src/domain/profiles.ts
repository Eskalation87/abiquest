import { db, uid } from '../db/db';
import type { Profile, ProfileType } from '../db/types';
import { DEFAULT_MINUTES, ILS_PRESET_SUBJECTS, ILS_PRESET_WRITTEN, WFW_SUBJECTS } from './curriculum';
import { markSeen } from '../changelog';

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(pin: string, salt: string = uid()) {
  // 10.000 Runden, damit kurze PINs nicht trivial durchprobiert werden
  let h = salt + pin;
  for (let i = 0; i < 10_000; i++) h = await sha256(h + salt);
  return { pinHash: h, pinSalt: salt };
}

export async function verifyPin(p: Profile, pin: string) {
  if (!p.pinHash || !p.pinSalt) return true;
  const { pinHash } = await hashPin(pin, p.pinSalt);
  return pinHash === p.pinHash;
}

export async function createProfile(input: { name: string; type: ProfileType; color: string; pin?: string; courseStart?: string; state?: string; abiTrack?: Profile['abiTrack']; school?: string; subjects?: string[] }) {
  // Allererstes Profil = neue Einrichtung: kein „Neu in ABIQUEST"-Fenster zeigen
  if ((await db.profiles.count()) === 0) markSeen();
  const id = uid();
  const p: Profile = {
    id, name: input.name.trim(), type: input.type, color: input.color, createdAt: Date.now(),
    settings: { dailyGoalMin: 45, theme: 'dark' }, courseStart: input.courseStart, state: input.state,
    abiTrack: input.abiTrack, school: input.school,
  };
  if (input.pin) Object.assign(p, await hashPin(input.pin));
  await db.transaction('rw', db.profiles, db.subjects, db.topics, async () => {
    await db.profiles.add(p);
    if (input.type === 'wfw') {
      let order = 0;
      for (const s of WFW_SUBJECTS) {
        const sid = uid();
        await db.subjects.add({ id: sid, profileId: id, name: s.name, part: s.part, written: s.written, oral: s.oral, examMinutes: s.part.startsWith('HSQ') && s.written ? 240 : undefined, order: order++ });
        await db.topics.bulkAdd(s.topics.map((t) => ({ id: uid(), profileId: id, subjectId: sid, name: t, status: 'neu' as const })));
      }
    }
  });
  if (input.type === 'abitur' && input.abiTrack === 'extern-hh') await seedHHExtern(id, input.subjects ?? ILS_PRESET_SUBJECTS);
  return p;
}

/** Legt fehlende Fächer der Hamburger Externenprüfung an (vorhandene gleichnamige bleiben unverändert). */
export async function seedHHExtern(profileId: string, names: string[] = ILS_PRESET_SUBJECTS) {
  const existing = await db.subjects.where('profileId').equals(profileId).toArray();
  const have = new Set(existing.map((s) => s.name.toLowerCase()));
  let order = existing.length;
  const add = names.filter((n) => !have.has(n.toLowerCase())).map((name) => {
    const written = ILS_PRESET_WRITTEN.includes(name);
    return { id: uid(), profileId, name, part: written ? 'schriftlich' : 'mündlich', written, oral: !written, level: '' as const,
      examMinutes: written ? DEFAULT_MINUTES.gA : DEFAULT_MINUTES.oral, order: order++ };
  });
  if (add.length) await db.subjects.bulkAdd(add);
  return add.length;
}
