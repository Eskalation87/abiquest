/**
 * Lern-Erinnerungen per Web-Push. Der Push-Server (server/push-worker.js, Cloudflare)
 * schickt zur gewählten Uhrzeit einen Katzenlaut von Prof. Dr. Keet.
 * Einstellungen gelten je Gerät (localStorage), nicht je Profil.
 */
export interface PushPrefs { enabled: boolean; time: string; days: number[]; onlyIfIdle: boolean; url?: string }

const KEY = 'aq-push';
const STUDIED = 'aq-push-studied';
export const DEFAULT_PUSH: PushPrefs = { enabled: false, time: '18:00', days: [1, 2, 3, 4, 5, 6, 7], onlyIfIdle: true };

export function pushPrefs(): PushPrefs {
  try { return { ...DEFAULT_PUSH, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULT_PUSH; }
}
const savePrefs = (p: PushPrefs) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* ignorieren */ } };

/** Adresse des Push-Servers: beim Bauen hinterlegt oder in den Einstellungen eingetragen. */
export function pushServer(p = pushPrefs()): string {
  return (p.url || import.meta.env.VITE_PUSH_URL || '').replace(/\/+$/, '');
}

export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Warum Erinnerungen hier (noch) nicht gehen – oder null, wenn alles bereit ist. */
export function pushBlocker(): string | null {
  if (isIOS() && !isStandalone()) return 'ios-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (!pushServer()) return 'no-server';
  return null;
}

const b64uToBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

async function post(path: string, body: unknown) {
  const r = await fetch(`${pushServer()}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Push-Server: HTTP ${r.status}`);
  return j;
}

/** Service Worker holen (bei Bedarf registrieren) – nie endlos warten. */
async function swReady(): Promise<ServiceWorkerRegistration> {
  if (!(await navigator.serviceWorker.getRegistration())) await navigator.serviceWorker.register('./sw.js');
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Hintergrund-Dienst der App startet nicht – App neu öffnen.')), 10000)),
  ]);
}

async function currentSubscription() {
  return (await swReady()).pushManager.getSubscription();
}

/** Erinnerungen einschalten bzw. Einstellungen übertragen. Muss durch einen Tipp ausgelöst werden (iOS). */
export async function enablePush(prefs: Omit<PushPrefs, 'enabled'>) {
  savePrefs({ ...pushPrefs(), ...prefs });
  const blocker = pushBlocker();
  if (blocker) throw new Error(blocker);
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') throw new Error('denied');
  const reg = await swReady();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const { publicKey } = await (await fetch(`${pushServer()}/push/key`)).json();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(publicKey) });
  }
  await post('/push/subscribe', { subscription: sub.toJSON(), time: prefs.time, days: prefs.days, onlyIfIdle: prefs.onlyIfIdle, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  savePrefs({ ...pushPrefs(), ...prefs, enabled: true });
}

export async function disablePush() {
  const sub = await currentSubscription().catch(() => null);
  if (sub) { await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  savePrefs({ ...pushPrefs(), enabled: false });
}

export async function testPush() {
  const sub = await currentSubscription();
  if (!sub) throw new Error('Erinnerungen sind auf diesem Gerät nicht eingeschaltet.');
  await post('/push/test', { endpoint: sub.endpoint });
}

/** Meldet dem Server „heute gelernt" (höchstens einmal am Tag), damit keine unnötige Erinnerung kommt. */
export function reportStudied() {
  const p = pushPrefs();
  if (!p.enabled || !pushServer()) return;
  const today = localDate();
  try { if (localStorage.getItem(STUDIED) === today) return; } catch { /* ignorieren */ }
  currentSubscription().then((sub) => sub && post('/push/studied', { endpoint: sub.endpoint, date: today }))
    .then(() => { try { localStorage.setItem(STUDIED, today); } catch { /* ignorieren */ } })
    .catch(() => {});
}
