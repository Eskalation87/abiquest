// ABIQUEST – optionaler lokaler KI-Proxy (Node ≥ 18, keine Abhängigkeiten)
// API-Schlüssel stehen NUR in server/.env und verlassen diesen Rechner nur Richtung Anbieter.
// Start: npm run proxy   →  http://127.0.0.1:8787
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(dir, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const E = process.env;
const PORT = Number(E.PORT || 8787);
const ALLOWED = (E.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173').split(',').map((s) => s.trim());

const providers = {
  anthropic: E.ANTHROPIC_API_KEY && {
    defaultModel: E.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    async models() {
      const r = await fetch('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' } });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
      return j.data.map((m) => m.id);
    },
    async chat({ model, messages, temperature }) {
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': E.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: 2048, temperature, system, messages: messages.filter((m) => m.role !== 'system') }),
      });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
      return { text: j.content.map((c) => c.text || '').join(''), inTok: j.usage?.input_tokens, outTok: j.usage?.output_tokens };
    },
  },
  openai: E.OPENAI_API_KEY && openaiLike('https://api.openai.com/v1', E.OPENAI_API_KEY, E.OPENAI_MODEL || 'gpt-4o-mini'),
  compatible: E.COMPAT_BASE_URL && openaiLike(E.COMPAT_BASE_URL, E.COMPAT_API_KEY || '', E.COMPAT_MODEL || ''),
  gemini: E.GEMINI_API_KEY && {
    defaultModel: E.GEMINI_MODEL || 'gemini-2.5-flash',
    async models() {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', { headers: { 'x-goog-api-key': E.GEMINI_API_KEY } });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
      return j.models.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => m.name.replace('models/', ''));
    },
    async chat({ model, messages, temperature }) {
      const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const contents = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'x-goog-api-key': E.GEMINI_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ contents, systemInstruction: system ? { parts: [{ text: system }] } : undefined, generationConfig: { temperature } }),
      });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
      return { text: j.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '', inTok: j.usageMetadata?.promptTokenCount, outTok: j.usageMetadata?.candidatesTokenCount };
    },
  },
};

function openaiLike(base, key, defaultModel) {
  const h = { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) };
  return {
    defaultModel,
    async models() {
      const r = await fetch(`${base}/models`, { headers: h }); const j = await r.json();
      if (!r.ok) throw new Error(j.error?.message || r.status);
      return (j.data || []).map((m) => m.id);
    },
    async chat({ model, messages, temperature }) {
      const r = await fetch(`${base}/chat/completions`, { method: 'POST', headers: h, body: JSON.stringify({ model, messages, temperature }) });
      const j = await r.json(); if (!r.ok) throw new Error(j.error?.message || r.status);
      return { text: j.choices?.[0]?.message?.content ?? '', inTok: j.usage?.prompt_tokens, outTok: j.usage?.completion_tokens };
    },
  };
}

const active = Object.entries(providers).filter(([, v]) => v).map(([k]) => k);

const send = (res, code, obj, origin) => {
  res.writeHead(code, {
    'content-type': 'application/json',
    ...(origin && ALLOWED.includes(origin) ? { 'access-control-allow-origin': origin, vary: 'origin' } : {}),
    'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS',
  });
  res.end(JSON.stringify(obj));
};

http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && !ALLOWED.includes(origin)) return send(res, 403, { error: `Origin ${origin} nicht erlaubt (ALLOWED_ORIGINS in .env)` });
  if (req.method === 'OPTIONS') return send(res, 204, {}, origin);
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/health') return send(res, 200, { ok: true, providers: active }, origin);
    if (url.pathname === '/api/models') {
      const p = providers[url.searchParams.get('provider')];
      if (!p) return send(res, 404, { error: 'Anbieter nicht konfiguriert' }, origin);
      return send(res, 200, { models: await p.models(), default: p.defaultModel }, origin);
    }
    if (url.pathname === '/api/chat' && req.method === 'POST') {
      let body = ''; for await (const c of req) { body += c; if (body.length > 2e6) throw new Error('Anfrage zu groß'); }
      const { provider, model, messages, temperature = 0.6 } = JSON.parse(body);
      const p = providers[provider];
      if (!p) return send(res, 404, { error: 'Anbieter nicht konfiguriert' }, origin);
      const m = model || p.defaultModel;
      const out = await p.chat({ model: m, messages, temperature });
      return send(res, 200, { ...out, model: m }, origin);
    }
    send(res, 404, { error: 'not found' }, origin);
  } catch (e) {
    send(res, 502, { error: String(e.message || e) }, origin);
  }
}).listen(PORT, '127.0.0.1', () => console.log(`ABIQUEST-Proxy auf http://127.0.0.1:${PORT} · aktiv: ${active.join(', ') || 'keine (server/.env anlegen)'}`));
