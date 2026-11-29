import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { newCardState, parseCardLines, schedule } from './srs';
import { allowedToday, computeStreak, levelFromXp, reviewXp } from './xp';
import { createProfile } from './profiles';
import { addCards, awardXp, finishExam, gradeCard, logFocus, markTopicUnderstood } from './actions';
import { exportProfile, importProfile, takeSnapshot, restoreSnapshot } from './backup';
import { buildPlan } from './planner';
import { buildReport } from './report';
import { toHandoffPrompt, ask, HandoffRequired } from '../ai/providers';
import { parsePercent } from '../ai/prompts';

const DAY = 86_400_000;
beforeEach(async () => { await db.delete(); await db.open(); });

describe('Spaced Repetition', () => {
  it('plant Intervalle steigend und setzt bei Fehler zurück', () => {
    let c = { ...newCardState(0) };
    c = { ...c, ...schedule(c, 2, 0) }; expect(c.interval).toBe(1);
    c = { ...c, ...schedule(c, 2, 0) }; expect(c.interval).toBe(6);
    c = { ...c, ...schedule(c, 2, 0) }; expect(c.interval).toBeGreaterThan(12);
    const f = schedule(c, 0, 0); expect(f.interval).toBe(0); expect(f.lapses).toBe(1); expect(f.ease).toBeLessThan(c.ease);
  });
  it('parst Zeilen und JSON', () => {
    expect(parseCardLines('A | B\nC;D\n- E\tF')).toEqual([{ front: 'A', back: 'B' }, { front: 'C', back: 'D' }, { front: 'E', back: 'F' }]);
    expect(parseCardLines('Hier: [{"front":"X","back":"Y"}] fertig')).toEqual([{ front: 'X', back: 'Y' }]);
  });
});

describe('XP & Serie', () => {
  it('Level-Berechnung', () => { expect(levelFromXp(0).level).toBe(1); expect(levelFromXp(115).level).toBe(2); expect(levelFromXp(114).level).toBe(1); });
  it('nicht fällige Karten geben keine XP', () => { expect(reviewXp(false, 3)).toBe(0); expect(reviewXp(true, 3)).toBe(3); });
  it('Tageslimit für Fokus', () => {
    const now = Date.now();
    const ev = Array.from({ length: 8 }, (_, i) => ({ id: String(i), profileId: 'p', at: now, kind: 'focus' as const, amount: 15 }));
    expect(allowedToday(ev, 'focus', now)).toBe(false);
    expect(allowedToday(ev.slice(0, 7), 'focus', now)).toBe(true);
  });
  it('ein verpasster Tag zerstört die Serie nicht (Freeze)', () => {
    const now = new Date(2027, 2, 20, 12).getTime();
    const days = [5, 4, 3, 1, 0].map((d) => now - d * DAY); // Tag -2 verpasst
    expect(computeStreak(days, now).streak).toBe(5);
    const gap2 = [6, 5, 2, 1, 0].map((d) => now - d * DAY); // 2 Tage verpasst, nur 1 Freeze
    expect(computeStreak(gap2, now).streak).toBe(3);
    expect(computeStreak([now - DAY], now).streak).toBe(1); // heute noch nicht gelernt
  });
});

describe('Profile & Trennung', () => {
  it('legt WfW-Profil mit offizieller Struktur an', async () => {
    const p = await createProfile({ name: 'Martin', type: 'wfw', color: '#000', courseStart: '2027-03-01' });
    const subs = await db.subjects.where('profileId').equals(p.id).toArray();
    expect(subs.filter((s) => s.part === 'WBQ')).toHaveLength(4);
    expect(subs.filter((s) => s.part === 'HSQ')).toHaveLength(5);
    expect(subs.find((s) => s.name === 'Logistik')).toBeTruthy();
  });
  it('Karten sind profilgetrennt, fremde Karten nicht bewertbar', async () => {
    const a = await createProfile({ name: 'A', type: 'wfw', color: '#000' });
    const b = await createProfile({ name: 'B', type: 'abitur', color: '#000' });
    const sid = (await db.subjects.where('profileId').equals(a.id).first())!.id;
    await addCards(a.id, sid, [{ front: 'q', back: 'a' }]);
    expect(await db.cards.where('profileId').equals(b.id).count()).toBe(0);
    const card = (await db.cards.where('profileId').equals(a.id).first())!;
    await expect(gradeCard(b.id, card, 2)).rejects.toThrow();
  });
});

describe('Anti-Farming', () => {
  it('Thema „verstanden“ erst nach 5 guten Karten, XP nur einmal', async () => {
    const p = await createProfile({ name: 'A', type: 'wfw', color: '#000' });
    const t = (await db.topics.where('profileId').equals(p.id).first())!;
    expect((await markTopicUnderstood(p.id, t.id)).ok).toBe(false);
    await addCards(p.id, t.subjectId, Array.from({ length: 5 }, (_, i) => ({ front: 'f' + i, back: 'b' })), t.id);
    for (const c of await db.cards.where('profileId').equals(p.id).toArray()) await gradeCard(p.id, c, 2);
    expect((await markTopicUnderstood(p.id, t.id)).ok).toBe(true);
    await markTopicUnderstood(p.id, t.id);
    expect(await db.xpEvents.where('profileId').equals(p.id).filter((e) => e.kind === 'topic').count()).toBe(1);
  });
  it('Karte zweimal am Tag: zweite Bewertung gibt 0 XP', async () => {
    const p = await createProfile({ name: 'A', type: 'wfw', color: '#000' });
    const sid = (await db.subjects.where('profileId').equals(p.id).first())!.id;
    await addCards(p.id, sid, [{ front: 'q', back: 'a' }]);
    const c = (await db.cards.where('profileId').equals(p.id).first())!;
    await gradeCard(p.id, c, 2); await gradeCard(p.id, c, 2);
    const rev = await db.xpEvents.where('profileId').equals(p.id).filter((e) => e.kind === 'review').toArray();
    expect(rev.reduce((s, e) => s + e.amount, 0)).toBe(3);
  });
  it('Prüfung zu früh abgegeben gibt keine XP', async () => {
    const p = await createProfile({ name: 'A', type: 'wfw', color: '#000' });
    const sid = (await db.subjects.where('profileId').equals(p.id).first())!.id;
    await db.exams.add({ id: 'e1', profileId: p.id, subjectId: sid, mode: 'schriftlich', task: 't', answer: '', plannedMin: 90, startedAt: Date.now() });
    expect(await finishExam(p.id, 'e1', { answer: 'x' })).toBe(0);
    await db.exams.add({ id: 'e2', profileId: p.id, subjectId: sid, mode: 'schriftlich', task: 't', answer: '', plannedMin: 90, startedAt: Date.now() - 50 * 60000 });
    expect(await finishExam(p.id, 'e2', { answer: 'x' })).toBe(100);
  });
  it('Fokus: 30 Min. = 30 XP, max. 8 Blöcke pro Tag', async () => {
    const p = await createProfile({ name: 'A', type: 'abitur', color: '#000' });
    expect(await logFocus(p.id, 30)).toBe(30);
    expect(await logFocus(p.id, 200)).toBe(90); // nur noch 6 Blöcke
  });
});

describe('Backup', () => {
  it('Export → Import als Kopie und Snapshot-Wiederherstellung', async () => {
    const p = await createProfile({ name: 'A', type: 'wfw', color: '#000' });
    const sid = (await db.subjects.where('profileId').equals(p.id).first())!.id;
    await addCards(p.id, sid, [{ front: 'q', back: 'a' }]);
    await awardXp(p.id, 'exam', 100, 'x', 'test');
    const b = await exportProfile(p.id, { includeFiles: false });
    const json = JSON.parse(JSON.stringify(b));
    const copyId = await importProfile(json, 'copy');
    expect(copyId).not.toBe(p.id);
    expect(await db.cards.where('profileId').equals(copyId).count()).toBe(1);
    expect(await db.subjects.where('profileId').equals(copyId).count()).toBe(10);

    await takeSnapshot(p.id, 'test');
    await db.cards.where('profileId').equals(p.id).delete();
    const snap = (await db.snapshots.where('profileId').equals(p.id).first())!;
    await restoreSnapshot(snap.id);
    expect(await db.cards.where('profileId').equals(p.id).count()).toBe(1);
  });
  it('Lernstandsbericht enthält Bereiche', async () => {
    const p = await createProfile({ name: 'Martin', type: 'wfw', color: '#000', courseStart: '2027-03-01' });
    const r = await buildReport(p.id);
    expect(r).toContain('Wirtschaftsfachwirt'); expect(r).toContain('Logistik');
  });
});

describe('Planung & KI', () => {
  it('Rückwärtsplanung: Fach mit naher Prüfung kommt häufiger', async () => {
    const p = await createProfile({ name: 'L', type: 'abitur', color: '#000' });
    const subs = [
      { id: 'm', profileId: p.id, name: 'Mathe', written: true, oral: false, examDate: '2027-04-20', order: 0 },
      { id: 'd', profileId: p.id, name: 'Deutsch', written: true, oral: false, examDate: '2027-06-20', order: 1 },
    ];
    const plan = buildPlan(p, subs, [], [], { from: '2027-04-01', horizon: 14, perDay: 1 });
    const m = plan.filter((x) => x.subjectId === 'm').length, d = plan.filter((x) => x.subjectId === 'd').length;
    expect(m).toBeGreaterThan(d);
  });
  it('ohne API → Übergabe mit vollständigem Kontext', async () => {
    const msgs = [{ role: 'system' as const, content: 'SYS' }, { role: 'user' as const, content: 'Frage?' }];
    expect(toHandoffPrompt(msgs)).toContain('SYS');
    await expect(ask({ messages: msgs })).rejects.toBeInstanceOf(HandoffRequired);
  });
  it('liest Prozent aus Korrektur', () => { expect(parsePercent('... GESAMT: 68 % ...')).toBe(68); });
});

import { validateHHExtern } from './curriculum';
import { seedHHExtern } from './profiles';
import { examDateOf } from './dates';

describe('Abitur Externenprüfung Hamburg', () => {
  it('legt 8 Fächer an, Deutsch + Mathe schriftlich, Niveau offen', async () => {
    const p = await createProfile({ name: 'L', type: 'abitur', color: '#000', abiTrack: 'extern-hh', school: 'ILS' });
    const subs = await db.subjects.where('profileId').equals(p.id).toArray();
    expect(subs).toHaveLength(8);
    expect(subs.filter((s) => s.written).map((s) => s.name).sort()).toEqual(['Deutsch', 'Mathematik']);
    expect(subs.every((s) => !s.level)).toBe(true);
    expect(await seedHHExtern(p.id)).toBe(0); // keine Duplikate
  });
  it('Validierung erkennt fehlende Sprache und eA', () => {
    const base = ['Deutsch', 'Mathematik', 'Englisch', 'Biologie', 'Spanisch', 'Geschichte', 'PGW', 'Chemie'];
    const subs = base.map((name, i) => ({ name, written: i < 4, oral: i >= 4, level: '' }));
    expect(validateHHExtern(subs).some((x) => x.includes('eA'))).toBe(true);
    subs[0].level = 'eA'; subs[2].level = 'eA';
    expect(validateHHExtern(subs)).toEqual([]);
    subs[2].written = false; subs[2].oral = true; subs[4].written = true; subs[4].oral = false; // Spanisch statt Englisch schriftlich
    subs[4].level = 'eA'; subs[2].level = '';
    expect(validateHHExtern(subs)).toEqual([]);
    subs[4].written = false; subs[4].oral = true; subs[6].written = true; subs[6].oral = false; subs[4].level = ''; subs[6].level = 'eA';
    expect(validateHHExtern(subs)).toContain('Eine Fremdsprache muss schriftlich geprüft werden.');
  });
  it('gemeinsamer Termin gilt, eigener Termin überschreibt, leer bleibt offen', () => {
    const p = { writtenExamDate: '2028-04-10', oralExamDate: undefined };
    expect(examDateOf({ written: true }, p)).toBe('2028-04-10');
    expect(examDateOf({ written: false }, p)).toBeUndefined();
    expect(examDateOf({ written: true, examDate: '2028-05-01' }, p)).toBe('2028-05-01');
  });
});
