import { describe, it, expect, vi, afterEach } from 'vitest';
import { geminiChat, cleanKey, rankGeminiModels } from './providers';

const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));
const LIST = { models: [
  { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-3.8-flash-image', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-3.8-flash-lite', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
] };
afterEach(() => vi.unstubAllGlobals());

describe('Gemini direkt', () => {
  it('sortiert neueste Flash-Modelle zuerst und schließt Bild/Embedding aus', () => {
    expect(rankGeminiModels(['gemini-2.5-flash', 'gemini-3.8-flash-lite', 'gemini-3.8-flash', 'gemini-3.8-flash-image', 'gemini-2.5-pro']))
      .toEqual(['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.8-flash-lite', 'gemini-2.5-pro']);
  });
  it('sendet Systemprompt + Verlauf und nimmt das beste verfügbare Modell', async () => {
    const f = vi.fn((url: string, _init?: RequestInit) => url.includes('/models?') ? json(LIST) : json({ candidates: [{ content: { parts: [{ text: 'Hallo' }] } }] }));
    vi.stubGlobal('fetch', f);
    const r = await geminiChat('KEY', { messages: [{ role: 'system', content: 'Sei Tutor' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hey' }, { role: 'user', content: 'Frage' }] });
    expect(r.text).toBe('Hallo');
    expect(r.model).toBe('gemini-3.8-flash');
    const call = f.mock.calls.find((c) => String(c[0]).includes(":generateContent")) as unknown as [string, RequestInit];
    expect(String(call[0])).toContain('models/gemini-3.8-flash:generateContent');
    const body = JSON.parse(call[1].body as string);
    expect(body.systemInstruction.parts[0].text).toBe('Sei Tutor');
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
  });
  it('weicht bei Limit, 404 oder 503 auf das nächste Modell aus', async () => {
    let n = 0;
    const f = vi.fn((url: string) => {
      if (url.includes('/models?')) return json(LIST);
      n++;
      return n === 1 ? json({ error: { message: 'quota' } }, 429) : json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
    });
    vi.stubGlobal('fetch', f);
    const r = await geminiChat('KEY2', { messages: [{ role: 'user', content: 'x' }] });
    expect(r.model).toBe('gemini-2.5-flash');
  });
  it('bricht bei ungültigem Schlüssel sofort mit klarer Meldung ab', async () => {
    const f = vi.fn(() => json({ error: { message: 'API key not valid. Please pass a valid API key.' } }, 400));
    vi.stubGlobal('fetch', f);
    await expect(geminiChat('BAD', { messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/Schlüssel ungültig/);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('bereinigt eingefügte Schlüssel', () => {
    expect(cleanKey(' "AIza abc\n" ')).toBe('AIzaabc');
  });
});

describe('Gemini Zeitlimit', () => {
  it('bricht hängende Anfragen ab und meldet eine Zeitüberschreitung', async () => {
    const f = vi.fn((url: string, init?: RequestInit) => url.includes('/models?')
      ? json(LIST)
      : new Promise<Response>((_, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))));
    vi.stubGlobal('fetch', f);
    await expect(geminiChat('KEY3', { messages: [{ role: 'user', content: 'x' }] }, 50)).rejects.toThrow(/Zeitüberschreitung/);
  });
});

describe('Gemini Modellwahl', () => {
  it('merkt sich das funktionierende Modell und fragt es beim nächsten Mal direkt', async () => {
    const { saveAIConfig, getAIConfig } = await import('./providers');
    await saveAIConfig({ geminiKey: 'K9', geminiModel: undefined, geminiBlocked: [] });
    // 3.8-flash nicht mehr verfügbar (404), 2.5-flash antwortet
    const f = vi.fn((url: string) => {
      if (url.includes('/models?')) return json(LIST);
      if (url.includes('gemini-3.8-flash:')) return json({ error: { message: 'no longer available' } }, 404);
      return json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
    });
    vi.stubGlobal('fetch', f);
    const r1 = await geminiChat('K9', { messages: [{ role: 'user', content: 'x' }] });
    expect(['gemini-2.5-flash', 'gemini-3.8-flash-lite']).toContain(r1.model);
    const cfg = await getAIConfig();
    expect(cfg.geminiModel).toBe(r1.model);
    expect(cfg.geminiBlocked).toContain('gemini-3.8-flash');
    f.mockClear();
    const r2 = await geminiChat('K9', { messages: [{ role: 'user', content: 'y' }] });
    expect(r2.model).toBe(r1.model);
    expect(f).toHaveBeenCalledTimes(1); // nur eine Anfrage, keine Suche
  });
  it('ignoriert Denk-Teile in der Antwort', async () => {
    vi.stubGlobal('fetch', vi.fn((url: string) => url.includes('/models?') ? json(LIST)
      : json({ candidates: [{ content: { parts: [{ text: 'intern', thought: true }, { text: 'Antwort' }] } }] })));
    const r = await geminiChat('K10', { messages: [{ role: 'user', content: 'x' }] });
    expect(r.text).toBe('Antwort');
  });
});

describe('Gemini Denk-Einstellung', () => {
  it('sendet niedrigen Denkaufwand und fällt bei Ablehnung ohne zurück', async () => {
    const { saveAIConfig } = await import('./providers');
    await saveAIConfig({ geminiKey: 'K11', geminiModel: 'gemini-3.8-flash', geminiBlocked: [] });
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => {
      const b = JSON.parse(init!.body as string); bodies.push(b);
      return b.generationConfig.thinkingConfig
        ? json({ error: { message: 'Invalid JSON payload received. Unknown name "thinkingLevel" at generation_config.thinking_config' } }, 400)
        : json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
    }));
    const r = await geminiChat('K11', { messages: [{ role: 'user', content: 'x' }] });
    expect(r.text).toBe('OK');
    expect((bodies[0].generationConfig as { thinkingConfig: unknown }).thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect((bodies[1].generationConfig as { thinkingConfig?: unknown }).thinkingConfig).toBeUndefined();
  });
});

describe('Gemini JSON-Schema', () => {
  it('sendet bei Karten ein Schema und ein langes Zeitlimit; lehnt das Modell ab, wird ohne wiederholt', async () => {
    const { saveAIConfig, CARD_SCHEMA } = await import('./providers');
    await saveAIConfig({ geminiKey: 'K12', geminiModel: 'gemini-2.0-flash', geminiBlocked: [] });
    const bodies: Record<string, { responseSchema?: unknown }>[] = [];
    vi.stubGlobal('fetch', vi.fn((_u: string, init?: RequestInit) => {
      const b = JSON.parse(init!.body as string); bodies.push(b);
      return b.generationConfig.responseSchema
        ? json({ error: { message: 'Invalid JSON payload: response_schema not supported' } }, 400)
        : json({ candidates: [{ content: { parts: [{ text: '[{"front":"F","back":"A"}]' }] } }] });
    }));
    const r = await geminiChat('K12', { messages: [{ role: 'user', content: 'x' }], task: 'cards', json: { schema: CARD_SCHEMA } });
    expect(r.text).toContain('front');
    expect(bodies[0].generationConfig.responseSchema).toBeTruthy();
    expect(bodies[1].generationConfig.responseSchema).toBeUndefined();
  });
});

describe('Gemini Überlastung', () => {
  const LIST2 = { models: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'].map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) };
  it('fragt auch ein Lite-Modell und nimmt es, wenn die anderen überlastet sind', async () => {
    const { saveAIConfig } = await import('./providers');
    await saveAIConfig({ geminiKey: 'K20', geminiModel: undefined, geminiBlocked: [] });
    vi.stubGlobal('fetch', vi.fn((url: string) => url.includes('/models?') ? json(LIST2)
      : url.includes('lite') ? json({ candidates: [{ content: { parts: [{ text: 'Lite OK' }] } }] })
        : json({ error: { message: 'This model is currently experiencing high demand.' } }, 503)));
    const r = await geminiChat('K20', { messages: [{ role: 'user', content: 'x' }] });
    expect(r.model).toBe('gemini-3.5-flash-lite');
  });
  it('wartet bei Überlastung und versucht es erneut', async () => {
    const { saveAIConfig } = await import('./providers');
    await saveAIConfig({ geminiKey: 'K21', geminiModel: undefined, geminiBlocked: [] });
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((url: string) => {
      if (url.includes('/models?')) return json(LIST2);
      calls++;
      return calls <= 4 ? json({ error: { message: 'high demand' } }, 503) : json({ candidates: [{ content: { parts: [{ text: 'Zweiter Versuch' }] } }] });
    }));
    const r = await geminiChat('K21', { messages: [{ role: 'user', content: 'x' }] });
    expect(r.text).toBe('Zweiter Versuch');
    expect(calls).toBeGreaterThan(4);
  }, 20000);
  it('meldet anhaltende Überlastung verständlich', async () => {
    const { saveAIConfig } = await import('./providers');
    await saveAIConfig({ geminiKey: 'K22', geminiModel: undefined, geminiBlocked: [] });
    vi.stubGlobal('fetch', vi.fn((url: string) => url.includes('/models?') ? json(LIST2) : json({ error: { message: 'high demand' } }, 503)));
    await expect(geminiChat('K22', { messages: [{ role: 'user', content: 'x' }] })).rejects.toThrow(/überlastet.*nicht an der App/);
  }, 30000);
});
