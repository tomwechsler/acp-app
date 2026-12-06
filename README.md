# ACP Selbstbewertung

Statische Web App, mit der Firmen eine Selbstbewertung nach dem [Active Cyber Program (ACP)](https://github.com/tomwechsler/active-cyber-program) durchführen. Gehostet auf Azure Static Web Apps.

**Die App speichert keine Daten.** Alle Eingaben bleiben im Arbeitsspeicher des Browsers. Es gibt kein Backend, keine Cookies, keinen Local Storage, keine Analyse-Tools und keine externen Ressourcen. Eine Content Security Policy (`connect-src 'none'`) blockiert zusätzlich jede Datenübertragung. Einen Zwischenstand kann die Person selbst als Datei auf ihrem Gerät speichern und später wieder laden; die Datei entsteht und wird gelesen nur im Browser.

## Ablauf in der App

1. Start mit Datenschutzhinweis; «Gespeicherte Bewertung laden» liest eine zuvor gespeicherte Datei und führt zum ersten offenen Control
2. Firmendaten (freiwillig, nur für die Kopfzeile des Resultats)
3. Auswahl der Domänen (Abwahl von Pflichtdomänen ergibt eine «Teilbewertung»)
4. Bewertung jedes Controls mit 0–3 oder N/A (N/A bei KO-Controls gesperrt), mit Leitfragen, Bewertungshilfe («Zeigen lassen», typisch für 2 und 3) und Glossar («Begriffe erklärt»); pro Control aufklappbar der «Bezug zu Standards» (NIS2, ISO/IEC 27001, NIST CSF, bei KI zusätzlich NIST AI RMF und ISO/IEC 42001); «Zwischenstand speichern» sichert Firmendaten, gewählte Domänen und Antworten als JSON-Datei
5. Resultat: Gesamtscore, Reifegrad (Selbsteinschätzung; ab Level 4 mit Hinweis, das Ergebnis anhand der Nachweise kritisch zu prüfen), wichtigste nächste Schritte (ohne Controls mit 0 oder 1: die Controls mit Score 2 und die Nachweise zu den KO-Controls), Scores pro Domäne (mit Anzahl N/A), KO-Controls, Zertifizierungsreife (Indikation, mit Liste der als N/A markierten Controls, die im Assessment begründet sein müssen), «Ihr Resultat im Bezug zu Standards» (ISO/IEC 27001, NIS2, NIST CSF 2.0 und, falls Domäne 11 bewertet wurde, ISO/IEC 42001, NIST AI RMF und OWASP GenAI LLM Top 10); «Drucken / als PDF speichern» sichert das Resultat inkl. aller Antworten lokal im Browser, «Antworten als Datei speichern» die Antworten zum späteren Laden

### Datei «Zwischenstand»

`src/js/savefile.js` erstellt und liest die Datei. Sie enthält Format und Formatversion, einen Hinweis zur Vertraulichkeit, die Framework-Version, das Speicherdatum, die Firmendaten, die gewählten Domänen und die Antworten der gewählten Domänen (0–3 oder `"na"`). Ein Resultat wird nicht gespeichert, sondern beim Laden neu berechnet.

Beim Laden wird nur übernommen, was zu dieser App passt: bekannte Domänen und Controls, gültige Antworten (kein N/A bei KO-Controls), Branche und Grösse aus den Auswahllisten, Texte höchstens 120 Zeichen, Dateien höchstens 100 KB. Alles andere wird verworfen und gezählt. Stammt die Datei aus einer anderen Framework-Version, weist die App darauf hin.

## Projektstruktur

```text
acp-app/
├─ active-cyber-program/        ACP-Repository als Git-Submodule (nur lesen)
├─ build/
│  ├─ build_data.py             liest Fragenkatalog inkl. Bewertungshilfe, Glossar und Control-Mapping, prüft sie, schreibt src/data/acp-data.js
│  └─ scoring-model.sha256      geprüfte Fassung von scoring-model.md
├─ src/                         wird veröffentlicht
│  ├─ index.html                Startseite, auch als statisches HTML für Suchmaschinen
│  ├─ ueber-acp.html            Was ACP ist, was geprüft wird und was die Selbstbewertung nicht ist
│  ├─ unterstuetzung.html       Angebote von Wechsler Information Solution mit Richtpreisen
│  ├─ datenschutz.html
│  ├─ 404.html                  Fehlerseite mit Kopfzeile und Links, für Suchmaschinen gesperrt (noindex)
│  ├─ robots.txt, sitemap.xml   für Suchmaschinen
│  ├─ js/app.js                 Oberfläche und Ablauf
│  ├─ js/scoring.js             Rechenregeln nach scoring-model.md
│  ├─ js/standards.js           Auswertung «Bezug zu Standards» nach control-mapping.md
│  ├─ js/savefile.js            Zwischenstand als Datei speichern und laden
│  ├─ css/styles.css
│  ├─ assets/                   Logo, Favicon, Bild für die Linkvorschau
│  ├─ data/acp-data.js          generiert, nicht im Git
│  └─ staticwebapp.config.json  Sicherheits-Header
├─ tests/scoring.test.mjs       Tests der Rechenlogik
├─ tests/standards.test.mjs     Tests der Auswertung «Bezug zu Standards»
├─ tests/savefile.test.mjs      Tests der Datei «Zwischenstand»
├─ LICENSE                      Rechte am Code und Lizenz der Framework-Inhalte
└─ .github/                     Workflow und Dependabot
```

## Lokal arbeiten

```bash
git submodule update --init          # einmalig nach dem Klonen
python3 build/build_data.py          # Daten erzeugen und prüfen
python3 -m http.server 8080 --directory src
```

Dann <http://localhost:8080> öffnen. In VS Code gibt es dafür die Tasks «ACP: Daten bauen», «ACP: Tests (macOS)» und «ACP: Lokal starten» (Terminal → Run Task).

Tests: `node tests/scoring.test.mjs`, `node tests/standards.test.mjs` und `node tests/savefile.test.mjs`, auf macOS ohne Node.js mit `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m` statt `node`.

## Wie Änderungen im ACP-Repository in die App kommen

1. Dependabot prüft jeden Montag, ob das ACP-Repository neue Commits hat, und öffnet einen Pull Request mit dem neuen Submodule-Stand.
2. Der Workflow baut die Daten neu und prüft sie: 11 Domänen, Control-IDs identisch mit der Checkliste, Bewertungshilfe bei jedem Control vollständig, KO-Controls und kritische Domänen konsistent, Version stimmt, Übersetzung aktuell, Control-Mapping vollständig und widerspruchsfrei, Tests grün.
3. Nach dem Merge veröffentlicht der Workflow die neue Version automatisch.

Sofort aktualisieren statt auf Dependabot zu warten:

```bash
git submodule update --remote active-cyber-program
python3 build/build_data.py
git commit -am "ACP-Framework aktualisiert" && git push
```

### Wenn sich die Anzahl Controls ändert

Die Tests in `tests/scoring.test.mjs` prüfen die Anzahl Controls pro Domäne und rechnen die Beispiele des ACP-Repositorys nach. Kommen Controls dazu, schlägt der Workflow im Dependabot-Pull-Request fehl, bis die Tests angepasst sind. Die bisherige Version bleibt solange online. Ebenso stoppt der Build, bis die Zahlen in der statischen Startseite von `src/index.html` angepasst sind (siehe «Suchmaschinen und Linkvorschau»).

### Wenn sich das Scoring-Modell ändert

Die Rechenregeln stehen in `src/js/scoring.js`. Ändert sich `assessment/scoring-model.md`, stoppt der Build mit «Scoring-Modell geändert – Logik prüfen». Dann:

1. Änderungen im Scoring-Modell lesen und `src/js/scoring.js` sowie die Tests anpassen.
2. `python3 build/build_data.py --accept-scoring-model` ausführen.
3. `build/scoring-model.sha256` mitcommitten.

KO-Controls, Reifegrad-Grenzen und Zertifizierungsschwellen liest der Build direkt aus dem Scoring-Modell; dafür ist keine Code-Änderung nötig.

### Wenn sich das Control-Mapping ändert

Die Referenzen pro Control und die Zeilen der Ansicht «Bezug zu Standards» liest der Build aus `framework/control-mapping.md`. Er bricht ab, wenn eine Tabelle defekt ist, ein Control fehlt oder doppelt vorkommt, ein Control-Text von der Checkliste abweicht, eine Referenz ungültig ist oder die Controls und Zahlen der Übersichten (NIS2, NIST CSF, ISO/IEC 42001, NIST AI RMF) nicht zu den Domänentabellen passen.

Die OWASP-Ansicht liest die Übersicht «OWASP GenAI LLM Top 10 2026» (`OWASP_LLM_EDITION` in `build/build_data.py`). Erscheint eine neue Ausgabe, stoppt der Build, bis die Überschrift dort angepasst ist.

Die deutschen Bezeichnungen der NIS2-Zeilen stehen in `build/build_data.py` (`NIS2_LABELS`). Kommt in der NIS2-Übersicht des Mappings eine Zeile dazu oder ändert sich ihre erste Spalte, stoppt der Build, bis die Bezeichnung dort ergänzt ist.

## Suchmaschinen und Linkvorschau

* `src/index.html` enthält Titel, Beschreibung, die kanonische Adresse `https://acp.videotrainer.ch/` und die Vorschau für geteilte Links (Open Graph, Bild `src/assets/og-image.png`, 1200 × 630 Pixel).
* Die Startseite steht zusätzlich als statisches HTML in `src/index.html`, damit Suchmaschinen und Linkvorschauen auch ohne JavaScript Text finden. Die App ersetzt sie beim Laden durch dieselbe Startseite aus `src/js/app.js`. Wird der Text der Startseite geändert, beide Stellen anpassen. Die Zahl der Controls und Domänen prüft der Build.
* `src/robots.txt` erlaubt alles und verweist auf `src/sitemap.xml`. Die Fehlerseite ist mit `noindex` markiert.
* Die App ist auch unter der Standardadresse der Azure Static Web App erreichbar. Die kanonische Adresse zeigt Suchmaschinen, dass `acp.videotrainer.ch` gilt.
* Es gibt keine Analyse- oder Tracking-Werkzeuge. Google Search Console und Bing Webmaster Tools brauchen keinen Code auf der Seite, wenn die Domain über einen DNS-Eintrag bestätigt wird.

## Lizenz

* **Code der App:** © Wechsler Information Solution, alle Rechte vorbehalten. Der Quellcode ist öffentlich, damit die Datenschutzaussagen nachprüfbar sind. Kopieren, Verändern, Weitergeben oder Verwenden für eigene Angebote ist ohne schriftliche Zustimmung nicht erlaubt.
* **Inhalte des ACP-Frameworks** (Controls, Leitfragen, Bewertungshilfe, Glossar, Control-Mapping): [CC BY-ND 4.0](https://creativecommons.org/licenses/by-nd/4.0/deed.de), siehe [active-cyber-program](https://github.com/tomwechsler/active-cyber-program).
* **Name, Logo, Zertifizierung und Trust Label** «Active Cyber Program» bzw. «ACP» sind nicht lizenziert; es gilt die [Richtlinie zu Marke und Zertifizierung](https://github.com/tomwechsler/active-cyber-program/blob/main/docs/trademark.md).

Details: [LICENSE](LICENSE).

## Veröffentlichung

Der Workflow `.github/workflows/deploy.yml` veröffentlicht bei jedem Push auf `main`. Er braucht das GitHub-Secret `AZURE_STATIC_WEB_APPS_API_TOKEN_ICY_TREE_0C0564203` (Deployment-Token der Static Web App, von VS Code beim Erstellen angelegt).
