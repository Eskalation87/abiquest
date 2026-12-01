import { db } from '../db/db';
import type { AIConfig, AITask, UsageEntry } from '../db/types';
import { openKeys, unseal, type PlainKeys } from './secrets';

export interface ChatMsg { role: 'system' | 'user' | 'assistant'; content: string }
export interface ChatRequest {
  messages: ChatMsg[]; model?: string; task?: AITask; temperature?: number;
  /** Strukturierte JSON-Antwort erzwingen (Gemini: responseSchema) */
  json?: { schema: Record<string, unknown> };
  timeoutMs?: number;
  /** Live-Text während die Antwort entsteht (Streaming, derzeit Gemini). Erhält den bisherigen Gesamttext. */
  onDelta?: (textSoFar: string) => void;
}

/** Zeitlimit je Aufgabe: Erklärungen sollen schnell kommen, Karten/Aufgaben/Korrekturen brauchen länger. */
export const TASK_TIMEOUT: Record<AITask, number> = { explain: 45000, cards: 120000, quiz: 120000, grade: 120000 };

export const QUIZ_SCHEMA = {
  type: 'ARRAY',
  items: { type: 'OBJECT', properties: { frage: { type: 'STRING' }, optionen: { type: 'ARRAY', items: { type: 'STRING' } }, richtig: { type: 'INTEGER' }, erklaerung: { type: 'STRING' }, seite: { type: 'STRING' } }, required: ['frage', 'optionen', 'richtig'] },
};
export const TASK_SCHEMA = {
  type: 'ARRAY',
  items: { type: 'OBJECT', properties: { aufgabe: { type: 'STRING' }, afb: { type: 'STRING' }, punkte: { type: 'INTEGER' }, loesung: { type: 'STRING' } }, required: ['aufgabe', 'loesung'] },
};

export const CARD_SCHEMA = {
  type: 'ARRAY',
  items: { type: 'OBJECT', properties: { front: { type: 'STRING' }, back: { type: 'STRING' }, seite: { type: 'STRING' } }, required: ['front', 'back'] },
};
export interface ChatResponse { text: string; provider: string; model: string; inTok?: number; outTok?: number }

/** Wird geworfen, wenn keine API verfügbar ist → UI zeigt den Übergabe-Workflow. */
export class HandoffRequired extends Error {
  constructor(public prompt: string) { super('Externe KI erforderlich'); }
}

export interface AIProvider {
  id: string;
  label: string;
  kind: 'external' | 'ollama' | 'proxy';
  free: boolean;
  /** Direkt mit Schlüssel aus der App angesprochen (keine Verfügbarkeitsprüfung nötig) */
  direct?: boolean;
  isAvailable(): Promise<boolean>;
  listModels(): Promise<string[]>;
  chat(req: ChatRequest): Promise<ChatResponse>;
}

export const DEFAULT_AI: AIConfig = {
  id: 'main', mode: 'external', proxyUrl: 'http://localhost:8787', ollamaUrl: 'http://localhost:11434',
  selectedProvider: 'external', selectedModel: '', taskModels: {}, externalTarget: 'chatgpt', usage: [],
};

export async function getAIConfig(): Promise<AIConfig> {
  return (await db.aiConfig.get('main')) ?? DEFAULT_AI;
}
let saveQueue: Promise<unknown> = Promise.resolve();
/** Änderungen nacheinander speichern, damit gleichzeitige Aufrufe sich nicht überschreiben. */
export function saveAIConfig(patch: Partial<AIConfig>): Promise<void> {
  const run = saveQueue.then(async () => {
    const cur = await getAIConfig();
    await db.aiConfig.put({ ...cur, ...patch, id: 'main' });
  });
  saveQueue = run.catch(() => {});
  return run;
}
async function logUsage(e: UsageEntry) {
  const cfg = await getAIConfig();
  await saveAIConfig({ usage: [e, ...cfg.usage].slice(0, 200) });
}

/** Baut aus dem Gesprächsverlauf einen vollständigen, kopierbaren Prompt. */
export function toHandoffPrompt(messages: ChatMsg[]) {
  const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const conv = messages.filter((m) => m.role !== 'system');
  const last = conv[conv.length - 1];
  const history = conv.slice(-11, -1).map((m) => `${m.role === 'user' ? 'Ich' : 'Tutor'}: ${m.content}`).join('\n\n');
  return [
    sys,
    history ? `--- Bisheriger Verlauf ---\n${history}` : '',
    `--- Meine aktuelle Frage ---\n${last?.content ?? ''}`,
  ].filter(Boolean).join('\n\n');
}

export const EXTERNAL_TARGETS = {
  chatgpt: { label: 'ChatGPT', url: 'https://chatgpt.com/' },
  claude: { label: 'Claude', url: 'https://claude.ai/new' },
  gemini: { label: 'Gemini', url: 'https://gemini.google.com/app' },
} as const;

const external: AIProvider = {
  id: 'external', label: 'Externe KI (Kopieren & Einfügen)', kind: 'external', free: true,
  isAvailable: async () => true,
  listModels: async () => ['ChatGPT', 'Claude', 'Gemini'],
  chat: async (req) => { throw new HandoffRequired(toHandoffPrompt(req.messages)); },
};

function ollama(baseUrl: string): AIProvider {
  return {
    id: 'ollama', label: 'Ollama (lokal, kostenlos)', kind: 'ollama', free: true,
    async isAvailable() {
      try { const r = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(1500) }); return r.ok; } catch { return false; }
    },
    async listModels() {
      const r = await fetch(`${baseUrl}/api/tags`); const j = await r.json();
      return (j.models ?? []).map((m: { name: string }) => m.name);
    },
    async chat(req) {
      const model = req.model || (await this.listModels())[0];
      if (!model) throw new Error('Kein Ollama-Modell installiert (z. B. "ollama pull llama3.1").');
      const r = await fetch(`${baseUrl}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages: req.messages, stream: false, options: { temperature: req.temperature ?? 0.6 } }) });
      if (!r.ok) throw new Error(`Ollama: HTTP ${r.status}`);
      const j = await r.json();
      return { text: j.message?.content ?? '', provider: 'ollama', model, inTok: j.prompt_eval_count, outTok: j.eval_count };
    },
  };
}

/** Anbieter hinter dem lokalen Proxy (Schlüssel liegen nur dort). */
function proxied(baseUrl: string, p: { id: string; label: string }, token?: string): AIProvider {
  const auth: Record<string, string> = token ? { 'x-abiquest-token': token } : {};
  return {
    id: p.id, label: p.label, kind: 'proxy', free: false,
    async isAvailable() {
      try { const r = await fetch(`${baseUrl}/health`, { headers: auth, signal: AbortSignal.timeout(3000) }); const j = await r.json(); return !!j.providers?.includes(p.id); } catch { return false; }
    },
    async listModels() {
      const r = await fetch(`${baseUrl}/api/models?provider=${p.id}`, { headers: auth }); if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()).models as string[];
    },
    async chat(req) {
      const r = await fetch(`${baseUrl}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json', ...auth },
        body: JSON.stringify({ provider: p.id, model: req.model, messages: req.messages, temperature: req.temperature }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      return { text: j.text, provider: p.id, model: j.model, inTok: j.inTok, outTok: j.outTok };
    },
  };
}


/** Gemini direkt aus dem Browser (Schlüssel nur lokal gespeichert, kostenloser Tarif möglich). */
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export function cleanKey(k: string) { return k.replace(/\s+/g, '').replace(/^["']|["']$/g, ''); }

/** Live-Status der laufenden KI-Anfrage (für die Anzeige „Tutor denkt nach …"). */
const statusListeners = new Set<(t: string) => void>();
export function onAIStatus(fn: (t: string) => void) { statusListeners.add(fn); return () => { statusListeners.delete(fn); }; }
export function setAIStatus(t: string) { statusListeners.forEach((fn) => fn(t)); }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function geminiError(status: number, j: any): Error {
  const r = { status };
  const msg: string = j.error?.message ?? `HTTP ${r.status}`;
  if (/API key not valid|API_KEY_INVALID/i.test(msg)) return Object.assign(new Error('Gemini: Schlüssel ungültig – bitte neu aus aistudio.google.com kopieren.'), { fatal: true });
  if (r.status === 429) return Object.assign(new Error(`Kontingent erreicht (${msg.slice(0, 90)})`), { unavailable: /limit: 0\b/.test(msg), quota: true });
  if (r.status === 503 || r.status === 500 || /high demand|overloaded|unavailable/i.test(msg)) return Object.assign(new Error('überlastet'), { overloaded: true });
  if (r.status === 403) return Object.assign(new Error(`Gemini: Zugriff verweigert (${msg.slice(0, 160)})`), { fatal: true });
  return Object.assign(new Error(`Gemini (${r.status}): ${msg.slice(0, 200)}`), { unavailable: r.status === 404 });
}

async function geminiFetch(key: string, path: string, init?: RequestInit, timeoutMs = 20000, outer?: AbortSignal) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  outer?.addEventListener('abort', () => ctrl.abort());
  let r: Response;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let j: any;
  try {
    r = await fetch(`${GEMINI_BASE}/${path}`, { ...init, signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key } });
    j = await r.json().catch(() => ({}));
  } catch (e) {
    if (outer?.aborted) throw new Error('abgebrochen');
    if (ctrl.signal.aborted) throw new Error(`Zeitüberschreitung – keine Antwort nach ${Math.round(timeoutMs / 1000)} s`);
    throw new Error(`nicht erreichbar (Internet/Netzwerk?): ${(e as Error).message}`);
  } finally { clearTimeout(timer); }
  if (!r.ok) throw geminiError(r.status, j);
  return j;
}

/**
 * Sortiert Gemini-Modelle: schnelle Flash-Modelle zuerst, neueste Version vorn.
 * Vorschau-, Bild-, Audio- und Spezialmodelle fallen weg.
 */
export function rankGeminiModels(names: string[]): string[] {
  const excluded = /image|tts|audio|live|embedding|robotics|computer-use|preview|exp|thinking|customtools|aqa|learnlm/;
  const ver = (n: string) => { const m = n.match(/(\d+)(?:\.(\d+))?/); return m ? +m[1] * 100 + +(m[2] ?? 0) : 0; };
  const group = (n: string) => (/lite/.test(n) ? 1 : /flash/.test(n) ? 0 : /pro/.test(n) ? 2 : 5);
  return names.filter((n) => /gemini/.test(n) && !excluded.test(n))
    .sort((a, b) => group(a) - group(b) || ver(b) - ver(a));
}

let modelCache: { key: string; models: string[] } | null = null;
async function geminiModels(key: string): Promise<string[]> {
  if (modelCache?.key === key) return modelCache.models;
  setAIStatus('Lade Modellliste von Google …');
  const j = await geminiFetch(key, 'models?pageSize=200', undefined, 15000);
  const names: string[] = (j.models ?? [])
    .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m: { name: string }) => m.name.replace('models/', ''));
  const models = rankGeminiModels(names);
  if (!models.length) throw new Error('Gemini: Für diesen Schlüssel ist kein Textmodell freigeschaltet.');
  modelCache = { key, models };
  return models;
}

/** Modelle, die die Denk-Einstellung nicht akzeptieren (merken, um Fehlversuche zu sparen). */
const noThinkingCfg = new Set<string>();
/** Weniger „Nachdenken" = deutlich schnellere Antworten; für Lernerklärungen reicht das. */
export function thinkingConfig(model: string): Record<string, unknown> | undefined {
  if (noThinkingCfg.has(model)) return undefined;
  if (/gemini-[3-9]/.test(model)) return { thinkingLevel: 'low' };
  if (/gemini-2\.5-flash/.test(model)) return { thinkingBudget: 0 };
  return undefined;
}

interface GeminiPayload { systemInstruction?: unknown; contents: unknown; generationConfig: Record<string, unknown> }
/** Modelle mit erschöpftem Kontingent (Schlüssel|Modell → bis wann überspringen). */
const quotaUntil = new Map<string, number>();
/** Modelle, die das JSON-Schema ablehnen. */
const noSchema = new Set<string>();

async function geminiOnce(key: string, model: string, payload: GeminiPayload, timeoutMs: number, signal?: AbortSignal): Promise<ChatResponse> {
  const tc = thinkingConfig(model);
  const gc: Record<string, unknown> = { ...payload.generationConfig };
  if (tc) gc.thinkingConfig = tc;
  if (noSchema.has(model)) { delete gc.responseMimeType; delete gc.responseSchema; }
  const body = JSON.stringify({ ...payload, generationConfig: gc });
  let j;
  try {
    j = await geminiFetch(key, `models/${model}:generateContent`, { method: 'POST', body }, timeoutMs, signal);
  } catch (e) {
    // Modell kennt die Denk-Einstellung nicht → einmal ohne wiederholen
    if (tc && /thinking/i.test((e as Error).message)) {
      noThinkingCfg.add(model);
      return geminiOnce(key, model, payload, timeoutMs, signal);
    }
    // Modell lehnt das JSON-Schema ab → ohne Schema wiederholen (Antwort wird dann tolerant gelesen)
    if (gc.responseSchema && /(response_?schema|response_?mime|json)/i.test((e as Error).message)) {
      noSchema.add(model);
      return geminiOnce(key, model, payload, timeoutMs, signal);
    }
    throw e;
  }
  const text = (j.candidates?.[0]?.content?.parts ?? []).filter((x: { thought?: boolean }) => !x.thought).map((x: { text?: string }) => x.text ?? '').join('');
  if (!text) throw new Error(`keine Antwort (${j.candidates?.[0]?.finishReason ?? j.promptFeedback?.blockReason ?? 'leer'})`);
  return { text, provider: 'gemini', model, inTok: j.usageMetadata?.promptTokenCount, outTok: j.usageMetadata?.candidatesTokenCount };
}

/** Gemini-Antwort als Datenstrom (Server-Sent Events): Text erscheint, während er entsteht. */
async function geminiStream(key: string, model: string, payload: GeminiPayload, timeoutMs: number, onDelta: (t: string) => void): Promise<ChatResponse> {
  const tc = thinkingConfig(model);
  const gc: Record<string, unknown> = { ...payload.generationConfig };
  if (tc) gc.thinkingConfig = tc;
  const ctrl = new AbortController();
  // Zeitlimit bis zum ersten Zeichen, danach Pause zwischen zwei Teilstücken
  let timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const idle = () => { clearTimeout(timer); timer = setTimeout(() => ctrl.abort(), 30000); };
  let text = '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let usage: any; let finish = '';
  try {
    const r = await fetch(`${GEMINI_BASE}/models/${model}:streamGenerateContent?alt=sse`, { method: 'POST', body: JSON.stringify({ ...payload, generationConfig: gc }), signal: ctrl.signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key } });
    if (!r.ok) {
      const e = geminiError(r.status, await r.json().catch(() => ({})));
      if (tc && /thinking/i.test(e.message)) noThinkingCfg.add(model);
      throw e;
    }
    if (!r.body) throw new Error('Streaming nicht unterstützt');
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      idle();
      buf += dec.decode(value, { stream: true });
      const events = buf.split(/\r?\n\r?\n/);
      buf = events.pop() ?? '';
      for (const ev of events) {
        const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        if (!data) continue;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let j: any; try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw geminiError(j.error.code ?? 500, j);
        const part = (j.candidates?.[0]?.content?.parts ?? []).filter((x: { thought?: boolean }) => !x.thought).map((x: { text?: string }) => x.text ?? '').join('');
        if (part) { text += part; onDelta(text); }
        finish = j.candidates?.[0]?.finishReason ?? finish;
        usage = j.usageMetadata ?? usage;
      }
    }
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(text ? 'Verbindung während der Antwort abgerissen' : `Zeitüberschreitung – keine Antwort nach ${Math.round(timeoutMs / 1000)} s`);
    throw e;
  } finally { clearTimeout(timer); }
  if (!text) throw new Error(`keine Antwort (${finish || 'leer'})`);
  return { text, provider: 'gemini', model, inTok: usage?.promptTokenCount, outTok: usage?.candidatesTokenCount };
}

/**
 * Gemini-Anfrage:
 * 1. Zuletzt funktionierendes Modell direkt fragen (schnell).
 * 2. Sonst mehrere Modelle gleichzeitig fragen und die erste Antwort nehmen; das Modell wird gemerkt.
 * Dauerhaft nicht verfügbare Modelle (404, Kontingent 0) werden für diesen Schlüssel übersprungen.
 */
export async function geminiChat(key: string, req: ChatRequest, timeoutMsIn?: number): Promise<ChatResponse> {
  const timeoutMs = timeoutMsIn ?? req.timeoutMs ?? (req.task ? TASK_TIMEOUT[req.task] : 45000);
  const sys = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const contents = req.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const body: GeminiPayload = { ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}), contents, generationConfig: { temperature: req.temperature ?? 0.6, ...(req.json ? { responseMimeType: 'application/json', responseSchema: req.json.schema } : {}) } };
  const cfg = await getAIConfig();
  const sameKey = (await unseal(cfg.geminiKey)) === key;
  const blocked = new Set(sameKey ? cfg.geminiBlocked ?? [] : []);
  const remembered = req.model || (sameKey ? cfg.geminiModel : undefined);
  const errors: string[] = [];
  const block = async (model: string) => {
    blocked.add(model);
    if (sameKey) await saveAIConfig({ geminiBlocked: [...blocked] });
  };

  if (remembered && !blocked.has(remembered)) {
    try {
      setAIStatus(`Frage ${remembered} …`);
      if (req.onDelta && !req.json) {
        try { return await geminiStream(key, remembered, body, timeoutMs, req.onDelta); }
        catch (e) {
          // Streaming fehlgeschlagen (z. B. alter Browser) → einmal normal fragen, außer bei echten Fehlern
          if ((e as { fatal?: boolean; unavailable?: boolean; quota?: boolean; overloaded?: boolean }).fatal || (e as { unavailable?: boolean }).unavailable || (e as { quota?: boolean }).quota || (e as { overloaded?: boolean }).overloaded) throw e;
          req.onDelta('');
        }
      }
      return await geminiOnce(key, remembered, body, timeoutMs);
    } catch (e) {
      if ((e as { fatal?: boolean }).fatal) throw e;
      if ((e as { unavailable?: boolean }).unavailable) await block(remembered);
      errors.push(`${remembered}: ${(e as Error).message}`);
    }
  }

  let list: string[];
  try { list = await geminiModels(key); }
  catch (e) { if ((e as { fatal?: boolean }).fatal) throw e; list = ['gemini-flash-latest', 'gemini-flash-lite-latest']; }

  // Bei Überlastung (503) mehrfach mit wachsender Pause erneut versuchen; „Lite"-Modelle sind oft weniger ausgelastet.
  const waits = [0, 3000, 8000];
  let lastOverloaded = false;
  for (let round = 0; round < waits.length; round++) {
    if (waits[round]) {
      for (let s = waits[round] / 1000; s > 0; s--) { setAIStatus(`Google ist gerade überlastet – neuer Versuch in ${s} s …`); await new Promise((r) => setTimeout(r, 1000)); }
    }
    const now = Date.now();
    const usable = list.filter((m) => !blocked.has(m) && !((quotaUntil.get(`${key}|${m}`) ?? 0) > now) && (round > 0 || m !== remembered));
    const lite = usable.filter((m) => /lite/.test(m));
    const full = usable.filter((m) => !/lite/.test(m));
    const candidates = [...full.slice(0, 3), ...lite.slice(0, 2)];
    if (!candidates.length) break;

    setAIStatus(round ? `Neuer Versuch (${round + 1}/${waits.length}) mit ${candidates.length} Modellen …` : `Suche schnellstes Modell (${candidates.length} gleichzeitig) …`);
    const stop = new AbortController();
    const roundErrors: { overloaded?: boolean; fatal?: boolean }[] = [];
    const attempts = candidates.map((m) => geminiOnce(key, m, body, timeoutMs, stop.signal).catch(async (e) => {
      if ((e as { unavailable?: boolean }).unavailable) await block(m);
      // Kontingent erschöpft: Modell für 10 Minuten überspringen (Tageslimits erholen sich, daher nicht dauerhaft sperren)
      if ((e as { quota?: boolean }).quota) quotaUntil.set(`${key}|${m}`, Date.now() + 10 * 60000);
      roundErrors.push(e as object);
      errors.push(`${m}: ${(e as Error).message}`);
      throw e;
    }));
    try {
      const res = await Promise.any(attempts);
      stop.abort(); // übrige Anfragen abbrechen
      if (sameKey) await saveAIConfig({ geminiModel: res.model });
      return res;
    } catch (e) {
      const fatal = (e as AggregateError).errors?.find((x: { fatal?: boolean }) => x?.fatal);
      if (fatal) throw fatal;
      lastOverloaded = roundErrors.some((x) => x.overloaded);
      if (!lastOverloaded) break; // nur bei Überlastung lohnt Warten
    }
  }
  if (lastOverloaded) {
    throw new Error('Google Gemini ist gerade überlastet (auch nach mehreren Versuchen). Das liegt an Google, nicht an der App – bitte in ein paar Minuten erneut versuchen. '
      + `Details: ${[...new Set(errors.map((x) => x.replace(/^[^:]+: /, '')))].join('; ').slice(0, 200)}`);
  }
  throw new Error(errors.join(' | ') || 'Gemini: kein nutzbares Modell gefunden.');
}

async function geminiChatClean(key: string, req: ChatRequest) {
  try { return await geminiChat(key, req); } finally { setAIStatus(''); }
}

function geminiDirect(key: string): AIProvider {
  return {
    id: 'gemini', label: 'Google Gemini (direkt, Schlüssel in der App)', kind: 'proxy', free: true, direct: true,
    async isAvailable() { try { return (await geminiModels(key)).length > 0; } catch { return false; } },
    listModels: () => geminiModels(key),
    chat: (req) => geminiChatClean(key, req),
  };
}

export const PROXY_PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic Claude' },
  { id: 'openai', label: 'OpenAI ChatGPT' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'compatible', label: 'OpenAI-kompatibel (z. B. Groq, OpenRouter, LM Studio)' },
];

/**
 * Alle Anbieter. Mit hinterlegtem Schlüssel (entschlüsselt in `keys`) direkt aus der App,
 * sonst über den Proxy (lokal oder Cloudflare).
 */
export function allProviders(cfg: AIConfig, keys: PlainKeys = {}): AIProvider[] {
  return [external, ollama(cfg.ollamaUrl), ...PROXY_PROVIDERS.map((p) => {
    if (p.id === 'gemini' && keys.gemini) return geminiDirect(keys.gemini);
    if (p.id === 'anthropic' && keys.anthropic) return anthropicDirect(keys.anthropic);
    if (p.id === 'openai' && keys.openai) return openaiDirect('openai', 'OpenAI ChatGPT (direkt, Schlüssel in der App)', 'https://api.openai.com/v1', keys.openai);
    if (p.id === 'compatible' && cfg.compatBaseUrl) return openaiDirect('compatible', `OpenAI-kompatibel (${cfg.compatBaseUrl.replace(/^https?:\/\//, '').split('/')[0]})`, cfg.compatBaseUrl, keys.compatible ?? '', cfg.compatModel);
    return proxied(cfg.proxyUrl, p, keys.proxyToken);
  })];
}

/** fetch mit Zeitlimit und verständlichen Fehlern. */
async function timedFetch(url: string, init: RequestInit, timeoutMs: number, who: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = j.error?.message ?? j.message ?? `HTTP ${r.status}`;
      if (r.status === 401 || r.status === 403) throw new Error(`${who}: Schlüssel ungültig oder ohne Berechtigung (${msg})`);
      if (r.status === 429) throw new Error(`${who}: Limit erreicht oder Guthaben aufgebraucht (${msg})`);
      if (r.status === 529 || r.status === 503) throw new Error(`${who}: gerade überlastet – bitte gleich erneut versuchen`);
      throw new Error(`${who} (${r.status}): ${msg}`);
    }
    return j;
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`${who}: Zeitüberschreitung – keine Antwort nach ${Math.round(timeoutMs / 1000)} s`);
    if (e instanceof TypeError) throw new Error(`${who}: nicht erreichbar (Internet/Netzwerk?)`);
    throw e;
  } finally { clearTimeout(timer); }
}

const pick = (models: string[], task?: AITask, prefs: [RegExp, RegExp] = [/sonnet/, /haiku/]) => {
  // Karten/Quiz: schnelleres, günstigeres Modell; Erklären/Korrigieren: stärkeres Modell
  const fast = task === 'cards' || task === 'quiz';
  return models.find((m) => (fast ? prefs[1] : prefs[0]).test(m)) ?? models.find((m) => prefs[0].test(m)) ?? models[0];
};

/** Anthropic Claude direkt aus dem Browser (offiziell unterstützt über den Header „direct-browser-access"). */
function anthropicDirect(key: string): AIProvider {
  const headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' };
  let cache: string[] | null = null;
  const models = async () => (cache ??= ((await timedFetch('https://api.anthropic.com/v1/models?limit=100', { headers }, 15000, 'Claude')).data ?? []).map((m: { id: string }) => m.id));
  return {
    id: 'anthropic', label: 'Anthropic Claude (direkt, Schlüssel in der App)', kind: 'proxy', free: false, direct: true,
    async isAvailable() { try { return (await models()).length > 0; } catch { return false; } },
    listModels: models,
    async chat(req) {
      const model = req.model || pick(await models(), req.task);
      setAIStatus(`Frage ${model} …`);
      const system = req.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
      const j = await timedFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers,
        body: JSON.stringify({ model, max_tokens: 4096, temperature: req.temperature ?? 0.6, ...(system ? { system } : {}), messages: req.messages.filter((m) => m.role !== 'system') }),
      }, req.timeoutMs ?? (req.task ? TASK_TIMEOUT[req.task] : 45000), 'Claude').finally(() => setAIStatus(''));
      const text = (j.content ?? []).map((c: { text?: string }) => c.text ?? '').join('');
      if (!text) throw new Error('Claude hat keine Antwort geliefert.');
      return { text, provider: 'anthropic', model, inTok: j.usage?.input_tokens, outTok: j.usage?.output_tokens };
    },
  };
}

/** OpenAI und OpenAI-kompatible Anbieter (OpenRouter, Groq, Mistral …) direkt aus dem Browser. */
function openaiDirect(id: string, label: string, base: string, key: string, fixedModel?: string): AIProvider {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) };
  const url = base.replace(/\/$/, '');
  let cache: string[] | null = null;
  const models = async () => (cache ??= ((await timedFetch(`${url}/models`, { headers }, 15000, label)).data ?? [])
    .map((m: { id: string }) => m.id)
    .filter((m: string) => id !== 'openai' || (/^(gpt|o\d|chatgpt)/.test(m) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct)/.test(m))));
  return {
    id, label, kind: 'proxy', free: false, direct: true,
    async isAvailable() { try { return !!fixedModel || (await models()).length > 0; } catch { return false; } },
    listModels: async () => (fixedModel ? [fixedModel] : models()),
    async chat(req) {
      const model = req.model || fixedModel || pick(await models(), req.task, [/^gpt-?\d(\.\d)?$|^gpt-\d+o$|^gpt-[\d.]+$/, /mini|nano/]);
      if (!model) throw new Error(`${label}: Kein Modell angegeben.`);
      setAIStatus(`Frage ${model} …`);
      const j = await timedFetch(`${url}/chat/completions`, {
        method: 'POST', headers,
        body: JSON.stringify({ model, messages: req.messages, ...(req.temperature != null ? { temperature: req.temperature } : {}) }),
      }, req.timeoutMs ?? (req.task ? TASK_TIMEOUT[req.task] : 45000), label).finally(() => setAIStatus(''));
      const text = j.choices?.[0]?.message?.content ?? '';
      if (!text) throw new Error(`${label}: keine Antwort geliefert.`);
      return { text, provider: id, model, inTok: j.usage?.prompt_tokens, outTok: j.usage?.completion_tokens };
    },
  };
}

/**
 * Zentrale Anfrage – wählt den Anbieter nach Modus:
 * external: immer Übergabe · free: Ollama sonst Übergabe · manual: gewählter Anbieter ·
 * auto: Aufgabenzuordnung → gewählter → erster verfügbarer → Übergabe
 */
export async function ask(req: ChatRequest): Promise<ChatResponse> {
  const cfg = await getAIConfig();
  const provs = allProviders(cfg, await openKeys(cfg));
  const byId = (id: string) => provs.find((p) => p.id === id)!;
  let chain: { p: AIProvider; model?: string }[] = [];
  if (cfg.mode === 'external') chain = [];
  else if (cfg.mode === 'free') chain = [{ p: byId('ollama'), model: cfg.selectedProvider === 'ollama' ? cfg.selectedModel : undefined }];
  else if (cfg.mode === 'manual') chain = [{ p: byId(cfg.selectedProvider), model: cfg.selectedModel || undefined }];
  else {
    const tm = req.task && cfg.taskModels[req.task];
    if (tm) { const [pid, m] = tm.split('::'); chain.push({ p: byId(pid), model: m }); }
    chain.push({ p: byId(cfg.selectedProvider), model: cfg.selectedModel || undefined });
    for (const p of provs) if (p.kind !== 'external') chain.push({ p });
  }
  const errors: string[] = [];
  const tried = new Set<string>();
  for (const { p, model } of chain) {
    if (!p || p.kind === 'external') break;
    if (tried.has(p.id)) continue;
    tried.add(p.id);
    // Anbieter mit Schlüssel in der App immer direkt versuchen, damit eine echte Fehlermeldung sichtbar wird.
    if (cfg.mode === 'auto' && !p.direct && !(await p.isAvailable())) continue;
    try {
      const res = await p.chat({ ...req, model });
      await logUsage({ at: Date.now(), provider: p.id, model: res.model, ok: true, inTok: res.inTok, outTok: res.outTok });
      return res;
    } catch (e) {
      const msg = (e as Error).message;
      errors.push(`${p.label}: ${msg}`);
      await logUsage({ at: Date.now(), provider: p.id, model: model ?? '', ok: false, error: msg });
      if (cfg.mode === 'manual') break;
    }
  }
  const prompt = toHandoffPrompt(req.messages);
  const h = new HandoffRequired(prompt);
  if (errors.length) h.message = `Keine API erreichbar (${errors.join(' · ')}). Nutze die Übergabe.`;
  throw h;
}
