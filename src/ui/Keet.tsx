/** Prof. Dr. Keet – der KI-Tutor von ABIQUEST (rundes Profilbild). */
export const TUTOR_NAME = 'Prof. Dr. Keet';

export function KeetAvatar({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <img src="./keet.jpg" alt={TUTOR_NAME} width={size} height={size} loading="lazy"
      className={`shrink-0 rounded-full object-cover ring-2 ring-violet-500/40 ${className}`} style={{ width: size, height: size }} />
  );
}
