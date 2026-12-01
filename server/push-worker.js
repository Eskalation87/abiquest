// ABIQUEST – Lern-Erinnerungen per Web-Push (Cloudflare Worker, kostenloser Tarif).
// Prof. Dr. Keet ruft zum Lernen: Mitteilung nur mit „Miau!", „Mau…" usw.
//
// Ablauf: Die App meldet ihr Gerät an (Uhrzeit, Wochentage, Zeitzone). Ein Cron-Trigger läuft
// alle 15 Minuten und schickt die Erinnerung, sobald die Uhrzeit erreicht ist – auf Wunsch nur,
// wenn an dem Tag noch nicht gelernt wurde. Die App meldet Lernen mit /push/studied.
//
// Bindungen: KV-Namespace SUBS. Variablen: ALLOWED_ORIGINS (z. B. https://eskalation87.github.io),
// VAPID_SUBJECT (optional). Die VAPID-Schlüssel erzeugt der Worker beim ersten Aufruf selbst
// und legt sie im eigenen KV ab. Einrichtung: docs/PUSH.md

export const CAT_SOUNDS = ['Miau!', 'Mau…', 'Miauuu?', 'Mrrp?', 'Mau mau…', 'Miiiau!', 'Prrrr… Miau!'];
const IDLE_SOUNDS = ['Miauuuuu?!', 'MIAU!', 'Mau…? 🥺'];
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const MAX_SUBS = 50;

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };

// ---------- VAPID ----------
export async function vapidKeys(kv) {
  const stored = await kv.get('vapid', 'json');
  if (stored) return stored;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const v = { publicKey: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), privateJwk: await crypto.subtle.exportKey('jwk', kp.privateKey) };
  await kv.put('vapid', JSON.stringify(v));
  return v;
}

export async function vapidHeader(endpoint, vapid, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', vapid.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${vapid.publicKey}`;
}

// ---------- Verschlüsselung nach RFC 8291 (aes128gcm) ----------
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}

export async function encryptPayload(text, p256dh, auth, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const uaPublic = unb64u(p256dh);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(unb64u(auth), shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export async function sendPush(sub, payload, vapid, subject) {
  const body = await encryptPayload(JSON.stringify(payload), sub.keys.p256dh, sub.keys.auth);
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: { authorization: await vapidHeader(sub.endpoint, vapid, subject), ttl: '43200', urgency: 'normal', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', topic: 'keet' },
    body,
  });
}

// ---------- Zeitplan ----------
/** Ortszeit in der Zeitzone des Geräts: Datum (JJJJ-MM-TT), Minuten seit Mitternacht, Wochentag 1=Mo … 7=So. */
export function localNow(tz, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz || 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  const wd = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[p.weekday];
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute, weekday: wd };
}

const toMin = (hhmm) => { const [h, m] = String(hhmm || '18:00').split(':').map(Number); return h * 60 + (m || 0); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** Soll dieses Gerät jetzt gerufen werden? Spätestens bis 22:30 Uhr, nie doppelt am Tag. */
export function dueNow(sub, now = new Date()) {
  const l = localNow(sub.tz, now);
  if (sub.paused) return false;
  if (sub.lastSent === l.date) return false;
  if (!(sub.days ?? [1, 2, 3, 4, 5, 6, 7]).includes(l.weekday)) return false;
  if (l.minutes < toMin(sub.time) || l.minutes > 22 * 60 + 30) return false;
  if (sub.onlyIfIdle !== false && sub.lastStudied === l.date) return false;
  return true;
}

export function messageFor(sub, now = new Date()) {
  const today = localNow(sub.tz, now).date;
  const idle = sub.lastStudied ? daysBetween(sub.lastStudied, today) : 0;
  const pool = idle >= 3 ? IDLE_SOUNDS : CAT_SOUNDS;
  return { title: 'Prof. Dr. Keet', body: pool[Math.floor(Math.random() * pool.length)], url: './?go=cards' };
}

// ---------- Speicher ----------
async function loadSubs(kv) { return (await kv.get('subs', 'json')) ?? []; }
async function saveSubs(kv, subs) { await kv.put('subs', JSON.stringify(subs)); }

const cors = (origin, env) => {
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = !allowed.length || allowed.includes(origin);
  return { ok, headers: { 'access-control-allow-origin': ok ? origin || '*' : 'null', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' } };
};
const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });

function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname) && typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string';
  } catch { return false; }
}
const subject = (env) => env.VAPID_SUBJECT || 'https://eskalation87.github.io/abiquest/';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const c = cors(req.headers.get('origin'), env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c.headers });
    if (!c.ok) return json({ error: 'Herkunft nicht erlaubt' }, 403, c.headers);
    const kv = env.SUBS;
    try {
      if (url.pathname === '/health') return json({ ok: true, service: 'abiquest-push' }, 200, c.headers);
      if (url.pathname === '/push/key') return json({ publicKey: (await vapidKeys(kv)).publicKey }, 200, c.headers);
      if (req.method !== 'POST') return json({ error: 'nicht gefunden' }, 404, c.headers);
      const b = await req.json();
      const subs = await loadSubs(kv);
      const i = subs.findIndex((s) => s.endpoint === (b.subscription?.endpoint ?? b.endpoint));

      if (url.pathname === '/push/subscribe') {
        if (!validSub(b.subscription ?? {})) return json({ error: 'ungültige Anmeldung' }, 400, c.headers);
        const entry = {
          endpoint: b.subscription.endpoint, keys: b.subscription.keys,
          time: /^\d{1,2}:\d{2}$/.test(b.time) ? b.time : '18:00', tz: String(b.tz || 'Europe/Berlin').slice(0, 60),
          days: Array.isArray(b.days) ? b.days.filter((d) => d >= 1 && d <= 7) : [1, 2, 3, 4, 5, 6, 7],
          onlyIfIdle: b.onlyIfIdle !== false, paused: !!b.paused,
          lastSent: i >= 0 ? subs[i].lastSent : undefined, lastStudied: i >= 0 ? subs[i].lastStudied : undefined,
        };
        if (i >= 0) subs[i] = entry; else { if (subs.length >= MAX_SUBS) return json({ error: 'zu viele Geräte' }, 429, c.headers); subs.push(entry); }
        await saveSubs(kv, subs);
        return json({ ok: true }, 200, c.headers);
      }
      if (i < 0) return json({ error: 'Gerät nicht angemeldet' }, 404, c.headers);
      if (url.pathname === '/push/unsubscribe') { subs.splice(i, 1); await saveSubs(kv, subs); return json({ ok: true }, 200, c.headers); }
      if (url.pathname === '/push/studied') {
        const d = /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : localNow(subs[i].tz).date;
        if (subs[i].lastStudied !== d) { subs[i].lastStudied = d; await saveSubs(kv, subs); }
        return json({ ok: true }, 200, c.headers);
      }
      if (url.pathname === '/push/test') {
        const r = await sendPush(subs[i], { title: 'Prof. Dr. Keet', body: 'Miau! 🐾', url: './' }, await vapidKeys(kv), subject(env));
        return json({ ok: r.ok, status: r.status }, r.ok ? 200 : 502, c.headers);
      }
      return json({ error: 'nicht gefunden' }, 404, c.headers);
    } catch (e) {
      return json({ error: String(e?.message ?? e) }, 500, c.headers);
    }
  },

  async scheduled(event, env) {
    const kv = env.SUBS;
    const subs = await loadSubs(kv);
    const now = new Date(event?.scheduledTime ?? Date.now());
    const due = subs.filter((s) => dueNow(s, now));
    if (!due.length) return;
    const vapid = await vapidKeys(kv);
    const gone = new Set();
    await Promise.all(due.map(async (s) => {
      const r = await sendPush(s, messageFor(s, now), vapid, subject(env)).catch(() => null);
      if (r && (r.status === 404 || r.status === 410)) gone.add(s.endpoint); // Gerät abgemeldet
      else if (r?.ok) s.lastSent = localNow(s.tz, now).date;
    }));
    await saveSubs(kv, subs.filter((s) => !gone.has(s.endpoint)));
  },
};
