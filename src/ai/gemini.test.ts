import { describe, it, expect, vi, afterEach } from 'vitest';
import { geminiChat, cleanKey } from './providers';

const ok = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
afterEach(() => vi.unstubAllGlobals());

describe('Gemini direkt', () => {
  it('sendet Systemprompt + Verlauf und liest die Antwort', async () => {
    const f = vi.fn((_url: string, _init?: RequestInit) => ok({ candidates: [{ content: { parts: [{ text: 'Hallo' }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 } }));
    vi.stubGlobal('fetch', f);
    const r = await geminiChat('KEY', { messages: [{ role: 'system', content: 'Sei Tutor' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hey' }, { role: 'user', content: 'Frage' }] });
    expect(r.text).toBe('Hallo');
    expect(r.model).toBe('gemini-2.5-flash');
    const [url, init] = f.mock.calls[0];
    expect(url).toContain('models/gemini-2.5-flash:generateContent');
    expect((init!.headers as Record<string, string>)['x-goog-api-key']).toBe('KEY');
    const body = JSON.parse(init!.body as string);
    expect(body.systemInstruction.parts[0].text).toBe('Sei Tutor');
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
  });
  it('weicht bei Limit auf das nächste Modell aus', async () => {
    const f = vi.fn()
      .mockImplementationOnce(() => ok({ error: { message: 'Quota exceeded' } }, 429))
      .mockImplementationOnce(() => ok({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }));
    vi.stubGlobal('fetch', f);
    const r = await geminiChat('KEY', { messages: [{ role: 'user', content: 'x' }] });
    expect(r.model).toBe('gemini-flash-latest');
  });
  it('bricht bei ungültigem Schlüssel sofort mit klarer Meldung ab', async () => {
    const f = vi.fn(() => ok({ error: { message: 'API key not valid. Please pass a valid API key.' } }, 400));
    vi.stubGlobal('fetch', f);
    await expect(geminiChat('BAD', { messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/Schlüssel ungültig/);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('bereinigt eingefügte Schlüssel', () => {
    expect(cleanKey(' "AIza abc\n" ')).toBe('AIzaabc');
  });
});
