# ABIQUEST

Lernplattform für zwei getrennte Profile: Wirtschaftsfachwirt (IHK) und Abitur.
Local-first (IndexedDB), PWA, austauschbare KI-Anbieter, funktioniert komplett ohne API.

## Nutzen
Die App wird bei jedem Push auf `main` automatisch getestet, gebaut und über GitHub Pages veröffentlicht:
https://eskalation87.github.io/abiquest/ – auf dem iPhone in Safari öffnen → Teilen → Zum Home-Bildschirm.

## Lokal entwickeln
```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 17 Unit-Tests
npm run build      # PWA nach dist/ (z. B. kostenlos auf GitHub Pages / Netlify hosten)
```

## Optional: KI per API
```bash
cp server/.env.example server/.env   # Schlüssel eintragen
npm run proxy                        # http://127.0.0.1:8787
```
Schlüssel bleiben im Proxy, nie im Browser. Kostenlos lokal: Ollama (http://localhost:11434).
Ohne beides: Übergabe-Workflow (Kopieren → ChatGPT/Claude/Gemini → Antwort einfügen).

Architektur, Datenmodell und Status: docs/ARCHITEKTUR.md
