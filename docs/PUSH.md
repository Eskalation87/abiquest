# Lern-Erinnerungen (Push) einrichten

Prof. Dr. Keet ruft zur gewählten Uhrzeit mit einem „Miau!“ zum Lernen. Damit Mitteilungen auch bei geschlossener App ankommen, braucht es einen kleinen Server. Er läuft kostenlos bei Cloudflare und wird automatisch bei jedem Update der App mit veröffentlicht. Einmalig sind ca. 10 Minuten Einrichtung nötig.

## 1. Cloudflare-Konto (kostenlos)
1. Auf **dash.cloudflare.com** registrieren und die E-Mail bestätigen.
2. Links **Workers & Pages** öffnen. Rechts steht die **Account ID** – kopieren.

## 2. API-Token erstellen
1. Rechts oben Profilbild → **My Profile → API Tokens → Create Token**.
2. Vorlage **„Edit Cloudflare Workers“ → Use template**.
3. *Account Resources*: Include → dein Konto. *Zone Resources*: Include → All zones.
4. **Continue to summary → Create Token** → Token kopieren (wird nur einmal angezeigt).

## 3. In GitHub hinterlegen
Repository **Eskalation87/abiquest → Settings → Secrets and variables → Actions → New repository secret**:

| Name | Wert |
|---|---|
| `CLOUDFLARE_API_TOKEN` | Token aus Schritt 2 |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID aus Schritt 1 |

Danach **Actions → Deploy ABIQUEST → Run workflow** (oder auf das nächste Update warten). Der Lauf legt Speicher und Server bei Cloudflare an und trägt die Server-Adresse in die App ein.

## 4. Auf dem iPhone einschalten
1. ABIQUEST in **Safari** öffnen → **Teilen → „Zum Home-Bildschirm“** (Mitteilungen gehen auf dem iPhone nur in der installierten App, ab iOS 16.4).
2. ABIQUEST über das neue Symbol öffnen → **Einstellungen → 👤 Profil → 🔔 Lern-Erinnerung** einschalten → Mitteilungen **erlauben**.
3. Uhrzeit und Wochentage wählen, **🐾 Test-Miau senden**.

Hinweise: Die Einstellung gilt je Gerät. Mit „Nur wenn ich an dem Tag noch nicht gelernt habe“ kommt keine Erinnerung, wenn schon XP gesammelt wurden. Nach drei Tagen ohne Lernen ruft Prof. Dr. Keet lauter. Gesendet wird in 15-Minuten-Schritten und nie nach 22:30 Uhr.

## Technik
- `server/push-worker.js`: Anmeldung (`/push/subscribe`, `/push/unsubscribe`, `/push/studied`, `/push/test`, `/push/key`), Cron alle 15 Minuten, Web-Push mit VAPID (ES256) und Verschlüsselung nach RFC 8291. Die VAPID-Schlüssel erzeugt der Worker selbst und speichert sie in seinem KV.
- Nur Endpunkte echter Push-Dienste (Apple, Google, Mozilla, Microsoft) und nur Anfragen von `ALLOWED_ORIGINS` werden angenommen; höchstens 50 Geräte.
- `server/deploy-push.sh`: legt workers.dev-Subdomain und KV-Speicher bei Bedarf an und veröffentlicht den Worker (läuft in GitHub Actions, wird ohne Secrets übersprungen).
