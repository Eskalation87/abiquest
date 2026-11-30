/**
 * Lernstoff je Thema: Lernzettel, Zusammenfassung, Quiz und Übungsaufgaben aus den eigenen Unterlagen
 * erzeugen, speichern und bearbeiten.
 */
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { Note, NoteKind, Subject, Topic } from '../db/types';
import { GENERAL_SOURCE, lernzettelPrompt, quizPrompt, summaryPrompt, tasksPrompt } from '../ai/prompts';
import { QUIZ_SCHEMA, TASK_SCHEMA } from '../ai/providers';
import { awardXp } from '../domain/actions';
import { XP } from '../domain/xp';
import { audience, NOTE_LABEL, parseQuiz, parseTasks, saveNote, sourceForTopic } from '../domain/study';
import { MathText, Md, Modal } from './kit';
import { useApp } from './state';
import { useAI } from './useAI';
import { useAIStatus } from './useAIStatus';

export function TopicStudy({ topic, subject }: { topic: Topic; subject: Subject }) {
  const { profile, toast } = useApp();
  const materials = useLiveQuery(() => db.materials.where('profileId').equals(profile.id).toArray(), [profile.id]);
  const notes = useLiveQuery(() => db.notes.where('topicId').equals(topic.id).reverse().sortBy('createdAt'), [topic.id]);
  const { run, busy, ui } = useAI();
  const status = useAIStatus();
  const [working, setWorking] = useState<NoteKind | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Note | null>(null);
  const src = materials ? sourceForTopic(topic, materials) : null;

  const create = async (kind: NoteKind) => {
    setError('');
    // Ohne Unterlagen: aus Lehrbuchwissen zum Thema (klar gekennzeichnet), damit z. B. die Vorbereitung vor Kursbeginn möglich ist
    const use = src ?? { text: `${topic.name.replace(/^.*·\s*/, '')} (Fach/Handlungsbereich: ${subject.name})`, label: GENERAL_SOURCE, materialId: undefined, complete: false };
    setWorking(kind);
    try {
      const aud = audience(profile, subject);
      const prompt = { lernzettel: lernzettelPrompt, zusammenfassung: summaryPrompt, quiz: quizPrompt, aufgaben: tasksPrompt }[kind](aud, use.label, use.text);
      const json = kind === 'quiz' ? { schema: QUIZ_SCHEMA } : kind === 'aufgaben' ? { schema: TASK_SCHEMA } : undefined;
      const r = await run([{ role: 'user', content: prompt }], kind === 'quiz' || kind === 'aufgaben' ? 'quiz' : 'cards', json ? { json } : undefined);
      if (!r) return;
      const base = { profileId: profile.id, subjectId: subject.id, topicId: topic.id, materialId: use.materialId, kind, source: src ? src.label : 'Allgemeinwissen – noch keine Unterlagen', title: `${NOTE_LABEL[kind].name}: ${topic.name.replace(/^.*·\s*/, '')}` };
      let note: Note;
      if (kind === 'quiz') {
        const quiz = parseQuiz(r.text);
        if (!quiz.length) { setError('Die KI-Antwort enthielt kein lesbares Quiz. Bitte erneut versuchen.'); return; }
        note = await saveNote({ ...base, quiz, results: [] });
      } else if (kind === 'aufgaben') {
        const tasks = parseTasks(r.text);
        if (!tasks.length) { setError('Die KI-Antwort enthielt keine lesbaren Aufgaben. Bitte erneut versuchen.'); return; }
        note = await saveNote({ ...base, tasks });
      } else {
        note = await saveNote({ ...base, content: r.text.trim() });
      }
      if (topic.status === 'neu') await db.topics.update(topic.id, { status: 'in Arbeit' });
      setOpen(note);
    } catch (e) {
      setError(`Konnte nicht erstellt werden: ${(e as Error).message}`);
    } finally { setWorking(null); }
  };

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-white/10">
      {ui}
      <p className="muted text-xs">{src ? `📎 Grundlage: ${src.label}` : 'ℹ️ Noch keine Unterlagen zu diesem Thema – Inhalte entstehen aus Lehrbuchwissen. Mit hochgeladenem Heft stützen sie sich auf deinen Prüfungsstoff.'}</p>
      <div className="grid grid-cols-2 gap-2">
        {(['lernzettel', 'zusammenfassung', 'quiz', 'aufgaben'] as NoteKind[]).map((k) => (
          <button key={k} className="btn-ghost !justify-start !py-2 text-xs" disabled={busy || !!working} onClick={() => create(k)}>
            {working === k ? '⏳' : NOTE_LABEL[k].icon} {NOTE_LABEL[k].name}
          </button>
        ))}
      </div>
      {working && <p className="muted animate-pulse text-xs">{NOTE_LABEL[working].name} wird aus deinen Unterlagen erstellt … {status && `(${status})`}</p>}
      {error && <p className="rounded-xl bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
      {!!notes?.length && (
        <div className="space-y-1">
          {notes.map((n) => {
            const last = n.results?.at(-1);
            return (
              <button key={n.id} className="flex w-full items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-left text-xs dark:bg-white/5" onClick={() => setOpen(n)}>
                <span>{NOTE_LABEL[n.kind].icon}</span>
                <span className="min-w-0 flex-1 truncate">{NOTE_LABEL[n.kind].name} · {new Date(n.createdAt).toLocaleDateString('de-DE')}</span>
                {last && <span className={last.correct / last.total >= 0.7 ? 'text-emerald-500' : 'text-amber-500'}>{last.correct}/{last.total}</span>}
              </button>
            );
          })}
        </div>
      )}
      <Modal open={!!open} onClose={() => { setOpen(null); }} title={open ? NOTE_LABEL[open.kind].name : ''}>
        {open && <NoteView note={open} topic={topic} subject={subject} onDeleted={() => { setOpen(null); toast('Gelöscht'); }} />}
      </Modal>
    </div>
  );
}

function NoteView({ note, topic, subject, onDeleted }: { note: Note; topic: Topic; subject: Subject; onDeleted: () => void }) {
  const { go } = useApp();
  const del = async () => { if (confirm('Wirklich löschen?')) { await db.notes.delete(note.id); onDeleted(); } };
  const discuss = (text: string) => go('tutor', `ask:${subject.id}|${text}`);
  return (
    <div className="space-y-3">
      <p className="muted text-xs">{topic.name}{note.source ? ` · 📎 ${note.source}` : ''}</p>
      {note.content && <div className="max-h-[60vh] overflow-y-auto"><Md text={note.content} /></div>}
      {note.quiz && <QuizRunner note={note} topic={topic} />}
      {note.tasks && <TasksView note={note} onDiscuss={(t, l) => discuss(`Ich habe diese Übungsaufgabe bearbeitet. Bitte prüfe meinen Lösungsweg bzw. erkläre mir die Musterlösung Schritt für Schritt.\n\nAUFGABE:\n${t}\n\nMUSTERLÖSUNG:\n${l}\n\nMEINE LÖSUNG:\n`)} />}
      <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-2 dark:border-white/10">
        {note.content && <button className="btn-ghost !py-1 text-xs" onClick={() => navigator.clipboard?.writeText(note.content!)}>📋 Kopieren</button>}
        {note.content && <button className="btn-ghost !py-1 text-xs" onClick={() => discuss(`Zu meinem Lernzettel „${topic.name}“ habe ich eine Frage: `)}>💬 Frage an Tutor</button>}
        <button className="ml-auto text-xs text-red-500" onClick={del}>Löschen</button>
      </div>
    </div>
  );
}

function QuizRunner({ note, topic }: { note: Note; topic: Topic }) {
  const { profile } = useApp();
  const qs = note.quiz ?? [];
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const done = answers.length === qs.length;
  const q = qs[i];

  const choose = (k: number) => { if (picked == null) { setPicked(k); setAnswers((a) => [...a, k === q.richtig]); } };
  const next = async () => {
    if (i + 1 < qs.length) { setI(i + 1); setPicked(null); return; }
    const correct = answers.filter(Boolean).length;
    const wrong = answers.map((ok, k) => (ok ? -1 : k)).filter((k) => k >= 0);
    await db.notes.update(note.id, { results: [...(note.results ?? []), { at: Date.now(), correct, total: qs.length, wrong }] });
    // 75 XP für einen bestandenen Wissenstest – pro Thema höchstens einmal am Tag
    if (correct / qs.length >= 0.7) await awardXp(profile.id, 'test', XP.test, `quiz-${topic.id}`, 'Wissenstest bestanden');
    setI(qs.length);
  };
  const restart = () => { setI(0); setPicked(null); setAnswers([]); };

  if (done && i >= qs.length) {
    const correct = answers.filter(Boolean).length;
    const ok = correct / qs.length >= 0.7;
    return (
      <div className="space-y-3 text-center">
        <div className="text-4xl">{ok ? '🎉' : '💪'}</div>
        <div className="text-lg font-bold">{correct} von {qs.length} richtig ({Math.round(correct / qs.length * 100)} %)</div>
        <p className="muted text-sm">{ok ? 'Bestanden! Ab 70 % gibt es 75 XP (pro Thema einmal am Tag).' : 'Noch nicht bestanden (ab 70 %). Schau dir die Erklärungen an und versuch es erneut.'}</p>
        {answers.some((x) => !x) && (
          <div className="space-y-2 text-left">
            <div className="label">Fehleranalyse</div>
            {qs.map((qq, k) => !answers[k] && (
              <div key={k} className="rounded-lg bg-red-500/10 p-2 text-xs"><b>{qq.frage}</b><br />Richtig: {qq.optionen[qq.richtig]}{qq.erklaerung && <><br /><span className="muted">{qq.erklaerung}</span></>}</div>
            ))}
          </div>
        )}
        <button className="btn-primary" onClick={restart}>Nochmal</button>
      </div>
    );
  }
  if (!q) return null;
  return (
    <div className="space-y-3">
      <div className="muted flex justify-between text-xs"><span>Frage {i + 1} / {qs.length}</span><span>{answers.filter(Boolean).length} richtig</span></div>
      <div className="font-semibold"><MathText text={q.frage} /></div>
      <div className="space-y-2">
        {q.optionen.map((o, k) => {
          const state = picked == null ? '' : k === q.richtig ? 'border-emerald-500 bg-emerald-500/10' : k === picked ? 'border-red-500 bg-red-500/10' : 'opacity-60';
          return <button key={k} className={`w-full rounded-xl border border-slate-200 p-3 text-left text-sm dark:border-white/10 ${state}`} onClick={() => choose(k)}>{String.fromCharCode(65 + k)}) <MathText text={o} /></button>;
        })}
      </div>
      {picked != null && (
        <div className="space-y-2">
          <p className={`text-sm ${picked === q.richtig ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>{picked === q.richtig ? '✓ Richtig!' : '✗ Leider falsch.'} {q.erklaerung}{q.seite ? ` (S. ${q.seite})` : ''}</p>
          <button className="btn-primary w-full" onClick={next}>{i + 1 < qs.length ? 'Weiter' : 'Auswerten'}</button>
        </div>
      )}
    </div>
  );
}

function TasksView({ note, onDiscuss }: { note: Note; onDiscuss: (task: string, solution: string) => void }) {
  const [shown, setShown] = useState<Record<number, boolean>>({});
  return (
    <div className="max-h-[60vh] space-y-3 overflow-y-auto">
      {note.tasks!.map((t, k) => (
        <div key={k} className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-white/5">
          <div className="label">Aufgabe {k + 1}{t.afb ? ` · AFB ${t.afb}` : ''}{t.punkte ? ` · ${t.punkte} P.` : ''}</div>
          <Md text={t.aufgabe} />
          {shown[k] ? <div className="border-t border-slate-200 pt-2 dark:border-white/10"><div className="label">Musterlösung</div><Md text={t.loesung} /></div>
            : <p className="muted text-xs">Erst selbst lösen (Papier oder im Kopf), dann die Lösung ansehen.</p>}
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost !py-1 text-xs" onClick={() => setShown({ ...shown, [k]: !shown[k] })}>{shown[k] ? 'Lösung ausblenden' : '👁 Musterlösung'}</button>
            <button className="btn-ghost !py-1 text-xs" onClick={() => onDiscuss(t.aufgabe, t.loesung)}>💬 Meine Lösung prüfen lassen</button>
          </div>
        </div>
      ))}
    </div>
  );
}
