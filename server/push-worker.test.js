import { describe, expect, it } from 'vitest';
import { createECDH, createVerify, randomBytes } from 'node:crypto';
import ece from 'http_ece';
import worker, { dueNow, encryptPayload, localNow, messageFor, vapidHeader, vapidKeys } from './push-worker.js';

const memKV = () => { const m = new Map(); return { get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); }, m }; };
const b64u = (b) => Buffer.from(b).toString('base64url');

describe('Push-Worker', () => {
  it('verschlüsselt nach RFC 8291 – die Referenz-Implementierung kann entschlüsseln', async () => {
    const ua = createECDH('prime256v1'); ua.generateKeys();
    const auth = randomBytes(16);
    const body = await encryptPayload(JSON.stringify({ body: 'Miau!' }), b64u(ua.getPublicKey()), b64u(auth));
    const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: auth });
    expect(JSON.parse(plain.toString())).toEqual({ body: 'Miau!' });
  });

  it('erzeugt einen gültigen VAPID-Token (ES256) für den Push-Dienst', async () => {
    const kv = memKV();
    const v = await vapidKeys(kv);
    expect((await vapidKeys(kv)).publicKey).toBe(v.publicKey); // bleibt gleich
    const h = await vapidHeader('https://web.push.apple.com/abc', v, 'https://eskalation87.github.io/abiquest/');
    const [, jwt, k] = h.match(/^vapid t=([^,]+), k=(.+)$/);
    expect(k).toBe(v.publicKey);
    const [head, payload, sig] = jwt.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url'));
    expect(claims.aud).toBe('https://web.push.apple.com');
    expect(claims.sub).toMatch(/^https:/);
    const { createPublicKey } = await import('node:crypto');
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: v.privateJwk.x, y: v.privateJwk.y }, format: 'jwk' });
    const ok = createVerify('SHA256').update(`${head}.${payload}`).verify({ key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
    expect(ok).toBe(true);
  });

  it('Zeitplan: zur Uhrzeit, einmal am Tag, nicht wenn schon gelernt, nicht nachts', () => {
    const at = (iso) => new Date(iso);
    const s = { tz: 'Europe/Berlin', time: '18:00', days: [1, 2, 3, 4, 5, 6, 7], onlyIfIdle: true };
    expect(localNow('Europe/Berlin', at('2026-12-01T17:00:00Z'))).toEqual({ date: '2026-12-01', minutes: 18 * 60, weekday: 2 });
    expect(dueNow(s, at('2026-12-01T16:45:00Z'))).toBe(false); // 17:45
    expect(dueNow(s, at('2026-12-01T17:00:00Z'))).toBe(true); // 18:00
    expect(dueNow({ ...s, lastSent: '2026-12-01' }, at('2026-12-01T17:15:00Z'))).toBe(false);
    expect(dueNow({ ...s, lastStudied: '2026-12-01' }, at('2026-12-01T17:15:00Z'))).toBe(false);
    expect(dueNow({ ...s, onlyIfIdle: false, lastStudied: '2026-12-01' }, at('2026-12-01T17:15:00Z'))).toBe(true);
    expect(dueNow(s, at('2026-12-01T22:00:00Z'))).toBe(false); // 23:00
    expect(dueNow({ ...s, days: [6, 7] }, at('2026-12-01T17:00:00Z'))).toBe(false); // Dienstag
  });

  it('Nachricht ist nur ein Katzenlaut; nach 3 Tagen ohne Lernen dringlicher', () => {
    const m = messageFor({ tz: 'Europe/Berlin', lastStudied: '2026-11-30' }, new Date('2026-12-01T17:00:00Z'));
    expect(m.title).toBe('Prof. Dr. Keet');
    expect(m.body.length).toBeLessThan(20);
    expect(messageFor({ tz: 'Europe/Berlin', lastStudied: '2026-11-25' }, new Date('2026-12-01T17:00:00Z')).body).toMatch(/MIAU|uuuu|🥺/);
  });

  it('Anmeldung: nur echte Push-Dienste, nur erlaubte Herkunft; Cron schickt und merkt sich den Tag', async () => {
    const kv = memKV();
    const env = { SUBS: kv, ALLOWED_ORIGINS: 'https://eskalation87.github.io' };
    const call = (path, body, origin = 'https://eskalation87.github.io') => worker.fetch(new Request(`https://w.dev${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
    const ua = createECDH('prime256v1'); ua.generateKeys();
    const subscription = { endpoint: 'https://web.push.apple.com/QX1', keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(randomBytes(16)) } };
    expect((await call('/push/subscribe', { subscription: { ...subscription, endpoint: 'https://evil.example/x' } })).status).toBe(400);
    expect((await call('/push/subscribe', { subscription }, 'https://fremd.example')).status).toBe(403);
    expect((await call('/push/subscribe', { subscription, time: '00:00', tz: 'Europe/Berlin' })).status).toBe(200);

    const sent = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u, init) => { sent.push({ u, init }); return new Response(null, { status: 201 }); };
    try {
      const ev = { scheduledTime: Date.parse('2026-12-01T17:00:00Z') };
      await worker.scheduled(ev, env);
      await worker.scheduled(ev, env); // zweiter Lauf am selben Tag: nichts
    } finally { globalThis.fetch = realFetch; }
    expect(sent).toHaveLength(1);
    expect(sent[0].u).toBe(subscription.endpoint);
    expect(sent[0].init.headers['content-encoding']).toBe('aes128gcm');
    const msg = JSON.parse(ece.decrypt(Buffer.from(sent[0].init.body), { version: 'aes128gcm', privateKey: ua, authSecret: Buffer.from(subscription.keys.auth, 'base64url') }).toString());
    expect(msg.title).toBe('Prof. Dr. Keet');

    expect((await call('/push/unsubscribe', { endpoint: subscription.endpoint })).status).toBe(200);
    expect(JSON.parse(kv.m.get('subs'))).toEqual([]);
  });
});
