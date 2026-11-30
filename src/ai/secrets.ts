/**
 * Verschlüsselte Ablage der API-Schlüssel auf dem Gerät.
 *
 * Die Schlüssel werden mit AES-GCM verschlüsselt. Der Geräteschlüssel ist ein nicht exportierbarer
 * WebCrypto-Schlüssel in IndexedDB: Er kann nicht ausgelesen oder in Sicherungen kopiert werden.
 * So stehen API-Schlüssel nie im Klartext in der Datenbank, in JSON-Sicherungen oder in Exporten.
 * Grenze: Die App selbst muss sie zum Senden entschlüsseln – wer das entsperrte Gerät bedient,
 * kann die App benutzen. Für strikte Trennung gibt es den Proxy (lokal oder Cloudflare).
 */
import { db } from '../db/db';

const PREFIX = 'enc:';
let vaultPromise: Promise<CryptoKey | null> | null = null;

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function vaultKey(): Promise<CryptoKey | null> {
  if (!globalThis.crypto?.subtle) return null;
  vaultPromise ??= (async () => {
    const table = db.table('aiConfig');
    const row = await table.get('vault').catch(() => undefined);
    if (row?.key) return row.key as CryptoKey;
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    try { await table.put({ id: 'vault', key }); return key; } catch { return null; } // Speicher kann CryptoKey nicht ablegen
  })().catch(() => null);
  return vaultPromise;
}

export const isSealed = (v?: string) => !!v && v.startsWith(PREFIX);

/** Verschlüsselt einen Schlüssel. Ohne WebCrypto-Unterstützung bleibt er unverändert. */
export async function seal(plain?: string): Promise<string | undefined> {
  if (!plain) return undefined;
  if (isSealed(plain)) return plain;
  const key = await vaultKey();
  if (!key) return plain;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plain)));
  return `${PREFIX}${b64(iv)}.${b64(ct)}`;
}

/** Entschlüsselt einen gespeicherten Schlüssel (Klartext aus älteren Versionen wird durchgereicht). */
export async function unseal(stored?: string): Promise<string | undefined> {
  if (!stored) return undefined;
  if (!isSealed(stored)) return stored;
  try {
    const key = await vaultKey();
    if (!key) return undefined;
    const [iv, ct] = stored.slice(PREFIX.length).split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct));
    return new TextDecoder().decode(pt);
  } catch { return undefined; }
}

export interface PlainKeys { gemini?: string; anthropic?: string; openai?: string; compatible?: string; proxyToken?: string }

/** Alle hinterlegten Schlüssel entschlüsselt (nur im Arbeitsspeicher). */
export async function openKeys(cfg: { geminiKey?: string; anthropicKey?: string; openaiKey?: string; compatKey?: string; proxyToken?: string }): Promise<PlainKeys> {
  const [gemini, anthropic, openai, compatible, proxyToken] = await Promise.all([unseal(cfg.geminiKey), unseal(cfg.anthropicKey), unseal(cfg.openaiKey), unseal(cfg.compatKey), unseal(cfg.proxyToken)]);
  return { gemini, anthropic, openai, compatible, proxyToken };
}

/** Nur für Tests: Geräteschlüssel neu laden. */
export function resetVaultCache() { vaultPromise = null; }
