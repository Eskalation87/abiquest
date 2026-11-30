/** Prof. Dr. Keet – der KI-Tutor von ABIQUEST (rundes Profilbild). */
export const TUTOR_NAME = 'Prof. Dr. Keet';

export function KeetAvatar({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <img src="./keet.jpg" alt={TUTOR_NAME} width={size} height={size} loading="lazy"
      className={`shrink-0 rounded-full object-cover ring-2 ring-violet-500/40 ${className}`} style={{ width: size, height: size }} />
  );
}

/** Kurze Katzenlaute, mit denen Prof. Dr. Keet seine Antworten beginnt. */
export const CAT_SOUNDS = ['Mauu…', 'Miau!', 'Mrrp?', 'Maunz…', 'Prrrr…', 'Miiiau.', 'Mrrau!', 'Mau mau…'];

/** Fester Laut je Nachricht (aus dem Zeitstempel), damit er beim Neuzeichnen nicht wechselt. */
export function catSound(seed: number) {
  return CAT_SOUNDS[Math.abs(Math.floor(seed)) % CAT_SOUNDS.length];
}
