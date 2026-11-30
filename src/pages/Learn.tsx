import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db/db';
import type { Subject, TopicStatus } from '../db/types';
import { markTopicUnderstood } from '../domain/actions';
import { ABI_SUBJECT_SUGGESTIONS, AFB, DEFAULT_MINUTES, HH_EXTERN_INFO, validateHHExtern, WFW_EXAM_INFO } from '../domain/curriculum';
import { examDateOf } from '../domain/dates';
import { seedHHExtern } from '../domain/profiles';
import type { Profile } from '../db/types';
import { Bar, Empty, fmtDate, Modal } from '../ui/kit';
import { useApp } from '../ui/state';
import { TopicStudy } from '../ui/StudyTools';

export default function Learn() {
  const { profile, arg } = useApp();
  const pid = profile.id;
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const topics = useLiveQuery(() => db.topics.where('profileId').equals(pid).toArray(), [pid]);
  const cards = useLiveQuery(() => db.cards.where('profileId').equals(pid).toArray(), [pid]);
  // arg: „Fach-ID" oder „Fach-ID:Themen-ID" (öffnet das Thema direkt)
  const [sel, setSel] = useState<string | undefined>(arg?.split(':')[0]);
  const focusTopic = arg?.split(':')[1];
  useEffect(() => { if (arg) setSel(arg.split(':')[0]); }, [arg]);
  const [edit, setEdit] = useState<Partial<Subject> | null>(null);
  const subject = subjects?.find((s) => s.id === sel);

  const saveSubject = async () => {
    if (!edit?.name?.trim()) return;
    if (edit.id) await db.subjects.update(edit.id, edit);
    else await db.subjects.add({ id: uid(), profileId: pid, name: edit.name.trim(), part: edit.part ?? '', written: edit.written ?? true, oral: edit.oral ?? false, level: edit.level ?? '', examDate: edit.examDate, examMinutes: edit.examMinutes, order: subjects?.length ?? 0 });
    setEdit(null);
  };

  if (subject) return <SubjectDetail key={subject.id + (focusTopic ?? '')} subject={subject} focusTopic={focusTopic} onBack={() => setSel(undefined)} onEdit={() => setEdit(subject)} edit={edit} setEdit={setEdit} save={saveSubject} />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between"><h1 className="h1">Lernbereich</h1><button className="btn-primary" onClick={() => setEdit({ written: true, oral: false })}>＋ Fach</button></div>
      {profile.type === 'wfw' ? (
        <div className="card space-y-1 text-sm"><b>Prüfungsaufbau (VO vom 26.08.2008)</b><p className="muted">{WFW_EXAM_INFO.wbq}</p><p className="muted">{WFW_EXAM_INFO.hsq}</p><p className="muted">{WFW_EXAM_INFO.pass}</p></div>
      ) : <AbiSetup profile={profile} subjects={subjects ?? []} />}
      {!subjects?.length ? <Empty icon="📚" text="Lege deine Prüfungsfächer an."><button className="btn-primary" onClick={() => setEdit({ written: true })}>Fach anlegen</button></Empty> : (
        ['WBQ', 'HSQ', 'HSQ mündlich', ''].map((part) => {
          const list = subjects.filter((s) => (profile.type === 'wfw' ? (s.part ?? '') === part : part === ''));
          if (!list.length) return null;
          return (
            <section key={part} className="space-y-2">
              {profile.type === 'wfw' && <h2 className="label">{part === 'WBQ' ? 'Teil 1 · Wirtschaftsbezogene Qualifikationen' : part === 'HSQ' ? 'Teil 2 · Handlungsspezifische Qualifikationen' : part === 'HSQ mündlich' ? 'Teil 2 · Mündlich' : 'Weitere'}</h2>}
              {list.map((s) => {
                const st = topics?.filter((t) => t.subjectId === s.id) ?? [];
                const sc = cards?.filter((c) => c.subjectId === s.id) ?? [];
                const d = st.filter((t) => t.status === 'verstanden').length;
                return (
                  <button key={s.id} onClick={() => setSel(s.id)} className="card w-full min-w-0 text-left hover:ring-2 hover:ring-violet-500">
                    <div className="flex items-center justify-between gap-2"><b className="text-sm">{s.name}</b><span className="muted shrink-0 text-xs">{s.written ? '✍️ schriftl.' : s.oral ? '🎤 mündl.' : ''}{s.level ? ` · ${s.level}` : ''}</span></div>
                    <div className="mt-2"><Bar value={st.length ? d / st.length : 0} /></div>
                    <div className="muted mt-1 text-xs">{d}/{st.length} Themen · {sc.length} Karten{examDateOf(s, profile) ? ` · Prüfung ${fmtDate(examDateOf(s, profile))}` : ''}</div>
                  </button>
                );
              })}
            </section>
          );
        })
      )}
      <SubjectModal edit={edit} setEdit={setEdit} save={saveSubject} abitur={profile.type === 'abitur'} />
    </div>
  );
}

function SubjectModal({ edit, setEdit, save, abitur }: { edit: Partial<Subject> | null; setEdit: (s: Partial<Subject> | null) => void; save: () => void; abitur: boolean }) {
  return (
    <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Fach bearbeiten' : 'Fach anlegen'}>
      {edit && <div className="space-y-3">
        <div><label className="label">Name</label><input className="input" list="subj-sugg" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          {abitur && <datalist id="subj-sugg">{ABI_SUBJECT_SUGGESTIONS.map((s) => <option key={s} value={s} />)}</datalist>}</div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">{abitur ? 'Prüfungsfach (z. B. P1, LK)' : 'Prüfungsteil'}</label><input className="input" value={edit.part ?? ''} onChange={(e) => setEdit({ ...edit, part: e.target.value })} /></div>
          {abitur && <div><label className="label">Niveau</label><select className="input" value={edit.level ?? ''} onChange={(e) => setEdit({ ...edit, level: e.target.value as Subject['level'] })}><option value="">–</option><option value="eA">eA (erhöht/LK)</option><option value="gA">gA (grundlegend/GK)</option></select></div>}
        </div>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-violet-600" checked={!!edit.written} onChange={(e) => setEdit({ ...edit, written: e.target.checked })} /> schriftlich</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-violet-600" checked={!!edit.oral} onChange={(e) => setEdit({ ...edit, oral: e.target.checked })} /> mündlich</label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">{abitur ? 'Eigener Termin (optional)' : 'Prüfungstermin'}</label><input className="input" type="date" value={edit.examDate ?? ''} onChange={(e) => setEdit({ ...edit, examDate: e.target.value || undefined })} /></div>
          <div><label className="label">Prüfungszeit (Min.)</label><input className="input" type="number" value={edit.examMinutes ?? ''} onChange={(e) => setEdit({ ...edit, examMinutes: e.target.value ? +e.target.value : undefined })} /></div>
        </div>
        <button className="btn-primary w-full" onClick={save}>Speichern</button>
        {edit.id && <button className="btn-ghost w-full !text-red-500" onClick={async () => {
          if (!confirm('Fach inkl. Themen und Karten löschen?')) return;
          await db.transaction('rw', db.subjects, db.topics, db.cards, async () => { await db.topics.where('subjectId').equals(edit.id!).delete(); await db.cards.where('subjectId').equals(edit.id!).delete(); await db.subjects.delete(edit.id!); });
          setEdit(null);
        }}>Fach löschen</button>}
      </div>}
    </Modal>
  );
}

function SubjectDetail({ subject, focusTopic, onBack, onEdit, edit, setEdit, save }: { subject: Subject; focusTopic?: string; onBack: () => void; onEdit: () => void; edit: Partial<Subject> | null; setEdit: (s: Partial<Subject> | null) => void; save: () => void }) {
  const { profile, go, toast } = useApp();
  const topics = useLiveQuery(() => db.topics.where('subjectId').equals(subject.id).toArray(), [subject.id]);
  const cards = useLiveQuery(() => db.cards.where('subjectId').equals(subject.id).toArray(), [subject.id]);
  const [name, setName] = useState('');
  const [openTopic, setOpenTopic] = useState<string | null>(focusTopic ?? null);
  const sorted = topics?.slice().sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  const add = async () => {
    const names = name.split(/\r?\n/).map((x) => x.replace(/^\s*[-*\d.)]+\s*/, '').trim()).filter(Boolean);
    if (!names.length) return;
    await db.topics.bulkAdd(names.map((n) => ({ id: uid(), profileId: profile.id, subjectId: subject.id, name: n, status: 'neu' as const })));
    setName('');
  };
  const setStatus = async (id: string, s: TopicStatus) => {
    if (s === 'verstanden') { const r = await markTopicUnderstood(profile.id, id); if (!r.ok) toast(r.reason!); }
    else await db.topics.update(id, { status: s });
  };
  return (
    <div className="space-y-4">
      <button className="text-sm text-violet-500" onClick={onBack}>← Lernbereich</button>
      <div className="flex items-start justify-between gap-3"><div><h1 className="h1">{subject.name}</h1><p className="muted">{subject.part} {subject.level} {examDateOf(subject, profile) ? `· Prüfung ${fmtDate(examDateOf(subject, profile))}` : '· Termin offen'}</p></div><button className="btn-ghost" onClick={onEdit}>✎</button></div>
      <div className="grid grid-cols-3 gap-2">
        <button className="btn-primary !py-3" onClick={() => go('cards', 'review:' + subject.id)}>🃏 Lernen</button>
        <button className="btn-ghost !py-3" onClick={() => go('tutor', subject.id)}>💬 Tutor</button>
        <button className="btn-ghost !py-3" onClick={() => go('exam', subject.id)}>📝 Prüfung</button>
      </div>
      <section className="card">
        <h2 className="h2 mb-3">Themen</h2>
        <div className="space-y-2">
          {!topics?.length && <p className="muted text-sm">Noch keine Themen. Lade ein Studienheft unter 📎 Materialien hoch – die Themen werden aus dem Inhaltsverzeichnis übernommen. Oder unten eintragen, eine Zeile pro Thema.</p>}
        {sorted?.map((t) => {
            const n = cards?.filter((c) => c.topicId === t.id).length ?? 0;
            const isOpen = openTopic === t.id;
            return (
              <div key={t.id} className="space-y-2 rounded-xl bg-slate-50 p-2 dark:bg-white/5">
                <div className="flex items-center gap-2">
                  <button className="min-w-0 flex-1 text-left text-sm" onClick={() => setOpenTopic(isOpen ? null : t.id)}>
                    {t.status === 'verstanden' ? '✅' : t.status === 'in Arbeit' ? '🟡' : '⚪'} {t.name} <span className="muted text-xs">· {n} Karten</span> <span className="text-xs text-violet-500">{isOpen ? '▲' : '▼ Lernen'}</span>
                  </button>
                  <select className="input !w-auto !py-1 text-xs" value={t.status} onChange={(e) => setStatus(t.id, e.target.value as TopicStatus)}>
                    <option>neu</option><option>in Arbeit</option><option>verstanden</option>
                  </select>
                </div>
                {isOpen && (
                  <>
                    <TopicStudy topic={t} subject={subject} />
                    <button className="text-xs text-violet-500" onClick={() => go('cards', 'new:' + subject.id + ':' + t.id)}>🃏 Karteikarten zu diesem Thema erstellen</button>
                  </>
                )}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex gap-2"><textarea className="input h-12" placeholder={'Neues Thema – oder mehrere, eins pro Zeile\n(z. B. Inhaltsverzeichnis eines Studienhefts einfügen)'} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } }} /><button className="btn-primary" onClick={add}>＋</button></div>
        <p className="muted mt-2 text-xs">„Verstanden“ (+50 XP) geht erst, wenn mindestens 5 Karten des Themas zuletzt mit „Gut“ beantwortet wurden.</p>
      </section>
      <SubjectModal edit={edit} setEdit={setEdit} save={save} abitur={profile.type === 'abitur'} />
    </div>
  );
}

function AbiSetup({ profile, subjects }: { profile: Profile; subjects: Subject[] }) {
  const extern = profile.abiTrack === 'extern-hh';
  const issues = extern ? validateHHExtern(subjects) : [];
  const up = (patch: Partial<Profile>) => db.profiles.update(profile.id, patch);
  const setMode = async (s: Subject, written: boolean) => {
    const minutesIsDefault = !s.examMinutes || Object.values(DEFAULT_MINUTES).includes(s.examMinutes);
    await db.subjects.update(s.id, {
      written, oral: !written, part: written ? 'schriftlich' : 'mündlich', level: written ? s.level : '',
      ...(minutesIsDefault ? { examMinutes: written ? (s.level === 'eA' ? DEFAULT_MINUTES.eA : DEFAULT_MINUTES.gA) : DEFAULT_MINUTES.oral } : {}),
    });
  };
  const setLevel = async (s: Subject, level: Subject['level']) => {
    const minutesIsDefault = !s.examMinutes || Object.values(DEFAULT_MINUTES).includes(s.examMinutes);
    await db.subjects.update(s.id, { level, ...(minutesIsDefault && s.written ? { examMinutes: level === 'eA' ? DEFAULT_MINUTES.eA : DEFAULT_MINUTES.gA } : {}) });
  };
  return (
    <section className="card space-y-4 text-sm">
      <div>
        <b>{extern ? `Externenprüfung Hamburg${profile.school ? ` · ${profile.school}` : ''}` : `Abitur${profile.state ? ` · ${profile.state}` : ''}`}</b>
        <p className="muted mt-1">{extern ? HH_EXTERN_INFO : 'Trage Prüfungsfächer und Termine ein – der Lernplan rechnet rückwärts.'}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <DateField label="Schriftliche Prüfungen ab" value={profile.writtenExamDate} onChange={(v) => up({ writtenExamDate: v })} />
        <DateField label="Mündliche Prüfungen ab" value={profile.oralExamDate} onChange={(v) => up({ oralExamDate: v })} />
      </div>
      {extern && <>
        <div className="space-y-2">
          <div className="label">Fächerverteilung (änderbar bis zur Festlegung mit der Fernschule)</div>
          {subjects.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2 dark:bg-white/5">
              <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
              <div className="flex overflow-hidden rounded-lg border border-slate-300 text-xs dark:border-white/15">
                <button className={`px-2 py-1.5 ${s.written ? 'bg-violet-600 text-white' : ''}`} onClick={() => setMode(s, true)}>✍️ schriftl.</button>
                <button className={`px-2 py-1.5 ${!s.written ? 'bg-violet-600 text-white' : ''}`} onClick={() => setMode(s, false)}>🎤 mündl.</button>
              </div>
              <select className="input !w-auto !py-1 text-xs" disabled={!s.written} value={s.level ?? ''} onChange={(e) => setLevel(s, e.target.value as Subject['level'])}>
                <option value="">Niveau offen</option><option value="eA">eA (Leistungskurs)</option><option value="gA">gA (Grundkurs)</option>
              </select>
            </div>
          ))}
        </div>
        {issues.length ? (
          <div className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
            <b>Noch nicht vollständig festgelegt:</b>
            <ul className="mt-1 list-disc pl-4">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
          </div>
        ) : <div className="rounded-xl bg-emerald-500/10 p-3 text-xs text-emerald-600">✓ Verteilung passt zu den Hamburger Externen-Regeln.</div>}
        {subjects.length < 8 && <button className="btn-ghost w-full" onClick={() => seedHHExtern(profile.id)}>Fehlende Standardfächer anlegen</button>}
        <p className="muted text-xs">Prüfungszeiten werden vorbelegt (eA 300, gA 240, mündlich 20 Min.) und lassen sich je Fach anpassen. Bitte mit den ILS-Unterlagen abgleichen.</p>
      </>}
      {!extern && <div className="space-y-1">{Object.values(AFB).map((a) => <p key={a} className="muted text-xs">{a}</p>)}
        <button className="btn-ghost w-full" onClick={async () => { await up({ abiTrack: 'extern-hh', state: 'Hamburg' }); await seedHHExtern(profile.id); }}>Auf Externenprüfung Hamburg (z. B. ILS) umstellen</button></div>}
    </section>
  );
}

function DateField({ label, value, onChange }: { label: string; value?: string; onChange: (v?: string) => void }) {
  return (
    <div><label className="label">{label}</label>
      <div className="flex gap-2"><input className="input" type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} />
        {value && <button className="btn-ghost !px-3" title="Termin entfernen" onClick={() => onChange(undefined)}>✕</button>}</div>
      {!value && <p className="muted mt-1 text-xs">Noch offen – jederzeit eintragbar.</p>}</div>
  )
}
