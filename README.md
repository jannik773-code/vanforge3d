# VanForge 3D

Maßhaltige Camper-Ausbauplanung für den **Toyota Proace City** (HSN 5013 / TSN AOM) als lokale Desktop-Anwendung
(Tauri 2 + React/TypeScript + Three.js). Läuft vollständig offline. Oberfläche auf Deutsch.
Zusätzlich als **Browser-Version** in einer einzigen HTML-Datei: `npm run build:web` → `dist-web/VanForge3D.html`.

> Entwicklungsstand: **Phase 1 abgeschlossen, Teile von Phase 2–5 begonnen.** Siehe [docs/UEBERGABE.md](docs/UEBERGABE.md)
> für den exakten Stand, offene Punkte und bekannte Einschränkungen.

![Beispielprojekt](docs/screenshot-schubladen-offen.png)

## Im Browser nutzen

* **Online:** [VanForge 3D im Browser](https://claude.ai/artifact/M34FZjXJcAABagSSQhbShh) (Anmeldung bei Claude nötig; Speichern lädt die Projektdatei herunter).
* **Als Datei, offline:** [`browser/VanForge3D.html`](browser/VanForge3D.html) herunterladen (auf GitHub die Datei öffnen →
  „Download raw file“) und per Doppelklick in Chrome, Edge oder Opera GX öffnen. Alles steckt in dieser einen Datei, kein
  Internet nötig. „Speichern“ öffnet einen Datei-Dialog; danach speichert Strg+S in dieselbe `.vanforge`-Datei.
  Automatische Sicherung und eigene Vorlagen liegen im Speicher des Browsers.
* Neu bauen: `npm run build:web` (aktualisiert auch `browser/VanForge3D.html`). Die CI hängt die Datei bei jedem Build
  zusätzlich als Artefakt „VanForge3D-Browser“ an.

## Funktionen (implementiert und getestet)

* 3D-Fahrzeugmodell aus einer austauschbaren Fahrzeugdefinition (`src/vehicle/data/*.json`) – jedes Maß mit
  Nachweisstatus BESTÄTIGT / GEMESSEN / ABGELEITET / GESCHÄTZT / UNBEKANNT, Quelle, Toleranz, Variante
* Rechte Schiebetür mit Freihaltezone, Hecköffnung, Radkästen beidseitig, **keine Trennwand** (Trennwandebene nur gestrichelt markiert)
* Unbestätigte Geometrie wird orange und mit ±Toleranz angezeigt
* Messassistent: Maße am Fahrzeug eintragen → Status GEMESSEN, Geometrie und Kollisionen werden sofort neu berechnet
* L1/L2 umschaltbar
* Ausbauschichten (Dämmung, Verkleidung, Bodenaufbau, Decke, Radkastenverkleidung) mit Anzeige des nutzbaren Innenraums
* Holzplatten (Voreinstellungen 9/12/15/18 mm, frei wählbar), Quader, parametrische Möbel (Schrank, Küchenmodul,
  Sitzbank-Korpus, Bettunterbau, Staubox) über Assistenten
* Parametrische Korpusse: **Außenmaße bleiben fixiert**, wenn Plattenstärken geändert werden; stabile Bauteilnummern
* Schubladen mit seitlichem Teleskopauszug: mit der rechten Maustaste ziehen, Klick auf den Griff, Schieberegler oder numerisch;
  Bewegungsgrenzen werden eingehalten; Teil- und Vollauszug; „Alle öffnen/schließen“
* Kollisionsprüfung: Broad-Phase (AABB) + Narrow-Phase (Separating Axis Test für orientierte Quader) mit **exakt
  berechneter Eindringtiefe**, Mindestabständen, Konflikten mit Türöffnungen, Hinweisen bei unsicherer Fahrzeuggeometrie
* Bewegungsprüfung entlang des gesamten Auszugswegs (Zwischenpositionen in einstellbaren Schritten)
* Baugruppen: gruppieren, auflösen, duplizieren, spiegeln an der Fahrzeugmitte, ein-/ausblenden (Kollisionsprüfung bleibt aktiv), sperren
* Verschieben mit der rechten Maustaste, Drehen per Gizmo, oder numerisch, Fangraster, Drehraster
* Ansichten: Perspektive, Draufsicht, Seiten, Front, Heck (orthografisch), Innenraum auf Augenhöhe, Fokus, Reset,
  Röntgen, Dach/Wände/Heck/Kabine ausblendbar, Schnittebene X/Y/Z
* Messwerkzeug (Abstand zweier Punkte mit ΔX/ΔY/ΔZ)
* Undo/Redo (100 Schritte), Speichern/Öffnen/Speichern unter, versioniertes JSON-Projektformat mit Migration,
  atomisches Schreiben mit `.bak`-Sicherung, automatische Sicherung (rotierend), Wiederherstellen nach Absturz
* Stückliste mit Bauteilnummer, Maßen, Material, Anzahl, Kanten, Baugruppe, geschätztem Gewicht, Materialbedarf;
  CSV-Export (Excel-kompatibel, deutsches Format)
* Export: Projekt-JSON, Stückliste CSV, 3D-Szene GLB
* Einfacher Modus / Expertenmodus, dunkles und helles Farbschema

## Koordinatensystem

Einheit **mm**. X = Breite (+ rechts, Schiebetürseite, 0 = Fahrzeugmitte), Y = Länge (+ vorne, 0 = hintere Ladekante),
Z = Höhe (+ oben, 0 = Laderaumboden-Blech). Die Darstellung (Three.js, Meter, Y-oben) wird ausschließlich über einen
Wurzelknoten umgerechnet (`src/core/units.ts`); Konstruktionsdaten werden nie in Szeneneinheiten gespeichert.

## Architektur

```
src/core/          Reine Logik ohne UI (vollständig getestet)
  units.ts           Einheiten, Raster, Formatierung
  model.ts           Datenmodell (Projekt, Bauteile, Baugruppen, Gelenke, Schichten, Materialien)
  transforms.ts      Transformationen, Hierarchie, Gelenkmatrizen
  collision.ts       OBB, AABB, Separating Axis Test (Eindringtiefe/Spalt)
  analysis.ts        Statische Prüfung und Bewegungsprüfung
  generators.ts      Parametrischer Korpus mit Schubladen
  project.ts         Projektoperationen (Hinzufügen, Gruppieren, Duplizieren, Spiegeln …)
  bom.ts             Stückliste, Materialbedarf, CSV
  serialization.ts   Projektdatei, Schema-Validierung (zod), Migrationen
src/vehicle/       Fahrzeugdefinition (JSON), Auflösung inkl. Kalibrierung, Geometrieerzeugung
src/state/         Zustand (zustand), Undo/Redo, abgeleitete Analysen
src/viewport/      React-Three-Fiber-Szene, Interaktion (Auswahl, Schubladen ziehen, Gizmo, Messen, Schnitt)
src/ui/            Werkzeugleiste, Seitenleisten, Dialoge
src/io/            Dateizugriff (Tauri-Befehle bzw. Browser-Download)
src-tauri/         Rust: atomisches Speichern mit Sicherung, Autosave-Rotation, Dateidialoge
tests/             Vitest (Geometrie, Kollision, Serialisierung, Referenzmaße)
e2e/               Playwright-Akzeptanztests A, C, D, F, G
```

## Entwicklung

```bash
npm install
npm run dev          # Browser-Vorschau auf http://localhost:1420
npm run tauri:dev    # Desktop-Fenster
npm run typecheck
npm test             # Unit-Tests
npm run e2e          # Akzeptanztests (Chrome/Edge nötig, ggf. CHROME_PATH setzen)
cargo test --manifest-path src-tauri/Cargo.toml
```

## Windows-Build (empfohlen: auf Windows selbst)

Voraussetzungen: Node.js 22 LTS, Rust (rustup, stable, MSVC), Visual Studio 2022 Build Tools mit „Desktopentwicklung mit C++“.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

Ergebnis: `src-tauri\target\release\bundle\nsis\VanForge 3D_0.1.0_x64-setup.exe` und `...\msi\VanForge 3D_0.1.0_x64_de-DE.msi`.
Der Installer bettet den **WebView2-Offline-Installer** ein (`webviewInstallMode: offlineInstaller`), damit auch Rechner
ohne Internet installieren können. Alternativ baut der GitHub-Workflow `.github/workflows/windows-build.yml` beide Installer.

Cross-Build unter Linux (so wurde der beiliegende Test-Installer erzeugt, experimentell):

```bash
sudo apt install mingw-w64 nsis
rustup target add x86_64-pc-windows-gnu
npx tauri build --target x86_64-pc-windows-gnu --bundles nsis \
  --config '{"bundle":{"windows":{"webviewInstallMode":{"type":"downloadBootstrapper"}}}}'
```

## Mac-Build

Der GitHub-Workflow baut zusätzlich eine **Universal-.dmg** (Apple Silicon und Intel, ab macOS 11). Fertige Installer für
Windows und Mac liegen nach jedem Push auf `main` in der GitHub-Release **„aktuell“** (Releases zählen nicht zum
Artifact-Speicherkontingent).

Die App ist nicht von Apple notarisiert. Beim ersten Öffnen: `.dmg` öffnen, „VanForge 3D“ in „Programme“ ziehen, App
starten – macOS blockiert sie. Dann **Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“** und bestätigen.
Meldet macOS „ist beschädigt“, einmal im Terminal ausführen: `xattr -cr "/Applications/VanForge 3D.app"`.

Lokal auf einem Mac: `rustup target add aarch64-apple-darwin x86_64-apple-darwin` und
`npx tauri build --target universal-apple-darwin --bundles dmg`.

## Hinweis

VanForge 3D ersetzt keine statische Berechnung, keine technische Abnahme und keine fachgerechte Elektro- oder Gasinstallation.
