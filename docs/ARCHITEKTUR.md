# ABIQUEST – Phase 1: Architektur, Datenmodell, Entwicklungsplan

## 1. Leitprinzipien

| Prinzip | Umsetzung |
|---|---|
| Kostenlos betreibbar | Läuft komplett im Browser (PWA). Kein Pflicht-Server, keine Pflicht-API. |
| Local-first | Alle Daten in IndexedDB (Dexie). Export/Import als JSON. |
| KI austauschbar | Ein einheitliches `AIProvider`-Interface. Anbieter sind Adapter. |
| Funktioniert ohne API | „Externer KI-Modus“: Anfrage mit Lernkontext kopieren → ChatGPT/Claude/Gemini im Browser öffnen → Antwort zurück einfügen. |
| API-Schlüssel geschützt | Variante A (streng): Schlüssel nur im Proxy – lokal (`server/.env`) oder kostenlos als Cloudflare-Worker (`server/cloudflare-worker.js`, Anleitung `docs/CLOUDFLARE.md`, Zugangs-Token). Variante B (bequem, iPhone): Schlüssel in der App, AES-GCM-verschlüsselt mit nicht exportierbarem Geräteschlüssel (`src/ai/secrets.ts`), nie in Sicherungen. |
| Getrennte Lernbereiche | Jeder Datensatz trägt `profileId`. Alle Zugriffe laufen über ein Repository, das immer nach `profileId` filtert. Optionale PIN pro Profil. |
| Keine erfundenen Prüfungsinhalte | Die Struktur des Wirtschaftsfachwirts folgt der Verordnung vom 26.08.2008 (WBQ + HSQ). Inhalte für Abitur hängen vom Bundesland ab und werden pro Profil konfiguriert. |

## 2. Systemübersicht

```
┌──────────────────────── Browser (PWA, offline-fähig) ────────────────────────┐
│ UI (React + TypeScript + Tailwind)                                           │
│  Dashboard · Lernbereich · Karteikarten · Tutor · Prüfung · Plan · Einst.    │
│        │                                                                     │
│ Domain-Logik (reines TS, getestet)                                           │
│  srs.ts (Spaced Repetition) · xp.ts (XP, Level, Anti-Farming, Streak)        │
│  planner.ts (Rückwärtsplanung) · report.ts (Lernstandsbericht)               │
│        │                                                                     │
│ Repository (profileId-gebunden) ── Dexie ── IndexedDB                        │
│        │                                                                     │
│ KI-Schicht: AIProvider-Interface                                             │
│  ├─ ExternalProvider  (Copy/Paste-Übergabe, immer verfügbar, 0 €)            │
│  ├─ OllamaProvider    (lokales Modell, 0 €, optional)                        │
│  └─ ProxyProvider ──HTTP──► lokaler Node-Proxy (optional)                    │
└──────────────────────────────────────────────────────────────────────────────┘
                                 │
              ┌──────────────────▼──────────────────┐
              │ server/proxy.mjs (Node, ohne Deps)   │
              │ Keys aus .env · Adapter:             │
              │ anthropic · openai · gemini ·        │
              │ openai-compatible                    │
              │ /api/models · /api/chat · /health    │
              └──────────────────────────────────────┘
```

## 3. Datenmodell (IndexedDB, Dexie-Schema v1)

| Tabelle | Schlüssel / Indizes | Inhalt |
|---|---|---|
| `profiles` | `id` | Name, Typ (`wfw` / `abitur`), PIN-Hash+Salt, Farbe, Einstellungen (Theme, Tagesziel), Typ-spezifisch: Weiterbildungsbeginn, Bundesland, Prüfungstermine |
| `subjects` | `id, profileId` | Fach/Handlungsbereich, Prüfungsteil, schriftlich/mündlich, Prüfungsdatum, Niveau (eA/gA) |
| `topics` | `id, profileId, subjectId` | Thema mit Status (neu / in Arbeit / verstanden) |
| `cards` | `id, profileId, subjectId, due` | Karteikarte + SRS-Zustand (Ease, Intervall, Wiederholungen, Fälligkeit, Fehlerzahl) |
| `reviews` | `id, profileId, cardId, at` | Jede Abfrage (Bewertung, Dauer) → Fehlerhistorie |
| `materials` | `id, profileId, subjectId` | Datei als Blob + extrahierter Text, Typ, Größe |
| `chats` | `id, profileId` | Tutor-Verläufe (Nachrichten, Fach, verwendeter Anbieter) |
| `exams` | `id, profileId, subjectId` | Prüfungssimulationen: Dauer, Aufgabe, Antwort, Punkte, Feedback |
| `xpEvents` | `id, profileId, at, kind` | XP-Ledger (Quelle der Wahrheit für XP/Level) |
| `sessions` | `id, profileId, start` | Lernzeiten (Fokus-Timer) |
| `achievements` | `[profileId+key]` | Freigeschaltete Achievements |
| `plans` | `id, profileId` | Lernplan-Einträge (Datum, Fach, Aufgabe, erledigt) |
| `snapshots` | `id, profileId, at` | Automatische Versionsstände (letzte 10 pro Profil) |
| `aiConfig` | `id` | Proxy-URL, Ollama-URL, Modus, Aufgaben→Modell-Zuordnung, Nutzungslog (keine Schlüssel!) |

XP und Level werden **nie** als Zahl gespeichert, sondern aus `xpEvents` berechnet → Manipulation durch Doppelklick unmöglich, Backups konsistent.

## 4. KI-Schicht

```ts
interface AIProvider {
  id: string; label: string; kind: 'external' | 'ollama' | 'proxy';
  isAvailable(): Promise<boolean>;
  listModels(): Promise<string[]>;
  chat(req: ChatRequest): Promise<ChatResponse>;   // external: wirft "HandoffRequired"
}
```

- **Automatischer Modus:** Aufgabenklasse (`explain`, `quiz`, `grade`, `cards`) → zugewiesenes Modell; sonst erstes verfügbares.
- **Manueller Modus:** Nutzer wählt Anbieter + Modell im Tutor.
- **Kostenloser Modus:** nur `external` und `ollama`.
- **Externer Modus:** immer möglich; Prompt enthält Rolle, Profil, Fach, Wissensstand, schwache Karten, Verlauf.
- ChatGPT Free hat keine API → es gibt dafür bewusst **keine** direkte Verbindung, nur die Übergabe.

## 5. Gamification-Regeln (Anti-Farming)

| Ereignis | XP | Schutz |
|---|---|---|
| 15 min Fokus-Lernen | 15 | Timer zählt nur bei sichtbarem Tab; max. 8×/Tag |
| Lerneinheit abgeschlossen (≥ 10 echte Karten-Reviews) | 30 | max. 4×/Tag |
| Thema als „verstanden“ markiert | 50 | nur wenn ≥ 5 Karten des Themas zuletzt „gut“; 1× pro Thema |
| Wissenstest bestanden (≥ 70 %) | 75 | gleiche Karte zählt max. 1×/Tag |
| Prüfungssimulation abgeschlossen | 100 | Mindestdauer 50 % der Prüfungszeit |
| Karte wiederholt | 1–3 | nur wenn fällig; nicht fällige Karten geben 0 XP |

Streak: Ein verpasster Tag verbraucht einen „Freeze“ (1 pro 7 Streak-Tage, max. 3). Ohne Freeze beginnt die Serie neu – XP und Level bleiben immer erhalten.

## 6. Wirtschaftsfachwirt – offizielle Struktur (VO vom 26.08.2008)

**Teil 1: Wirtschaftsbezogene Qualifikationen (WBQ)** – schriftlich, offene Fragen
1. Volks- und Betriebswirtschaft · 2. Rechnungswesen · 3. Recht und Steuern · 4. Unternehmensführung

**Teil 2: Handlungsspezifische Qualifikationen (HSQ)** – zwei schriftliche Situationsaufgaben (je 240 min) über:
Betriebliches Management · Investition, Finanzierung, betriebliches Rechnungswesen und Controlling · Logistik · Marketing und Vertrieb · Führung und Zusammenarbeit
+ situationsbezogenes Fachgespräch mit Präsentation (Schwerpunkt Führung und Zusammenarbeit).

Hinweis: „Personalmanagement“ und „Projektmanagement“ sind keine eigenen Prüfungsbereiche; sie sind Inhalte innerhalb von *Führung und Zusammenarbeit* bzw. *Betriebliches Management* und werden in der App dort als Themen geführt. Die Prüfungsdauern der WBQ-Fächer bitte mit der eigenen IHK abgleichen (in der App editierbar).

## 7. Entwicklungsplan

| Phase | Inhalt | Status |
|---|---|---|
| 1 | Architektur, Datenmodell | ✅ fertig |
| 2 | Profile, PIN, getrennte Bereiche | ✅ fertig |
| 3 | Dashboard, Navigation, Dark/Light, responsive | ✅ fertig |
| 4 | Tutor (Chat, Unterlagen mit Quellen, Verlauf, Sprache), Karteikarten mit SRS aus Unterlagen | ✅ fertig |
| 5 | Multi-KI: External, Ollama, direkt (Gemini/Claude/OpenAI/kompatibel, verschlüsselt), Proxy lokal oder Cloudflare, Kosten in € | ✅ fertig |
| 6 | WfW-Modul: offizielle Struktur, Themen, Praxisbezug Spedition/Luftfracht; Lernzettel, Quiz, Übungsaufgaben je Thema aus eigenen Unterlagen | ✅ fertig (Inhalte entstehen aus den eigenen Unterlagen) |
| 7 | Abitur-Modul: Hamburger Externenprüfung (ILS), 8 Fächer, eA frei einstellbar, Termine änderbar, Themen automatisch aus Inhaltsverzeichnissen, mündliche Prüfung mit Sprachtraining (Fremdsprachen in Zielsprache) | ✅ fertig |
| 8 | Gamification, Quests, Achievements, Lernplan mit Schwächen-Analyse | ✅ fertig |
| 9 | Speicherung, Export/Import, Snapshots, Lernstandsbericht | ✅ fertig |
| 10 | Tests | ✅ 68 Unit-Tests (Vitest) + 5 Browser-Tests (Playwright, iPhone-Größe, KI nachgebildet) – laufen bei jedem Push vor dem Deploy |

### Noch offen (nächste Iterationen)
- DOCX-/PPTX-Textextraktion; bessere Handschrifterkennung
- Automatische Zuordnung von Material zu Fach/Thema per KI
- Sprachtraining (Web Speech API) für mündliche Prüfungen
- Kuratierte Lernskripte und Aufgabenpools je Handlungsbereich
- Kalender-Abgleich mit echten Unterrichtsterminen
- Verschlüsselung der lokalen Daten mit PIN-abgeleitetem Schlüssel

## 8. Abitur – Hamburger Externenprüfung (ILS)
- 8 Prüfungsfächer: 4 schriftlich, 4 mündlich. Schriftlich Pflicht: Deutsch, eine Fremdsprache, Mathematik + ein weiteres Fach; zwei schriftliche Fächer auf eA.
- In der App: Verteilung und eA je Fach umschaltbar, Live-Prüfung gegen diese Regeln.
- Termine: gemeinsamer Termin „schriftlich ab“ / „mündlich ab“ im Profil, optional pro Fach überschreibbar, jederzeit leer lassbar. Ohne Termin plant der Lernplan gleichmäßig.
- Prüfungszeiten vorbelegt (eA 300, gA 240, mündlich 20 Min.) – bitte mit den ILS-Unterlagen abgleichen.

## 9. Texterkennung für Materialien
- PDFs mit Textebene: pdf.js liest den Text beim Hochladen automatisch aus.
- Scans und Fotos: Tesseract-OCR (deutsch) auf Knopfdruck, komplett lokal im Browser. Die Dateien (Worker, WASM-Kern, Sprachdaten) liegen selbst gehostet unter `ocr/` (siehe `scripts/copy-ocr.mjs`), es werden keine fremden Server kontaktiert.
- Erkannter Text ist editierbar und steht dem Tutor als Kontext zur Verfügung.

## 10. Unterlagen als Prüfungsstoff (Retrieval)

Alle KI-Funktionen stützen sich auf die hochgeladenen Unterlagen (`src/domain/retrieval.ts`, läuft auf dem Gerät):

- **Zerlegung:** Dokumenttext → Abschnitte (~1.800 Zeichen) mit Seitenangabe aus den `--- Seite N ---`-Marken.
- **Suche:** BM25 mit einfacher deutscher Normalisierung (Umlaute, Endungen, Teilwörter für Komposita).
- **Tutor:** Standard „Alle meine Unterlagen" des Fachs (inkl. nicht zugeordneter). Passen alle Unterlagen in ~24.000 Zeichen, gehen sie vollständig mit, sonst die passendsten Abschnitte zur Frage und den letzten Fragen. Regeln im Prompt: Unterlagen haben Vorrang, Quellen nennen, Fehlendes ausdrücklich sagen, Zusatzwissen kennzeichnen. Quellen erscheinen unter jeder Antwort.
- **Karteikarten:** Dokument in Lernabschnitte (~9.000 Zeichen); Karten ausschließlich aus dem Abschnittstext, mit Seitenangabe an der Karte (`Card.source`). Erledigte Abschnitte werden je Dokument gespeichert (`Material.cardSections`).
- **Prüfungen:** Aufgabe aus Abschnitten der Unterlagen (Schwerpunkt → Suche, sonst Zufallsauswahl); dieselben Auszüge werden an der Prüfung gespeichert (`Exam.sources`) und für mündliche Rückfragen und Korrektur verwendet.
- Ohne Unterlagen wird das sichtbar angezeigt, und die KI weist auf Allgemeinwissen hin.
- **Heft-Bereinigung** (`cleanStudyText`): Antwortlinien (`____`), Punktlinien, wiederkehrende Kopf-/Fußzeilen, Silbentrennung, Titel-/Impressum-/Verzeichnis-Seiten werden vor Suche und Kartenerstellung entfernt (Praxis-Heft BIOQ01: −45 % Text). Gilt nur für mehrseitige Dokumente; kurze Notizen bleiben unverändert.
- **Vorab-Erstellung:** Während die Karten eines Abschnitts geprüft werden, entstehen die des nächsten offenen Abschnitts im Hintergrund; „Übernehmen" zeigt sie sofort.

## 11. Themen aus Inhaltsverzeichnis, automatische Zuordnung, Lernstoff je Thema

- **Inhaltsverzeichnis** (`src/domain/toc.ts`): nummerierte Einträge („2.1 Biosphäre …… 17") werden erkannt; Kapitelanfänge werden im Text gesucht, sonst über den Abstand gedruckte/PDF-Seite geschätzt; Anhang („A. Lösungen") begrenzt das letzte Kapitel. Unterkapitel werden Themen („BIOQ01 · 1.1 Was ist Ökologie?"), `Material.chapters` speichert Seitenbereich + Thema.
- **Fach-Erkennung** (`src/domain/assign.ts`): ILS-Kürzel im Dateinamen (BIO, CHE, DEU, MAT, ENG, SPA, GES, PGW …), sonst Fachbegriffe im Text – nur bei eindeutigem Ergebnis. Fachwechsel zieht Themen und Karten mit.
- **Karten** aus einem Abschnitt bekommen automatisch das Kapitel-Thema → „Thema verstanden" funktioniert mit Heften.
- **Lernstoff je Thema** (`src/ui/StudyTools.tsx`, Tabelle `notes`, Schema v2): Lernzettel, Zusammenfassung, Multiple-Choice-Quiz (75 XP ab 70 %, je Thema 1×/Tag, Ergebnisse gespeichert) und Übungsaufgaben mit Musterlösung, jeweils nur aus den Kapitelseiten. Aufgaben/Lernzettel lassen sich im Tutor besprechen.
- **Schwächen-Analyse** (`src/domain/weakness.ts`): Sicherheit je Thema aus Karteikarten-Antworten der letzten 30 Tage (neuere zählen mehr) und Quiz-Ergebnissen (je Frage 1,5-fach), je Fach zusätzlich Prüfungssimulationen. Ab 4 Antworten bewertet, unter 70 % = Schwachstelle. Anzeige auf Startseite und in der Statistik (mit Sprung zu Quiz/Lernzettel oder Tutor), Lernplan plant Schwachstellen zuerst ein, Tutor kennt die schwachen Themen.
- **Word/PowerPoint** (`src/domain/office.ts`, fflate): Absätze, Aufzählungen, Tabellen (Zeile als „Zelle | Zelle“), Fußnoten; Folien mit Notizen als Seiten („--- Seite N ---“).
- **Sprachtraining** (`src/ui/speech.tsx`): Spracheingabe per Web-Speech-API (🎤 in mündlicher Prüfung und Tutor; Fallback: Diktierfunktion der iPhone-Tastatur), Vorlesen per `speechSynthesis` (pro Nachricht oder automatisch). Sprache nach Fach (Englisch → en-GB, Spanisch → es-ES); Fremdsprachen-Prüfungen laufen in der Zielsprache; Diktierfehler werden bei der Bewertung nicht angerechnet.

## 12. KI-Anbieter direkt, Kosten, Cloudflare-Proxy

- **Direkt aus der App** (`src/ai/providers.ts`): Gemini, Anthropic Claude (Header `anthropic-dangerous-direct-browser-access`), OpenAI und OpenAI-kompatible Anbieter (OpenRouter, Groq …, Adresse + Modell frei). Je Anbieter „Speichern & testen“; Anbieter mit Schlüssel werden im Automatik-Modus ohne Vorab-Prüfung direkt gefragt. Für Karten/Quiz wird bei Claude/OpenAI ein schnelleres Modell gewählt (haiku/mini), für Erklären/Korrigieren ein stärkeres.
- **Schlüssel-Ablage** (`src/ai/secrets.ts`): AES-GCM, Geräteschlüssel als nicht exportierbarer `CryptoKey` in IndexedDB; ältere Klartext-Schlüssel werden beim Öffnen der Einstellungen verschlüsselt.
- **Kosten**: Nutzung des laufenden Monats je Anbieter (Anfragen, Tokens ein/aus), Preise je 1 Mio. Tokens selbst eintragbar → Euro-Schätzung; Gemini Free = 0 €.
- **Cloudflare-Worker** (`server/cloudflare-worker.js`): gleiche Schnittstelle wie der lokale Proxy, Schutz über `ACCESS_TOKEN` (Header `x-abiquest-token`) und `ALLOWED_ORIGINS`.

## 13. Tests

- `npm test` – Unit-Tests (Vitest): SRS, XP/Anti-Farming, Backup, Externen-Regeln, Retrieval/Heft-Bereinigung, Inhaltsverzeichnis, Fach-Erkennung, Schwächen-Analyse, Gemini (Modellwahl, Überlastung, Zeitlimit, Schema), direkte Anbieter, Verschlüsselung, Word/PowerPoint, Cloudflare-Worker.
- `npm run test:e2e` – Browser-Tests (Playwright, iPhone 13): Heft hochladen → Fach/Themen → Lernzettel/Quiz/Karten; Word/PowerPoint; mündliche Englisch-Prüfung mit Spracheingabe/Vorlesen; Navigation beim Scrollen; verschlüsselter Claude-Schlüssel. Test-Unterlagen in `e2e/fixtures` sind selbst erstellt (keine fremden Inhalte). Lokal mit eigenem Chrome: `CHROME_PATH=/usr/bin/google-chrome npm run test:e2e`.
- GitHub Actions führt beides vor jedem Deploy aus; schlägt ein Test fehl, bleibt die bisherige Version online.

## 14. Offen / bewusst nicht umgesetzt

- Synchronisation zwischen Geräten (Daten bleiben pro Gerät; Übertragung per Sicherung).
- Echte Verschlüsselung der Lerndaten per PIN (PIN trennt die Profile nur im Alltag).
- Kalender-Abgleich der Unterrichtstermine (Termine werden im Lernplan eingetragen).
- Feste Lernskripte/Aufgabensammlungen ohne eigene Unterlagen – bewusst nicht, um keine Prüfungsinhalte zu erfinden; Inhalte entstehen aus den hochgeladenen Unterlagen.

## 15. Update-Hinweis („Neu in ABIQUEST")

- Nach jedem Update erscheint einmal pro Gerät ein kurzes Info-Fenster (`src/ui/UpdateInfo.tsx`), schließbar per ✕ oder „Alles klar“. Bei einer neuen Einrichtung erscheint es nicht.
- **Regel für jedes Update:** neuen Eintrag oben in `src/changelog.ts` – nur große, spürbare Änderungen (max. 4 kurze Zeilen), alles andere über `minor: true` als „Sicherheits- und Performance-Updates“. Ein Unit-Test prüft Länge und Eindeutigkeit.
- **Formeln** (`src/ui/math.ts`, KaTeX, nur bei Bedarf nachgeladen): $…$, $$…$$, \\(…\\), \\[…\\] in Tutor, Lernzettel, Quiz und Karten; beim Vorlesen in lesbaren Text umgewandelt. **Grundwissen:** Tutor erklärt Grundlagen vollständig auch ohne Unterlagen; Lernstoff je Thema entsteht ohne Heft aus Lehrbuchwissen (gekennzeichnet).
- **Tutorial** (`src/ui/Tour.tsx`): 7 Schritte mit eingebauten Beispielen je Profiltyp (WfW/Abitur), interaktiv (Hochladen, Tutor-Antwort mit Formel, Karte umdrehen/bewerten, AFB-Frage, Lernplan/XP, KI einrichten). Erscheint einmalig nach dem Anlegen eines Profils, wiederholbar unter Einstellungen → Tutorial. Speichert nichts, ruft keine KI auf.
- **Katzenlaute** (`src/ui/meow.ts`): kurze Aufnahme `public/keet-miau.mp3` (zugeschnitten, normalisiert, entrauscht; Tonhöhe je Laut leicht variiert), Freischaltung bei erster Berührung (iOS), je Profil abschaltbar (`settings.catSounds`). **Profil löschen:** langes Drücken (600 ms) oder Rechtsklick auf der Profilauswahl, Bestätigung, bei PIN-Schutz mit PIN.
- **iPhone-Optimierung:** Eingabefelder auf Touch-Geräten mindestens 16 px (verhindert iOS-Auto-Zoom), `text-size-adjust: 100%`, kein horizontales Überlaufen. e2e-Test `e2e/iphone.spec.ts` prüft alle Seiten auf 390 px Breite. **Tutor-Aufbau:** fachliche Antworten zuerst „Kurz & einfach“ (Alltagssprache, Vergleich), dann „Genauer“ (Fachbegriffe, Formeln, Rechenwege).
- **Datensicherheit:** `saveBackupFile()` teilt die Sicherung über das iOS-Teilen-Menü („In Dateien sichern" → iCloud Drive), sonst Download; `profile.lastExportAt`. Erinnerung auf dem Start-Bildschirm (`BackupReminder`): erstmals nach 2 Tagen, dann alle 7 Tage, „Später" = 2 Tage. Status „dauerhafter Speicher" + belegter Platz im Backup-Tab.
- **Tutor-Nachfragen:** Knöpfe unter der neuesten Antwort (`followUps()`): Anders erklären, Beispiel (WfW: Spedition/Luftfracht), Frag mich ab, Wie in der Prüfung?
- **Streaming:** `geminiStream()` (`:streamGenerateContent?alt=sse`) für das gemerkte Modell, wenn `onDelta` gesetzt ist (Tutor). Zeitlimit bis zum ersten Zeichen, danach 30 s Pause-Limit. Fallback auf normale Anfrage. Katzenlaut beim ersten Zeichen; nach Abschluss springt die Ansicht an den Anfang der Antwort.
- **Lern-Erinnerungen (Web-Push):** `server/push-worker.js` (Cloudflare, Cron 15 Min., VAPID + RFC 8291), App-Seite `src/domain/push.ts` + `src/ui/Reminders.tsx`, Anzeige im Service Worker (`public/sw.js`, Tippen öffnet die Kartenwiederholung). Lernen (XP) meldet „heute gelernt". Einrichtung: docs/PUSH.md.
