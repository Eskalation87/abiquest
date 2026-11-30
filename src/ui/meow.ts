/**
 * Katzenlaut für Prof. Dr. Keet: kurze Aufnahme (public/keet-miau.mp3, ~0,75 s, 9 kB).
 * Je nach angezeigtem Laut leicht andere Tonhöhe, damit es nicht immer gleich klingt.
 *
 * iOS lässt Töne erst nach einer Berührung zu: `installAudioUnlock()` schaltet den
 * Audio-Kontext bei der ersten Berührung frei und lädt den Laut vor. Ist der
 * Stumm-Schalter des iPhones aktiv, bleibt es still (Vorgabe von iOS).
 */
type Ctor = typeof AudioContext;
let ctx: AudioContext | null = null;
let buffer: Promise<AudioBuffer | null> | null = null;
const URL_MEOW = `${import.meta.env.BASE_URL}keet-miau.mp3`;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const C: Ctor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
  if (!C) return null;
  try { ctx = new C(); } catch { return null; }
  return ctx;
}

function load(a: AudioContext) {
  buffer ??= fetch(URL_MEOW)
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    // Callback-Form: ältere Safari-Versionen kennen die Promise-Variante nicht
    .then((data) => new Promise<AudioBuffer>((res, rej) => a.decodeAudioData(data, res, rej)))
    .catch(() => { buffer = null; return null; });
  return buffer;
}

export function installAudioUnlock() {
  const unlock = () => {
    const a = audio();
    if (!a) return;
    if (a.state === 'suspended') a.resume().catch(() => {});
    // Stiller Mini-Ton: notwendig, damit iOS den Kontext dauerhaft freigibt
    const b = a.createBuffer(1, 1, 22050); const s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(0);
    load(a);
    window.removeEventListener('pointerdown', unlock); window.removeEventListener('touchend', unlock); window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock); window.addEventListener('touchend', unlock); window.addEventListener('keydown', unlock);
}

/** Abspielgeschwindigkeit (= Tonhöhe) je Laut: Frage höher, „Prrr…/Mrrp" tiefer. */
export function meowRate(sound: string) {
  if (/^(Prr|Mrrp)/.test(sound)) return 0.88;
  if (sound.includes('?')) return 1.12;
  if (sound.includes('!')) return 1.06;
  if (/uu|ii/.test(sound)) return 0.95;
  return 1;
}

/** Spielt den Katzenlaut ab (z. B. zu „Mauu…"). Fehler werden ignoriert. */
export async function playMeow(sound = 'Miau', volume = 0.9) {
  window.dispatchEvent(new CustomEvent('aq-meow', { detail: sound }));
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') a.resume().catch(() => {});
  const buf = await load(a);
  if (!buf) return;
  const src = a.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = meowRate(sound);
  const g = a.createGain(); g.gain.value = volume;
  src.connect(g).connect(a.destination);
  src.start();
}
