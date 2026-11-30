/**
 * Kurze Katzenlaute für Prof. Dr. Keet – vollständig im Browser erzeugt (Web Audio),
 * daher keine Audiodateien und kein Download nötig.
 *
 * iOS lässt Töne erst nach einer Berührung zu: `installAudioUnlock()` schaltet den
 * Audio-Kontext bei der ersten Berührung frei. Ist der Stumm-Schalter des iPhones aktiv,
 * bleibt es still (Vorgabe von iOS).
 */
import { CAT_SOUNDS } from './Keet';

type Ctor = typeof AudioContext;
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const C: Ctor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
  if (!C) return null;
  try { ctx = new C(); } catch { return null; }
  return ctx;
}

export function installAudioUnlock() {
  const unlock = () => {
    const a = audio();
    if (!a) return;
    if (a.state === 'suspended') a.resume().catch(() => {});
    // Stiller Mini-Ton: notwendig, damit iOS den Kontext dauerhaft freigibt
    const b = a.createBuffer(1, 1, 22050); const s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(0);
    window.removeEventListener('pointerdown', unlock); window.removeEventListener('touchend', unlock); window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock); window.addEventListener('touchend', unlock); window.addEventListener('keydown', unlock);
}

/** Klangparameter je Laut: Tonhöhenverlauf (Hz), Dauer (s), Schnurren. */
export function meowParams(sound: string) {
  const purr = /^(Prr|Mrrp)/.test(sound);
  const question = sound.includes('?');
  const long = /iiii|uu|…/.test(sound);
  const excited = sound.includes('!');
  const base = excited ? 560 : 480;
  return {
    purr,
    duration: purr ? 0.7 : long ? 0.6 : 0.38,
    pitch: question ? [base, base * 1.25, base * 1.7] : [base, base * 1.6, base * 1.05],
  };
}

/** Spielt den passenden Katzenlaut (z. B. „Mauu…") ab. Fehler werden ignoriert. */
export function playMeow(sound: string = CAT_SOUNDS[0], volume = 0.22) {
  const a = audio();
  if (!a) return;
  if (a.state === 'suspended') a.resume().catch(() => {});
  const { purr, duration: d, pitch } = meowParams(sound);
  const t = a.currentTime + 0.02;
  const out = a.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(volume, t + 0.05);
  out.gain.setValueAtTime(volume, t + d * 0.7);
  out.gain.exponentialRampToValueAtTime(0.0001, t + d);
  out.connect(a.destination);

  if (purr) {
    // Schnurren: tiefer Ton, schnell in der Lautstärke moduliert
    const o = a.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 95;
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const am = a.createGain(); am.gain.value = 0.5;
    const lfo = a.createOscillator(); lfo.frequency.value = 24;
    const depth = a.createGain(); depth.gain.value = 0.5;
    lfo.connect(depth).connect(am.gain);
    o.connect(lp).connect(am).connect(out);
    o.start(t); lfo.start(t); o.stop(t + d + 0.05); lfo.stop(t + d + 0.05);
    return;
  }
  // Miauen: Sägezahn mit Tonhöhenbogen durch wanderndes Formant-Filter („i-a-u")
  const o = a.createOscillator(); o.type = 'sawtooth';
  o.frequency.setValueAtTime(pitch[0], t);
  o.frequency.linearRampToValueAtTime(pitch[1], t + d * 0.35);
  o.frequency.linearRampToValueAtTime(pitch[2], t + d);
  const vib = a.createOscillator(); vib.frequency.value = 6;
  const vibDepth = a.createGain(); vibDepth.gain.value = 12;
  vib.connect(vibDepth).connect(o.frequency);
  const f1 = a.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 3;
  f1.frequency.setValueAtTime(900, t);
  f1.frequency.linearRampToValueAtTime(1900, t + d * 0.35);
  f1.frequency.linearRampToValueAtTime(800, t + d);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
  o.connect(f1).connect(lp).connect(out);
  o.start(t); vib.start(t); o.stop(t + d + 0.05); vib.stop(t + d + 0.05);
}
