import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { seal, unseal, isSealed, openKeys } from './secrets';
import { allProviders, DEFAULT_AI, ask, saveAIConfig } from './providers';

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
afterEach(() => vi.unstubAllGlobals());

describe('Verschlüsselte Schlüssel', () => {
  it('verschlüsselt und entschlüsselt; Klartext alter Versionen bleibt lesbar', async () => {
    const s = await seal('sk-ant-geheim');
    expect(isSealed(s)).toBe(true);
    expect(s).not.toContain('geheim');
    expect(await unseal(s)).toBe('sk-ant-geheim');
    expect(await unseal('AIza-alt')).toBe('AIza-alt');
    expect(await unseal('enc:kaputt.xx')).toBeUndefined();
    expect(await openKeys({ anthropicKey: s })).toEqual({ anthropic: 'sk-ant-geheim', gemini: undefined, openai: undefined, compatible: undefined });
  });
});

describe('Direkte Anbieter', () => {
  it('Claude: richtige Header, Systemprompt getrennt, schnelles Modell für Karten', async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
      calls.push([url, init]);
      if (url.includes('/v1/models')) return json({ data: [{ id: 'claude-sonnet-5-5' }, { id: 'claude-haiku-5-5' }] });
      return json({ content: [{ type: 'text', text: '[{"front":"F","back":"A"}]' }], usage: { input_tokens: 10, output_tokens: 5 } });
    }));
    const p = allProviders(DEFAULT_AI, { anthropic: 'sk-ant-x' }).find((x) => x.id === 'anthropic')!;
    expect(p.direct).toBe(true);
    const r = await p.chat({ messages: [{ role: 'system', content: 'Sei Tutor' }, { role: 'user', content: 'Hi' }], task: 'cards' });
    expect(r.model).toBe('claude-haiku-5-5');
    const [, init] = calls.find(([u]) => u.endsWith('/v1/messages'))!;
    const h = init.headers as Record<string, string>;
    expect(h['x-api-key']).toBe('sk-ant-x');
    expect(h['anthropic-dangerous-direct-browser-access']).toBe('true');
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe('Sei Tutor');
    expect(body.messages).toEqual([{ role: 'user', content: 'Hi' }]);
    expect(r.inTok).toBe(10);
  });
  it('OpenAI-kompatibel: feste Adresse und Modell, Bearer-Schlüssel', async () => {
    const calls: [string, RequestInit][] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => { calls.push([url, init]); return json({ choices: [{ message: { content: 'Hallo' } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }); }));
    const p = allProviders({ ...DEFAULT_AI, compatBaseUrl: 'https://openrouter.ai/api/v1/', compatModel: 'x/free' }, { compatible: 'or-key' }).find((x) => x.id === 'compatible')!;
    const r = await p.chat({ messages: [{ role: 'user', content: 'Hi' }] });
    expect(r.text).toBe('Hallo');
    expect(calls[0][0]).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect((calls[0][1].headers as Record<string, string>).authorization).toBe('Bearer or-key');
    expect(JSON.parse(calls[0][1].body as string).model).toBe('x/free');
  });
  it('ask() nutzt verschlüsselt gespeicherte Schlüssel und meldet ungültige verständlich', async () => {
    await saveAIConfig({ mode: 'auto', selectedProvider: 'openai', openaiKey: await seal('sk-bad'), geminiKey: undefined, anthropicKey: undefined });
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.includes('openai.com') ? json({ error: { message: 'Incorrect API key' } }, 401) : Promise.reject(new TypeError('offline')))));
    await expect(ask({ messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/OpenAI.*Schlüssel ungültig/);
  });
});
