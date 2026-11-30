# KI-Proxy bei Cloudflare (optional, kostenlos)

Wozu? Mit einem eigenen Proxy liegen die API-Schlüssel (Gemini, Claude, OpenAI) **nur bei Cloudflare** – nicht auf dem Handy und nicht im App-Code. Die App schickt ihre Anfragen an den Proxy, der sie mit dem Schlüssel an den Anbieter weiterreicht. Das ist die strenge Variante der Vorgabe „API-Schlüssel nie im Frontend“.

Ohne Proxy funktioniert ABIQUEST genauso: Schlüssel in der App werden verschlüsselt auf dem Gerät gespeichert (siehe Einstellungen → KI-Anbieter → API-Schlüssel).

Kosten: Der kostenlose Cloudflare-Tarif (Workers Free) reicht für den Privatgebrauch zweier Personen bei Weitem. Die KI-Kosten selbst richten sich nach dem jeweiligen Anbieter.

## Einrichtung im Browser (ca. 10 Minuten)

1. Auf **dash.cloudflare.com** ein kostenloses Konto anlegen.
2. **Workers & Pages → Create → Create Worker** (Vorlage „Hello World“), Namen wählen, z. B. `abiquest-proxy`, **Deploy**.
3. **Edit code**: den gesamten Inhalt von [`server/cloudflare-worker.js`](../server/cloudflare-worker.js) einfügen und **Deploy**.
4. **Settings → Variables and Secrets → Add**:
   | Name | Typ | Wert |
   |---|---|---|
   | `ACCESS_TOKEN` | Secret | ein eigenes langes Passwort (z. B. 30 zufällige Zeichen) |
   | `ALLOWED_ORIGINS` | Text | `https://eskalation87.github.io` |
   | `GEMINI_API_KEY` | Secret | Schlüssel von aistudio.google.com (optional) |
   | `ANTHROPIC_API_KEY` | Secret | Schlüssel von console.anthropic.com (optional) |
   | `OPENAI_API_KEY` | Secret | Schlüssel von platform.openai.com (optional) |
   | `COMPAT_BASE_URL`, `COMPAT_API_KEY`, `COMPAT_MODEL` | Text/Secret | optional für OpenRouter, Groq usw. |

   Mindestens ein Anbieter-Schlüssel muss gesetzt sein. Optional je Anbieter ein Standardmodell: `GEMINI_MODEL`, `ANTHROPIC_MODEL`, `OPENAI_MODEL`.
5. Die Adresse des Workers kopieren (z. B. `https://abiquest-proxy.<name>.workers.dev`).
6. In ABIQUEST: **Einstellungen → KI-Anbieter**
   - **Proxy-Adresse**: die Worker-Adresse
   - **Proxy-Zugangs-Token**: das `ACCESS_TOKEN` aus Schritt 4
   - **↻ Prüfen** → die eingerichteten Anbieter werden grün → **als Standard** wählen, Modus **Automatisch**.
7. Schlüssel, die vorher direkt in der App hinterlegt waren, dort **entfernen** – sonst nutzt die App diese statt des Proxys.

## Sicherheit

- Ohne gültiges `ACCESS_TOKEN` lehnt der Worker jede Anfrage ab (401), Anfragen von fremden Webseiten werden zusätzlich über `ALLOWED_ORIGINS` blockiert.
- Das Token liegt verschlüsselt in der App. Wird es bekannt: bei Cloudflare ein neues setzen und in der App eintragen.
- Bei Anthropic/OpenAI in der jeweiligen Konsole ein **Ausgabenlimit** setzen.

## Per Kommandozeile (Alternative)

```bash
cd server
npx wrangler login
npx wrangler secret put ACCESS_TOKEN
npx wrangler secret put GEMINI_API_KEY   # bzw. weitere
npx wrangler deploy
```
