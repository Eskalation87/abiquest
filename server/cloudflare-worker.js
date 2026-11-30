// ABIQUEST – KI-Proxy als Cloudflare Worker (kostenloser Tarif reicht für den Privatgebrauch).
// API-Schlüssel liegen als „Secrets" bei Cloudflare – nicht auf dem Handy, nicht im App-Code.
// Gleiche Schnittstelle wie server/proxy.mjs: GET /health · GET /api/models?provider= · POST /api/chat
// Anleitung: docs/CLOUDFLARE.md
//
// Secrets/Variablen (Worker → Settings → Variables and Secrets):
//   ACCESS_TOKEN       Pflicht: eigenes Passwort, das die App mitschickt (schützt vor fremder Nutzung)
//   ALLOWED_ORIGINS    z. B. https://eskalation87.github.io
//   GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY   mindestens einer
//   COMPAT_BASE_URL, COMPAT_API_KEY, COMPAT_MODEL         optional (OpenRouter, Groq …)
//   *_MODEL            optional: Standardmodell je Anbieter

const json = (obj, status, cors) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...cors } });

function providers(E) {
  const openaiLike = (base, key, defaultModel) => {
    const h = { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) };
    return {
      defaultModel,
      async models() { const r = await fetch(`${base}/models`, { headers: h }); const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status); return (j.data || []).map((m) => m.id); },
      async chat({ model, messages, temperature }) {
        const r = await fetch(`${base}/chat/completions`, { method: 'POST', headers: h, body: JSON.stringify({ model, messages, temperature }) });
        const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
        return { text: j.choices?.[0]?.message?.content ?? '', inTok: j.usage?.prompt_tokens, outTok: j.usage?.completion_tokens };
      },
    };
  };
  return {
    anthropic: E.ANTHROPIC_API_KEY && {
      defaultModel: E.ANTHROPIC_MODEL || '',
      async models() {
        const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' } });
        const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status); return j.data.map((m) => m.id);
      },
      async chat({ model, messages, temperature }) {
        const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST', headers: { 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model, max_tokens: 4096, temperature, ...(system ? { system } : {}), messages: messages.filter((m) => m.role !== 'system') }),
        });
        const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
        return { text: j.content.map((c) => c.text || '').join(''), inTok: j.usage?.input_tokens, outTok: j.usage?.output_tokens };
      },
    },
    openai: E.OPENAI_API_KEY && openaiLike('https://api.openai.com/v1', E.OPENAI_API_KEY, E.OPENAI_MODEL || ''),
    compatible: E.COMPAT_BASE_URL && openaiLike(E.COMPAT_BASE_URL.replace(/\/$/, ''), E.COMPAT_API_KEY || '', E.COMPAT_MODEL || ''),
    gemini: E.GEMINI_API_KEY && {
      defaultModel: E.GEMINI_MODEL || 'gemini-flash-latest',
      async models() {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': E.GEMINI_API_KEY } });
        const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
        return j.models.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace('models/', ''));
      },
      async chat({ model, messages, temperature }) {
        const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
        const contents = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST', headers: { 'x-goog-api-key': E.GEMINI_API_KEY, 'content-type': 'application/json' },
          body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}), generationConfig: { temperature } }),
        });
        const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
        return { text: j.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '', inTok: j.usageMetadata?.promptTokenCount, outTok: j.usageMetadata?.candidatesTokenCount };
      },
    },
  };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const cors = allowed.includes(origin)
      ? { 'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-headers': 'content-type,x-abiquest-token', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
      : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (origin && !allowed.includes(origin)) return json({ error: `Origin ${origin} nicht erlaubt (ALLOWED_ORIGINS)` }, 403, cors);
    if (!env.ACCESS_TOKEN) return json({ error: 'ACCESS_TOKEN fehlt in den Worker-Einstellungen' }, 500, cors);
    if (req.headers.get('x-abiquest-token') !== env.ACCESS_TOKEN) return json({ error: 'Zugangs-Token falsch oder fehlt' }, 401, cors);

    const all = providers(env);
    const active = Object.keys(all).filter((k) => all[k]);
    const url = new URL(req.url);
    try {
      if (url.pathname === '/health') return json({ ok: true, providers: active }, 200, cors);
      if (url.pathname === '/api/models') {
        const p = all[url.searchParams.get('provider')];
        if (!p) return json({ error: 'Anbieter nicht konfiguriert' }, 404, cors);
        return json({ models: await p.models(), default: p.defaultModel }, 200, cors);
      }
      if (url.pathname === '/api/chat' && req.method === 'POST') {
        const body = await req.text();
        if (body.length > 2e6) return json({ error: 'Anfrage zu groß' }, 413, cors);
        const { provider, model, messages, temperature = 0.6 } = JSON.parse(body);
        const p = all[provider];
        if (!p) return json({ error: 'Anbieter nicht konfiguriert' }, 404, cors);
        let m = model || p.defaultModel;
        if (!m) { const list = await p.models(); m = list.find((x) => /sonnet|flash|mini/.test(x)) || list[0]; }
        const out = await p.chat({ model: m, messages, temperature });
        return json({ ...out, model: m }, 200, cors);
      }
      return json({ error: 'not found' }, 404, cors);
    } catch (e) {
      return json({ error: String(e.message || e) }, 502, cors);
    }
  },
};
