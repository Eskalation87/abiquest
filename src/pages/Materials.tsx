import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, uid } from '../db/db';
import type { Material } from '../db/types';
import { checkAchievements } from '../domain/actions';
import { analyzeMaterial, moveMaterial } from '../domain/assign';
import { extractPdfText, isImage, isPdf, ocrImage, ocrPdf } from '../domain/extract';
import { extractOffice, isDocx, isPptx } from '../domain/office';
import { Bar, Empty } from '../ui/kit';
import { useApp } from '../ui/state';

const ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.csv,image/*';
type Job = { label: string; value: number };

export default function Materials() {
  const { profile, toast, go } = useApp();
  const pid = profile.id;
  const subjects = useLiveQuery(() => db.subjects.where('profileId').equals(pid).sortBy('order'), [pid]);
  const mats = useLiveQuery(() => db.materials.where('profileId').equals(pid).reverse().sortBy('addedAt'), [pid]);
  const [sid, setSid] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const setJob = (id: string, j: Job | null) => setJobs((x) => { const n = { ...x }; if (j) n[id] = j; else delete n[id]; return n; });

  /** PDF: Textebene lesen. Bild oder Scan (oder force): OCR. */
  const recognize = async (m: Material, forceOcr = false) => {
    setJob(m.id, { label: 'Startet …', value: 0 });
    try {
      if (isPdf(m.mime, m.name) && !forceOcr) {
        const r = await extractPdfText(m.blob, (p) => setJob(m.id, p));
        await db.materials.update(m.id, { text: r.needsOcr ? m.text : r.text, textSource: r.needsOcr ? m.textSource : 'pdf', needsOcr: r.needsOcr });
        toast(r.needsOcr ? `${m.name}: kaum Text gefunden – vermutlich ein Scan. Tippe auf „OCR“.` : `${m.name}: ${r.pages} Seite(n) ausgelesen`);
      } else if (isPdf(m.mime, m.name)) {
        const r = await ocrPdf(m.blob, (p) => setJob(m.id, p));
        await db.materials.update(m.id, { text: r.text, textSource: 'ocr', needsOcr: false });
        toast(`${m.name}: Texterkennung fertig${r.truncated ? ' (erste 60 Seiten)' : ''}`);
      } else if (isDocx(m.mime, m.name) || isPptx(m.mime, m.name)) {
        const r = await extractOffice(m.blob, m.mime, m.name);
        if (r) { await db.materials.update(m.id, { text: r.text, textSource: 'datei', needsOcr: false }); toast(`${m.name}: ${r.info}`); }
      } else if (isImage(m.mime, m.name)) {
        const text = await ocrImage(m.blob, (p) => setJob(m.id, p));
        await db.materials.update(m.id, { text, textSource: 'ocr', needsOcr: false });
        toast(text ? `${m.name}: Text erkannt` : `${m.name}: kein Text erkannt`);
      }
      const note = await analyzeMaterial(m.id);
      if (note) toast(note);
    } catch (e) {
      toast(`Texterkennung fehlgeschlagen: ${(e as Error).message}`);
    } finally { setJob(m.id, null); }
  };

  const upload = async (files: FileList | null) => {
    if (!files) return;
    const added: Material[] = [];
    for (const f of Array.from(files)) {
      if (f.size > 50 * 1024 * 1024) { toast(`${f.name}: zu groß (max. 50 MB)`); continue; }
      const isText = /^text\//.test(f.type) || /\.(txt|md|csv)$/i.test(f.name);
      const m: Material = { id: uid(), profileId: pid, subjectId: sid || undefined, name: f.name, mime: f.type || 'application/octet-stream', size: f.size, blob: f, addedAt: Date.now(),
        ...(isText ? { text: await f.text(), textSource: 'datei' as const } : {}) };
      await db.materials.add(m);
      added.push(m);
    }
    toast(`${added.length} Datei(en) gespeichert`);
    checkAchievements(pid);
    for (const m of added) if (m.text) { const note = await analyzeMaterial(m.id); if (note) toast(note); }
    // PDFs automatisch auslesen (schnell); Bilder per Knopf, weil OCR länger dauert
    for (const m of added) if (isPdf(m.mime, m.name) || isDocx(m.mime, m.name) || isPptx(m.mime, m.name)) await recognize(m);
  };

  // Bereits vorhandene Materialien einmalig auswerten (Fach erkennen, Themen aus Inhaltsverzeichnis)
  useEffect(() => {
    const todo = (mats ?? []).filter((m) => m.text && !m.analyzed);
    if (!todo.length) return;
    (async () => { for (const m of todo) { const note = await analyzeMaterial(m.id); if (note) toast(note); } })();
  }, [mats?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (blob: Blob) => { const u = URL.createObjectURL(blob); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 60_000); };
  const srcLabel = { datei: 'aus Datei', pdf: 'aus PDF gelesen', ocr: 'per Texterkennung', manuell: 'manuell' };

  return (
    <div className="space-y-4">
      <h1 className="h1">Lernmaterialien</h1>
      <section className="card space-y-3">
        <div><label className="label">Fach zuordnen</label><select className="input" value={sid} onChange={(e) => setSid(e.target.value)}><option value="">– später –</option>{subjects?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center hover:border-violet-500 dark:border-white/15">
          <span className="text-3xl">📤</span><span className="text-sm font-semibold">Dateien hochladen</span><span className="muted text-xs">PDF, Fotos von Notizen und Arbeitsblättern, alte Klausuren, TXT</span>
          <input type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        </label>
        <p className="muted text-xs">PDF-, Word- und PowerPoint-Dateien werden automatisch ausgelesen. Für Fotos und gescannte PDFs gibt es die Texterkennung (OCR). Alles läuft auf deinem Gerät – nichts wird hochgeladen. Handschrift wird nur eingeschränkt erkannt.</p>
      </section>
      {!mats?.length ? <Empty icon="📎" text="Noch keine Materialien." /> : mats.map((m) => {
        const job = jobs[m.id];
        const canOcr = isImage(m.mime, m.name) || isPdf(m.mime, m.name);
        return (
          <div key={m.id} className="card space-y-2">
            <div className="flex items-center gap-3">
              <span className="text-2xl">{isImage(m.mime, m.name) ? '🖼️' : isPdf(m.mime, m.name) ? '📕' : isPptx(m.mime, m.name) ? '📊' : isDocx(m.mime, m.name) ? '📘' : '📄'}</span>
              <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{m.name}</div>
                <div className="muted text-xs">{(m.size / 1024).toFixed(0)} KB · {m.text ? `${m.text.length.toLocaleString('de-DE')} Zeichen ${m.textSource ? srcLabel[m.textSource] : ''}` : m.needsOcr ? 'Scan – Texterkennung nötig' : 'kein Text'}</div></div>
              <button className="btn-ghost !px-2 text-xs" onClick={() => open(m.blob)}>Öffnen</button>
              <button className="text-xs text-red-500" onClick={() => confirm('Material löschen?') && db.materials.delete(m.id)}>✕</button>
            </div>
            {job && <div><div className="muted mb-1 text-xs">{job.label} …</div><Bar value={job.value} /></div>}
            {(m.autoSubject || m.chapters?.length) ? (
              <p className="muted text-xs">{m.autoSubject && '🤖 Fach automatisch erkannt (unten änderbar)'}{m.autoSubject && m.chapters?.length ? ' · ' : ''}{m.chapters?.length ? `📑 ${m.chapters.length} Themen aus dem Inhaltsverzeichnis` : ''}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <select className="input !w-auto min-w-0 max-w-full flex-1 basis-40 !py-1 text-xs" value={m.subjectId ?? ''} onChange={async (e) => { await moveMaterial(m.id, e.target.value || undefined); }}><option value="">– Fach –</option>{subjects?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
              {(isDocx(m.mime, m.name) || isPptx(m.mime, m.name)) && !m.text && !job && <button className="btn-primary !py-1 text-xs" onClick={() => recognize(m)}>📄 Text auslesen</button>}
              {canOcr && !job && (isPdf(m.mime, m.name) && !m.needsOcr && !m.text
                ? <button className="btn-ghost !py-1 text-xs" onClick={() => recognize(m)}>📄 Text auslesen</button>
                : <button className={`${m.needsOcr || (isImage(m.mime, m.name) && !m.text) ? 'btn-primary' : 'btn-ghost'} !py-1 text-xs`} onClick={() => recognize(m, true)}>🔍 {m.text ? 'OCR erneut' : 'Texterkennung (OCR)'}</button>)}
              <button className="btn-ghost !py-1 text-xs" onClick={() => setPreview(preview === m.id ? null : m.id)}>{m.text ? 'Text ansehen' : '＋ Text'}</button>
              {m.text && <button className="btn-ghost !py-1 text-xs" onClick={() => go('tutor', `mat:${m.id}`)}>💬 Tutor</button>}
              {m.text && <button className="btn-ghost !py-1 text-xs" onClick={() => go('cards', `new:${m.subjectId ?? ''}::${m.id}`)}>🃏 Karten</button>}
            </div>
            {preview === m.id && <textarea key={m.text?.length} className="input h-48 text-xs" defaultValue={m.text} placeholder="Text hier einfügen oder korrigieren – dann kann der Tutor damit Lernzettel, Karten und Fragen erstellen." onBlur={(e) => e.target.value !== (m.text ?? '') && db.materials.update(m.id, { text: e.target.value, textSource: m.textSource ?? 'manuell' })} />}
          </div>
        );
      })}
    </div>
  );
}
