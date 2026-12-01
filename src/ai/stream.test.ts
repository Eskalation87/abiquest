import { afterEach, describe, expect, it, vi } from 'vitest';
import { geminiChat } from './providers';

afterEach(() => vi.unstubAllGlobals());
const enc = new TextEncoder();
const sse = (chunks: string[], status = 200) => Promise.resolve(new Response(new ReadableStream({
  start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)); c.close(); },
}), { status, headers: { 'content-type': 'text/event-stream' } }));
const ev = (text: string, extra = {}) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }], ...extra })}\r\n\r\n`;

describe('Gemini-Streaming', () => {
  it('liefert Teiltexte live und am Ende die ganze Antwort – auch bei zerschnittenen Paketen', async () => {
    const all = ev('**Kurz & ') + ev('einfach:** Eine Zelle ') + ev('ist wie ein Haus.', { usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 9 } });
    const f = vi.fn((url: string) => { expect(url).toContain(':streamGenerateContent?alt=sse'); return sse([all.slice(0, 17), all.slice(17, 90), all.slice(90)]); });
    vi.stubGlobal('fetch', f);
    const seen: string[] = [];
    const r = await geminiChat('K', { model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'Was ist eine Zelle?' }], onDelta: (t) => seen.push(t) });
    expect(r.text).toBe('**Kurz & einfach:** Eine Zelle ist wie ein Haus.');
    expect(seen).toEqual(['**Kurz & ', '**Kurz & einfach:** Eine Zelle ', '**Kurz & einfach:** Eine Zelle ist wie ein Haus.']);
    expect(r.outTok).toBe(9);
  });
  it('fällt ohne Streaming-Unterstützung auf die normale Anfrage zurück', async () => {
    const f = vi.fn((url: string) => url.includes('stream')
      ? Promise.resolve(new Response(null, { status: 200 }))
      : Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Antwort' }] } }] }))));
    vi.stubGlobal('fetch', f);
    const seen: string[] = [];
    const r = await geminiChat('K', { model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'x' }], onDelta: (t) => seen.push(t) });
    expect(r.text).toBe('Antwort');
    expect(seen).toEqual(['']);
  });
  it('ungültiger Schlüssel beim Streaming bricht sofort ab', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 }))));
    await expect(geminiChat('BAD', { model: 'gemini-3.8-flash', messages: [{ role: 'user', content: 'x' }], onDelta: () => {} })).rejects.toThrow(/Schlüssel ungültig/);
  });
});
