import { describe, it, expect, vi, afterEach } from 'vitest';
import worker from './cloudflare-worker.js';

const env = { ACCESS_TOKEN: 'geheim', ALLOWED_ORIGINS: 'https://eskalation87.github.io', GEMINI_API_KEY: 'AIza' };
const req = (path, init = {}) => new Request(`https://abiquest-proxy.example.workers.dev${path}`, init);
afterEach(() => vi.unstubAllGlobals());

describe('Cloudflare-Worker-Proxy', () => {
  it('lehnt fehlendes Token und fremde Herkunft ab', async () => {
    expect((await worker.fetch(req('/health'), env)).status).toBe(401);
    expect((await worker.fetch(req('/health', { headers: { origin: 'https://boese.example', 'x-abiquest-token': 'geheim' } }), env)).status).toBe(403);
  });
  it('beantwortet Preflight mit CORS für die App', async () => {
    const r = await worker.fetch(req('/api/chat', { method: 'OPTIONS', headers: { origin: 'https://eskalation87.github.io' } }), env);
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-headers')).toContain('x-abiquest-token');
  });
  it('meldet aktive Anbieter und leitet Chats an Gemini weiter', async () => {
    const h = { origin: 'https://eskalation87.github.io', 'x-abiquest-token': 'geheim' };
    expect(await (await worker.fetch(req('/health', { headers: h }), env)).json()).toEqual({ ok: true, providers: ['gemini'] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hallo' }] } }] }))));
    const r = await worker.fetch(req('/api/chat', { method: 'POST', headers: h, body: JSON.stringify({ provider: 'gemini', messages: [{ role: 'user', content: 'Hi' }] }) }), env);
    expect(r.status).toBe(200);
    expect((await r.json()).text).toBe('Hallo');
    expect(r.headers.get('access-control-allow-origin')).toBe('https://eskalation87.github.io');
  });
});
