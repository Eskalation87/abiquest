import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db/db';
import type { Exam } from '../db/types';
import { finishExam } from '../domain/actions';
import { examFromSources, examPrompt, gradePrompt, groundingBlock, parsePercent, tutorSystemPrompt } from '../ai/prompts';
import { formatSources, materialsFor, retrieve, sampleChunks, sourceSummary } from '../domain/retrieval';
import type { ChatMsg } from '../ai/providers';
import { Empty, Md } from '../ui/kit';
import { useAI } from '../ui/useAI';
import { useApp } from '../ui/state';
import { canSpeak, langFor, MicButton, speak, SpeakButton, stopSpeaking } from '../ui/speech';

export default function ExamPage() {
  const { profile, arg } = useApp();
  const pid = profile.id;
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const exams = useLiveQuery(() => db.exams.where('profileId').equals(pid).reverse().sortBy('startedAt'), [pid]);
  const [sid, setSid] = useState(arg ?? '');
  const [mode, setMode] = useState<Exam['mode']>('schriftlich');
  const [minutes, setMinutes] = useState(90);
  const [ownTask, setOwnTask] = useState('');
  const [focus, setFocus] = useState('');
  const materials = useLiveQuery(() => db.materials.where('profileId').equals(pid).toArray(), [pid]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const { run, busy, ui } = useAI();
  const subject = subjects?.find((s) => s.id === sid);
  useEffect(() => { if (!sid && subjects?.[0]) setSid(subjects[0].id); }, [subjects, sid]);
  useEffect(() => {
    if (!subject) return;
    setMode(subject.written ? 'schriftlich' : 'mündlich');
    setMinutes(subject.examMinutes ?? (subject.written ? (profile.type === 'wfw' ? 90 : 180) : 20));
  }, [subject?.id]);

  const active = exams?.find((e) => e.id === activeId);
  if (active) return <><RunExam exam={active} onClose={() => setActiveId(null)} />{ui}</>;
  if (!subjects?.length) return <Empty icon="📝" text="Lege zuerst Fächer im Lernbereich an." />;

  const start = async () => {
    if (!subject) return;
    let task = ownTask.trim();
    // Prüfungsstoff = eigene Unterlagen: mit Schwerpunkt die passenden Stellen, sonst eine Auswahl quer durch
    const docs = materialsFor(materials ?? [], subject.id);
    const chunks = docs.length ? (focus.trim() ? retrieve(docs, focus, 14000).chunks : sampleChunks(docs, 14000)) : [];
    const sources = chunks.length ? formatSources(chunks) : undefined;
    if (!task) {
      const r = await run([{ role: 'system', content: tutorSystemPrompt({ profile, subject }) },
        { role: 'user', content: examPrompt(profile, subject, mode, minutes) + (focus.trim() ? `\nSchwerpunkt: ${focus.trim()}.` : '') + (sources ? examFromSources(sources) : '') }], 'quiz');
      if (!r) return;
      task = r.text;
    }
    const id = uid();
    await db.exams.add({ id, profileId: pid, subjectId: subject.id, mode, task, sources, sourceNames: chunks.length ? sourceSummary(chunks) : undefined, answer: '', plannedMin: minutes, startedAt: Date.now() });
    setOwnTask(''); setFocus(''); setActiveId(id);
  };

  return (
    <div className="space-y-4">
      {ui}
      <h1 className="h1">Prüfungssimulation</h1>
      <section className="card space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3"><label className="label">Fach</label><select className="input" value={sid} onChange={(e) => setSid(e.target.value)}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className="label">Art</label><select className="input" value={mode} onChange={(e) => setMode(e.target.value as Exam['mode'])}><option>schriftlich</option><option>mündlich</option></select></div>
          <div><label className="label">Zeit (Min.)</label><input className="input" type="number" min={5} value={minutes} onChange={(e) => setMinutes(+e.target.value)} /></div>
        </div>
        <div><label className="label">Schwerpunkt (optional)</label><input className="input" placeholder="z. B. Deckungsbeitragsrechnung, Zellatmung, Weimarer Republik" value={focus} onChange={(e) => setFocus(e.target.value)} /></div>
        {(() => { const n = subject ? materialsFor(materials ?? [], subject.id).length : 0; return n
          ? <p className="text-xs text-emerald-600 dark:text-emerald-400">📚 Die Aufgabe wird aus deinen Unterlagen erstellt ({n} {n === 1 ? 'Dokument' : 'Dokumente'}){focus.trim() ? ' – passend zum Schwerpunkt' : ' – Auswahl quer durch den Stoff'}. Korrigiert wird ebenfalls nach deinen Unterlagen.</p>
          : <p className="rounded-xl bg-amber-500/10 p-2 text-xs text-amber-600 dark:text-amber-400">Für dieses Fach gibt es noch keine Unterlagen mit Text – die Aufgabe entsteht dann aus Allgemeinwissen.</p>; })()}
        <div><label className="label">Eigene Aufgabe / alte Klausur (optional)</label><textarea className="input h-24" placeholder="Leer lassen → KI erstellt eine realistische Aufgabe" value={ownTask} onChange={(e) => setOwnTask(e.target.value)} /></div>
        <button className="btn-primary w-full !py-3" disabled={busy} onClick={start}>{busy ? '…' : '▶ Simulation starten'}</button>
        <p className="muted text-xs">{mode === 'mündlich' ? 'Mündlich: Die KI agiert als Prüfungsausschuss und stellt nacheinander Rückfragen.' : 'Schriftlich: Timer läuft, danach KI-Korrektur mit Punkten, Fehleranalyse und Musterlösung.'} 100 XP ab 50 % der Prüfungszeit.</p>
      </section>
      <section className="space-y-2">
        <h2 className="h2">Verlauf</h2>
        {exams?.length ? exams.map((e) => (
          <button key={e.id} onClick={() => setActiveId(e.id)} className="card flex w-full items-center justify-between text-left">
            <span className="text-sm"><b>{subjects.find((s) => s.id === e.subjectId)?.name}</b><br /><span className="muted text-xs">{e.mode} · {new Date(e.startedAt).toLocaleDateString('de-DE')} · {e.finishedAt ? 'abgeschlossen' : 'offen'}</span></span>
            <span className={`text-lg font-bold ${e.points == null ? 'text-slate-400' : e.points >= 50 ? 'text-emerald-500' : 'text-red-500'}`}>{e.points != null ? `${e.points} %` : '–'}</span>
          </button>
        )) : <p className="muted">Noch keine Simulationen.</p>}
      </section>
    </div>
  );
}

function RunExam({ exam, onClose }: { exam: Exam; onClose: () => void }) {
  const { profile } = useApp();
  const subject = useLiveQuery(() => db.subjects.get(exam.subjectId), [exam.subjectId]);
  const [answer, setAnswer] = useState(exam.answer);
  const [now, setNow] = useState(Date.now());
  const [reply, setReply] = useState('');
  const { run, busy, ui } = useAI();
  const lang = langFor(subject?.name);
  // Fragen des Ausschusses automatisch vorlesen (Einstellung bleibt auf dem Gerät)
  const [autoSpeak, setAutoSpeak] = useState(() => { try { return localStorage.getItem('aq-autospeak') === '1'; } catch { return false; } });
  const toggleSpeak = () => { const v = !autoSpeak; setAutoSpeak(v); try { localStorage.setItem('aq-autospeak', v ? '1' : '0'); } catch { /* egal */ } if (!v) stopSpeaking(); };
  useEffect(() => () => stopSpeaking(), []);
  const done = !!exam.finishedAt;
  useEffect(() => { if (done) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [done]);
  useEffect(() => { if (done) return; const t = setTimeout(() => db.exams.update(exam.id, { answer }), 800); return () => clearTimeout(t); }, [answer]);

  const left = Math.max(0, exam.plannedMin * 60 - (now - exam.startedAt) / 1000);
  const mm = Math.floor(left / 60), ss = Math.floor(left % 60);
  const transcript: ChatMsg[] = exam.mode === 'mündlich' ? JSON.parse(answer || '[]') : [];

  const oralSend = async () => {
    if (!subject || !reply.trim()) return;
    const msgs: ChatMsg[] = [...transcript, { role: 'user', content: reply.trim() }];
    setReply(''); setAnswer(JSON.stringify(msgs));
    const r = await run([{ role: 'system', content: tutorSystemPrompt({ profile, subject }) + (exam.sources ? groundingBlock(profile.name, exam.sources, false) : '') + '\nDu bist jetzt Prüfungsausschuss. Bleib in der Rolle, stelle eine Frage nach der anderen – nur zu Inhalten aus den Unterlagen.' },
      { role: 'assistant', content: exam.task }, ...msgs], 'quiz');
    if (r) { setAnswer(JSON.stringify([...msgs, { role: 'assistant', content: r.text }])); if (autoSpeak) speak(r.text, lang); }
  };

  const submit = async () => {
    if (!subject) return;
    const ans = exam.mode === 'mündlich' ? transcript.map((m) => `${m.role === 'user' ? 'Prüfling' : 'Ausschuss'}: ${m.content}`).join('\n\n') : answer;
    const r = await run([{ role: 'user', content: gradePrompt(profile, subject, exam.task, ans, exam.mode, exam.sources) }], 'grade');
    await finishExam(profile.id, exam.id, { answer, feedback: r?.text, points: r ? parsePercent(r.text) : undefined });
  };

  return (
    <div className="space-y-4">
      {ui}
      <div className="flex items-center justify-between">
        <button className="text-sm text-violet-500" onClick={onClose}>← Zurück</button>
        {!done && <span className={`rounded-xl px-3 py-1 font-mono text-lg font-bold ${left < 300 ? 'bg-red-500/20 text-red-500' : 'bg-violet-500/15 text-violet-500'}`}>⏱ {String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}</span>}
      </div>
      <section className="card"><div className="flex items-center justify-between"><div className="label">Aufgabe · {subject?.name}</div>{exam.mode === 'mündlich' && <SpeakButton text={exam.task} lang={lang} />}</div><Md text={exam.task} />{exam.sourceNames?.length ? <div className="muted mt-2 border-t border-slate-200 pt-1 text-[11px] dark:border-white/10">📎 Grundlage: {exam.sourceNames.join(' · ')}</div> : null}</section>
      {exam.mode === 'schriftlich' ? (
        <textarea className="input min-h-[300px]" readOnly={done} placeholder="Deine Bearbeitung … (wird automatisch gespeichert)" value={answer} onChange={(e) => setAnswer(e.target.value)} />
      ) : (
        <section className="card space-y-2">
          {!done && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="muted">🎙 Sprachtraining: antworte per 🎤 und lass dir die Fragen vorlesen{lang !== 'de-DE' ? ` (${lang === 'en-GB' ? 'Englisch' : lang === 'es-ES' ? 'Spanisch' : lang})` : ''}.</span>
              {canSpeak() && <button className={`rounded-lg px-2 py-1 ${autoSpeak ? 'bg-violet-600 text-white' : 'btn-ghost'}`} onClick={toggleSpeak}>🔊 Vorlesen {autoSpeak ? 'an' : 'aus'}</button>}
            </div>
          )}
          {transcript.map((m, i) => <div key={i} className={`rounded-xl p-2 text-sm ${m.role === 'user' ? 'bg-violet-600/15' : 'bg-slate-100 dark:bg-white/5'}`}><div className="flex items-center justify-between"><b className="text-xs">{m.role === 'user' ? 'Du' : 'Ausschuss'}</b>{m.role !== 'user' && <SpeakButton text={m.content} lang={lang} />}</div><Md text={m.content} /></div>)}
          {busy && <p className="muted animate-pulse text-xs">Der Ausschuss überlegt …</p>}
          {!done && <div className="flex gap-2"><textarea className="input h-20" placeholder="Deine Antwort / dein Vortrag … (oder 🎤)" value={reply} onChange={(e) => setReply(e.target.value)} /><div className="flex flex-col gap-2"><MicButton lang={lang} value={reply} onText={setReply} /><button className="btn-primary" disabled={busy || !reply.trim()} onClick={oralSend}>➤</button></div></div>}
          {!done && <p className="muted text-[11px]">Kein 🎤-Knopf zu sehen? Dann die Diktierfunktion der iPhone-Tastatur nutzen (Mikrofon unten rechts).</p>}
        </section>
      )}
      {!done ? <button className="btn-primary w-full !py-3" disabled={busy} onClick={submit}>✓ Abgeben & korrigieren lassen</button> : (
        <section className="card">
          <div className="flex items-center justify-between"><h2 className="h2">Korrektur</h2>{exam.points != null && <span className={`text-2xl font-black ${exam.points >= 50 ? 'text-emerald-500' : 'text-red-500'}`}>{exam.points} %</span>}</div>
          {exam.feedback ? <Md text={exam.feedback} /> : <p className="muted">Keine Korrektur gespeichert.</p>}
          <div className="mt-3 flex items-center gap-2"><label className="label !mb-0">Punkte manuell</label><input className="input !w-24" type="number" defaultValue={exam.points} onBlur={(e) => db.exams.update(exam.id, { points: e.target.value ? +e.target.value : undefined })} /></div>
        </section>
      )}
    </div>
  );
}
