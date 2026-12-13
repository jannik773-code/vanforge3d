# VanForge 3D – Technischer Übergabestatus

Stand: 08.12.2026 · Version 0.1.0 · Schema-Version Projektdatei: 1

## 1. Fertige Funktionen (implementiert, getestet)

**Phase 1 – Fundament: vollständig**
Tauri-2-Shell (Rust), React 19 + TypeScript (strict), Vite, Three.js/React Three Fiber/Drei, Zustand-Store,
Kamerasteuerung (Orbit, Zoom, Pan, 7 Ansichten inkl. orthografisch und Augenhöhe, Fokus, Reset), Objektauswahl
(Baugruppe → Einzelteil, Strg-Mehrfachauswahl), parametrische Platten/Quader, Verschieben/Drehen per Gizmo und numerisch,
Maßänderung numerisch, Speichern/Öffnen/Speichern unter, Undo/Redo, Autosave mit Wiederherstellung.

**Phase 2 – Fahrzeug: großteils**
Fahrzeugdatenschema mit Nachweisstatus/Quelle/Toleranz/Variante/Prüfdatum, Proace-City-Definition (L1/L2),
Radkästen, Schiebetür rechts mit Freihaltezone, Hecköffnung/Heckpfosten, Trennwand entfernt, Dacheinzug, Kabine/Sitze
(geschätzt), Messassistent (Kalibrierung mit Status GEMESSEN), Quellen- und Genauigkeitsanzeige, Ausbauschichten mit
nutzbarem Innenraum.

**Phase 3 – Möbel: großteils**
Parametrischer Korpus mit fixierten Außenmaßen (Schrank, Küchenmodul, Sitzbank-Korpus, Bettunterbau, Staubox),
Baugruppen (gruppieren, auflösen, duplizieren, spiegeln, ausblenden, sperren), Materialzuweisung, Drag & Drop aus der
Bibliothek, Fangraster, Kollisionsprüfung mit exakter Eindringtiefe.

**Phase 4 – Mechanik: Kern**
Gelenksystem (Linear und Drehung im Kern), Schubladen mit Teleskopauszug, Grenzen, Maus-Ziehen, Griff-Klick,
Animation, mehrere gleichzeitig offene Schubladen, Bewegungsprüfung über den ganzen Weg.

**Phase 5 – Fertigung: teilweise**
Stückliste, Materialbedarf (Flächen-Untergrenze), geschätztes Gewicht, Zuladungsprüfung (sobald F.2/G eingetragen),
CSV-Export (Excel), JSON- und GLB-Export.

### Ergänzungen 08.12.2026 (Nutzer-Feedback)
- Helles, ruhiges Standard-Design; realistische Materialoberflächen (prozedural, offline): Holzmaserung entlang Faserrichtung, gebürstetes Metall, Stoff, Filz, Schaum.
- Fahrzeug-Außenmodell (`src/viewport/VanModel.tsx`): gerundete Karosserie aus Seitenprofil, Räder mit schwarzen Stahlfelgen, Scheiben, Leuchten, Stoßfänger, Schutzleisten, Spiegel, Dachträger. Schnittansicht (zugewandte Wand transparent). **Reine Darstellung** – Lage aus bestätigten Außenmaßen, Konturen nach Fotos GESCHÄTZT; Kollisionsprüfung nutzt weiterhin nur `vehicle/geometry.ts`. Schalter „Karosserie“.
- Fahrerhaus-Modell: Fahrersitz, Doppel-Beifahrerbank (2 Kopfstützen), Armaturenbrett unter der Scheibe, Lenkrad, Mittelkonsole, Bildschirm. Die Kollisions-Freihaltehüllen der Sitze bleiben als dezente Hüllen sichtbar.
- Verschieben: Möbel direkt mit der Maus auf der Bodenebene ziehen (Fangraster), Strg oder Umschalt = Höhe (auch während des Ziehens umschaltbar); Pfeiltasten = Rasterschritt (Umschalt ×10), Bild↑/↓ = Höhe, R = 90° drehen. Gizmo vergrößert.
- „＋ Neues Bauteil“ (Toolbar, Bibliothek, Taste N): Typ (Kühlbox, Powerstation, Batterie, Wassertank, Toilette, Kocher, Staubox, Matratze, Holzplatte, Schrank → Assistent, frei), Maße, Material, Platzierung.
- E2E-Tests N1 (neues Bauteil) und N2 (Ziehen + Pfeiltasten) ergänzt.
- Radausschnitt der Außenhaut nur im Radhaus (270 mm je Seite), keine durchgehende „Rolle“ mehr.
- Kaufteile (`src/core/products.ts`): Dometic CFX3 35, CFX3 45, CFF 45, Truma Cooler C44 (Herstellerangaben, BESTÄTIGT), Alpicool TWW35 (nur Händlerangabe, GESCHÄTZT), Berger Energy BEPS 1200 (1.024 Wh / 1.200 W) und EcoFlow DELTA 2 (1.024 Wh / 1.800 W). Mit Quelle, Art.-Nr., Gewicht. In der Stückliste zählt das Herstellergewicht. Feld `productId` am Bauteil (optional, Schema unverändert v1). Test N3.

### Ergänzungen 08.12.2026, Teil 2 (Zeichnen, WASD, Schiebetür)
- **Zeichnen** (Toolbar „✎ Zeichnen“, Taste B; `src/core/sketch.ts`, `src/viewport/SketchLayer.tsx`, Palette in `src/ui/ViewportOverlays.tsx`):
  Lineal (Linienzug, 15°-Winkelfang, Raster- und Punktfang, Umschalt = frei), Freihand (auf 4 mm ausgedünnt), Rechteck.
  Längen direkt eintippen: `1200` + Enter (Richtung = Maus), `1200<45` (Länge und Winkel), Rechteck `600x400`.
  Doppelklick/Esc beendet, Klick auf Startpunkt schließt. Ebenen: Boden (fertiger Boden), frei wählbare Höhe, Wand links/rechts (Innenwand).
  Skizzen werden im Projekt gespeichert (`Project.sketches`, optional, Schema v1), Liste im Tab „Projekt“: ein/aus, löschen,
  Rechteck „Als Platte“ (15 mm). Im Zeichenmodus: linke Maustaste zeichnet, rechte dreht, mittlere verschiebt.
- **Kamera mit Tastatur**: W/S vor/zurück, A/D seitlich, Q/E runter/hoch, Umschalt schneller. Deshalb Werkzeug-Kürzel geändert: Verschieben = V, Drehen = T.
- **Schiebetür rechts** (Darstellung): eigenes Türblatt mit Griff und Schutzleiste; „Schiebetür öffnen/schließen“ unten links im Ansichtsfenster.
  Bewegung: erst ca. 55 mm ausstellen, dann um Öffnungsbreite + 60 mm nach hinten. Türausschnitt per Clipping in der Außenhaut.
  Lage/Größe aus `door.sideFrontEdgeY`, `door.sideWidth`, `door.sideHeight` (Status siehe Maßliste, Vorderkante GESCHÄTZT); Bewegungsbahn selbst GESCHÄTZT.
- **Regler „Blech-Transparenz“** (0–100 %, Standard 80 %): 0 % = deckend lackiert wie ein geschlossenes Auto; dann werden auch
  Freihaltezonen, Hüllen und Maßbeschriftungen ausgeblendet (sichtbar bleiben Boden und Ausbauschichten, z. B. durch die offene Tür).
- **Hecktüren 60/40** (Darstellung): zwei Flügel mit Scharnieren und Griff, „Hecktüren öffnen/schließen“; links (groß) öffnet zuerst, 100°. Kontur GESCHÄTZT. Türausschnitte in der Außenhaut jetzt per Shader (zwei Aussparungen gleichzeitig, statt Clipping-Ebenen).
- Schalter „Türzonen“ blendet die grünen Freihaltezonen aus (nur Anzeige, Kollisionsprüfung bleibt aktiv).
- Layoutfehler behoben: Ansichtsfenster schrumpfte im Tab „Projekt“ (Gitterzeilen ohne Hinweisbanner verrutscht).
- Tests: `tests/sketch.test.ts` (10), E2E S1 (Linie 1200 mm getippt, Rechteck 600x400 → Platte, Freihand), S2 (WASD), S3 (Tür, 0 %).
- **Ausbau-Presets** (`src/examples/presets.ts`, Bibliothek → „Ausbau-Presets“): P1 Klappsofa + Kamm-Bettauszug, P2 Längssofa + Querauszug,
  P3 Rock'n'Roll-Bank mit Hundehöhle. Alle: Heckküche (Induktion ≤1000 W, Spüle, 10 l Frischwasser, 5 l Grau), herausnehmbare
  Powerstation 1200 W auf Auszug, Berger Plus Fan 40×40, Aufstellfenster L/R, Alubutyl + Armaflex, Filz Boden/Wand, Eichenlamellen Decke,
  Bett ≥1,80 m, Boden vorn frei für den Hund. Konzept/Kosten im Tab „Projekt“ (Notizen). Kosten ≤4.500 € (Test), Preise teils GESCHÄTZT.
- **Tag/Nacht-Modus** (`src/core/modes.ts`): Schalter „☀ Tag / ☾ Nacht“ in der Werkzeugleiste, Taste U. Pro Teil/Baugruppe im
  Eigenschaften-Panel: „Vorhanden: immer/nur Tag/nur Nacht“ (`modeOnly`), „Eigene Lage für Tag und Nacht“ (`modeTransforms`),
  „Eigene Stellung für Tag und Nacht“ für Bewegungen (`joint.modes`). Lage/Stellung werden beim Umschalten für den verlassenen
  Modus gemerkt. Nur-Tag-Teile fehlen in der Stückliste; Teile des anderen Modus werden nicht auf Kollision geprüft.
  Alle Felder optional, Dateiformat bleibt Schema v1.
- Tests: `tests/presets.test.ts` (je Preset Tag+Nacht ohne Konflikte, Bettlänge, Budget, Modus-Roundtrip), E2E P1.

### Ergänzungen 10.12.2026 (Kollision abschaltbar, Auszug-Editor, Millimeterraster)
- **Kollisionsprüfung an/aus**: Toolbar „Kollision an/aus“ oder Taste **K**. Aus = keine Berechnung, keine roten Markierungen, Statusleiste „Kollisionsprüfung aus (K)“. Bedienzustand, lokal gemerkt (`localStorage` `vanforge.collisionEnabled`), nicht in der Projektdatei.
- **Auszug-Editor** (Toolbar „▤ Auszug“, Bibliothek „Meine Auszüge → ＋ Eigenen Auszug erstellen“, „Neues Bauteil“ → „Eigener Auszug“, Eigenschaften „✎ Im Auszug-Editor bearbeiten“; `src/ui/DrawerEditor.tsx`):
  Startpunkte (Einzel, doppelt nebeneinander, 3 übereinander, Heckauszug Schwerlast, Unterbett ohne Deckel), 1–3 nebeneinander (Mittelwände), 1–8 übereinander mit Höhenaufteilung von oben (`1:1:2`),
  Front eingelegt/aufliegend, Griff (Stange, Knopf, Push-Lock, Griffloch, ohne), Frontmaterial, Führung (Teleskop seitlich / Schwerlast / Unterflur, Einbauluft wird als Richtwert vorbelegt), Schienenlänge, Auszugslänge (Voll/¾/½), Kasten, Live-Vorschau Front + Seite ausgezogen.
  „Als Vorlage speichern“ → Bibliothek „Meine Auszüge“ (lokal, projektübergreifend; `src/core/drawerTemplates.ts`), klicken/ziehen fügt ein.
  Datenmodell: nur **optionale** Felder in `CabinetParams` (`drawerColumns`, `drawerRatios`, `frontStyle`, `handleStyle`, `slideLength`, `topPanel`, `frontMaterialId`) und `slideType` um `heavy-duty`/`undermount` erweitert. Schema bleibt v1; ohne die Felder erzeugt der Generator bitgenau dieselben Teile wie vorher (geprüft).
- **Raster als Millimeterpapier**: bei „Raster an“ liegt auf dem fertigen Boden (beim Zeichnen auch auf Wand-/Höhenebene) ein Raster mit feinen Linien im Rasterabstand und kräftigeren Linien alle 5 und 10 Raster (`src/viewport/MmGrid.tsx`, Shader mit konstanter Pixelbreite, zu dichte Linien blenden aus).
- Tests: `tests/drawers.test.ts` (11), E2E K1, Z1, R1.

### Ergänzungen 10.12.2026, Teil 2 (Browser-Version, Verschieben mit rechter Maustaste)
- Enthält PR 1 (Kollision/Auszug-Editor/Raster) und PR 2 (Presets/Tag-Nacht) zusammengeführt.
- **Verschieben nur mit der rechten Maustaste** (Nutzerwunsch): rechte Taste auf Möbel = Baugruppe auf dem Boden ziehen (Strg/Umschalt = Höhe, auch auf einer Schublade: dann ganze Baugruppe), auf Schublade = Auszug ziehen. Linke Taste: Auswahl, Griff-Klick, Kamera drehen. Rechte Taste auf leerer Fläche: Kamera verschieben. Kein Verschiebe-Gizmo mehr (Dreh-Gizmo mit T bleibt). Kontextmenü auf der 3D-Fläche unterdrückt (`src/viewport/NodesView.tsx`, `Viewport.tsx`).
- **Browser-Version**: `npm run build:web` → `dist-web/VanForge3D.html` (eine Datei, alles eingebettet, offline per Doppelklick; CI lädt sie als Artefakt „VanForge3D-Browser“ hoch).
  Speichern/Öffnen im Browser: in Chromium-Browsern (Chrome, Edge, Opera GX) echter Datei-Dialog über die File System Access API, Strg+S schreibt danach in dieselbe Datei; sonst Download bzw. Dateiauswahl. Autosave und eigene Vorlagen im `localStorage` des Browsers.
  Eingebettet in einem iframe (Claude-Artifact): eigener Rückfrage-Dialog statt `window.confirm` (`src/ui/confirm.ts`), Downloads über die `downloads`-Funktion des Artifacts.

### Ergänzungen 10.12.2026, Teil 3 (Planung: Gewicht, Strom, Zuschnitt, Zulassung, Bauanleitung, Teilen)
- Neuer Dialog **Planung** (Toolbar „Planung“/„Teilen“, `src/ui/Planning.tsx`), Rechenkerne in `src/core/` mit Tests in `tests/planning.test.ts`, E2E `e2e/planning.spec.ts`.
- **Gewicht & Achslast live** (`core/weight.ts`): Ausbau (je Baugruppe, Schwerpunkt Y), Dämmschichten (aus Fahrzeuggeometrie), Beladung (editierbar). Hebelgesetz: Hinterachse = `arch.centerY` (GESCHÄTZT), Vorderachse = + Radstand. Statusleiste zeigt Reserve, VA %, HA % mit Ampel (grün ≤ 90 %, gelb ≤ 100 %).
  Zulässige Achslasten laut Fahrzeugschein des Nutzers: 8.1 = 1.200 kg vorne, 8.2 = 1.400 kg hinten (Standardwerte). Leer-Achslastverteilung (60 % vorne) ist GESCHÄTZT, bis gewogen.
- **Stromplaner** (`core/power.ts`): Verbraucher, Tagesbedarf, Autarkie mit/ohne Solar, Überlastwarnungen; Querschnitt nach 3 % Spannungsfall (κ = 56) + Belastbarkeit, Sicherung ≥ 1,25 × I und ≤ Belastbarkeit. Akku/Wechselrichter aus der eingebauten Powerstation.
- **Zuschnitt** (`core/cutlist.ts`): MaxRects-Packung je Material/Stärke, Schnittfuge/Besäumung/Maserung einstellbar, CSV und PDF-Schnittplan.
- **Zulassungs-Check** (`core/registration.ts`): Sitzgruppe+Tisch (Tagmodus), Liegefläche (Nachtmodus), Kochgelegenheit, Stauraum, Mindestzuladung 10·(n+L), Vorderachse ≥ 30 % (FZMO 740), manuelle Punkte.
- **Bauanleitung** (`core/instructions.ts`, PDF in `io/pdf.ts` mit jsPDF): Vorbereitung → Fenster → Leitungen → Entdröhnen → Dämmen → Boden → Verkleidung → Möbel (von hinten nach vorne) → Elektrik → Abnahme; Kleinteile geschätzt. PDF mit Überblick, Zulassung, Leitungsliste, Zuschnittplänen.
- **Teilen** (`core/share.ts`): Projekt komprimiert (deflate-raw) im Fragment `#vf-…` (nur Buchstaben/Ziffern/Bindestrich, damit Hosts wie Claude-Artifacts es durchreichen). „Ansichtsdatei“ = Browser-Version mit eingebettetem Ausbau (`io/selfHtml.ts`, nur in der Browser-Version). Projektdatei: neues optionales Feld `planning` (Schema bleibt 1).

### Ergänzungen 11.12.2026 (Fotorealistisches Fahrzeug, Natur-Szenerie, Nacht = dunkle Oberfläche)
- **Fahrzeugmodell neu** (`src/viewport/vanShape.ts` Form/Projektion, `src/viewport/vanParts.tsx` Bauteile/Materialien, `VanModel.tsx` Zusammenbau):
  Seitenprofil nach den Fotos (stark geneigte Frontscheibe, kurze Haube, abgerundete Frontecken in der Draufsicht, Dacheinzug),
  geglättete Normalen, Klarlack-Weiß, getöntes Glas mit Blick ins Fahrerhaus (Fensterausschnitte per Shader), Siebdruckrand,
  Scheinwerfer (Gehäuse, Reflektoren, Projektoren, Tagfahrlicht, Blinker, Klarglas), schwarzer Grill mit Chromspange und neutralem
  Emblem (kein Herstellerlogo), Stoßfänger mit Lamellengrill, Nebelscheinwerfern und Kennzeichen, Rückleuchten (rot/klar/rot),
  dritte Bremsleuchte, Heckstoßfänger mit Trittfläche, Spaltmaße, Türgriffe, Schutzleisten, Spiegel mit Spiegelglas, Tankklappe links,
  Schiebetürschiene rechts, geprägte Felder (Laderaum, Schiebetür, Hecktüren), Kennzeichen + Leuchten auf der linken Hecktür,
  Reifen 205/60 R16 mit Profil, schwarze Stahlfelge mit Langlöchern, Radmuttern, Bremsscheibe, Radhausschalen, Unterboden,
  Dachträger mit Aero-Profil, Stabantenne, Scheibenwischer, Kontaktschatten. Weiterhin **reine Darstellung** – Kollision nutzt nur `vehicle/geometry.ts`.
  Kanten/Silhouetten-Linien nur noch bei durchsichtigem Blech.
- **Natur-Szenerie** (`src/viewport/scenery/`): Himmel mit Wolken (Tag) bzw. Sternen, Milchstraße und Mond (Nacht), Licht aus
  CC0-HDR-Panoramen (`@pmndrs/assets`, offline eingebettet), Sonne mit 4096er Schatten, Nebel/Luftperspektive, Wiese mit
  ~180.000 windbewegten Halmen und Blumen, Stellplatz + Fahrspur aus Erde/Kies, Wald aus Zweig-/Blattkarten, See, verschneite Bergkette,
  Findlinge, Feuerstelle (nachts mit Feuer und Flackerlicht), nachts warmes Innenlicht und leuchtende Fahrzeugleuchten.
  Schalter „Natur“ (Toolbar und unten links, Taste **L**, lokal gemerkt). Nur in Perspektive/Außen/Augenhöhe; in den
  orthografischen Ansichten und bei aktivem Schnitt automatisch aus. Bei Software-Rendering (keine Grafikkarte) standardmäßig aus.
  Alle Teile sind für Mausklicks unsichtbar (kein Raycast) – Auswahl, Verschieben, Zeichnen, Messen unverändert.
- Neue Ansicht **„Außen (Stehhöhe)“** und Knopf **„Fotoansicht“** (Blech 0 %, Kamera außen).
- **Nachtmodus (Taste U) schaltet die dunkle Oberfläche ein**, Tagmodus die helle.
- Bildschärfe passt sich automatisch an, wenn die Grafikkarte nicht hinterherkommt (PerformanceMonitor).

## 2. Offene Aufgaben (nicht implementiert – bewusst ohne Attrappen-Buttons)

| Bereich | Offen |
|---|---|
| Fahrzeug | Echte Konturen (Radkastenradius, Wandkrümmung, Bodensicken) als Mesh statt Quader; Zurrösen/Befestigungspunkte; Import von STL/OBJ/GLB/Punktwolken als Referenz inkl. Skalieren/Registrieren über Messstrecken; Fotos; Schiebetür-Bewegungsbahn vermessen (Darstellung ist GESCHÄTZT, keine Kollisionsprüfung der Tür); Sitzverstellbereiche |
| Kollision | Narrow-Phase gegen beliebige Meshes (z. B. three-mesh-bvh); Berechnung in Web Worker; Abstände exakt statt konservativ |
| Platzierung | Fang an Flächen/Kanten/Ecken, Ausrichten an Möbeln/Fahrzeugflächen, Abstandsmaße zwischen Objekten |
| Skizzen | Bemaßung zwischen Skizzenpunkten nachträglich ändern, Punkte verschieben, Bögen, Fang an Möbelkanten, DXF-Export der Skizzen |
| Geometrie | Zylinder, Rohre, Profile, polygonale Platten, 2D-Konturen, Bohrungen, Aussparungen, Schrägschnitte, CSG |
| Mechanik | Oberfläche zum Anlegen eigener Gelenke (Scharniere/Klappen); Ziehen mit der Maus nur für Linearführungen; Überauszug wird nur gewarnt |
| Baugruppen | Baugruppen-Bibliothek speichern/in anderen Projekten wiederverwenden; Spiegeln erzeugt keine Links/Rechts-Teile |
| Montage | Montagemodus, Montage-Animationen, Explosionsansicht (Bauanleitung als PDF ist seit 10.12. da) |
| Material | Editor für eigene Materialien und Preise in der Oberfläche (Datenmodell vorhanden) |
| Export | SVG, DXF, STL, OBJ, bemaßte Ansichten; STEP erst mit echtem CAD-Kern |
| Projekt | Projektvorlagen, Datei-Doppelklick öffnet Projekt (Dateizuordnung ist im Installer registriert, Startargument wird noch nicht ausgewertet) |

## 3. Bekannte Fehler und Einschränkungen

* Fahrzeugkörper sind vereinfachte Quader. 11 der für die Geometrie verwendeten Maße sind GESCHÄTZT; Ergebnisse in
  deren Nähe werden als „möglicher Konflikt“ gemeldet – das ist Absicht, aber zahlreich, bis gemessen wurde.
* Fahrzeug laut Fahrzeugschein und Nutzerangabe: L2-Kastenwagen, Fahrersitz + Doppel-Beifahrerbank (Bankbreite GESCHÄTZT). Zuladung konservativ 708 kg (G-Höchstwert 1.692 kg).
* Gelenkwerte (Schublade auf/zu) sind Bedienzustand und erzeugen keinen Undo-Schritt.
* Die Bewegungsprüfung läuft im Hauptthread; bei sehr vielen Schubladen und feiner Schrittweite kann die Oberfläche kurz stocken.
* Messwerkzeug misst zwischen angeklickten Oberflächenpunkten, ohne Fang auf Kanten.
* Der beiliegende Windows-Installer wurde unter Linux gebaut (Ziel `x86_64-pc-windows-gnu`, experimentell) und ist
  **auf Windows nicht getestet**. Er lädt WebView2 bei Bedarf aus dem Internet nach (Bootstrapper). Der reguläre Build auf
  Windows (`scripts/build-windows.ps1`) bettet stattdessen den WebView2-Offline-Installer ein.
* Kein MSI aus dem Linux-Build (WiX läuft nur unter Windows).

### Windows-Downloads (GitHub Actions, ab Build 0.1.<Laufnummer>)
Jeder Push auf `main` erzeugt drei getrennte Artefakte:
* **Update-klein** – NSIS-Installer ohne WebView2-Paket (WebView2-Bootstrapper; lädt WebView2 nur nach, falls es fehlt). Für Updates über eine bestehende Installation.
* **Vollversion-offline** – NSIS-Installer mit eingebettetem WebView2-Offline-Paket (groß, läuft ohne Internet).
* **MSI** – Windows-Installer-Paket (Vollversion), separat.
Die Version wird pro Build hochgezählt (`0.1.<run_number>`), damit ein Update sauber über die alte Version installiert.
Automatische Updates in der App (Tauri-Updater) sind **nicht** eingerichtet: Das Repository ist privat, der Updater bräuchte
eine öffentlich erreichbare Update-Quelle (z. B. öffentliches Release-Repo) und einen Signaturschlüssel.

## 4. Letzte Testergebnisse (08.12.2026, Linux-Container)

| Prüfung | Ergebnis |
|---|---|
| `npm run typecheck` (TypeScript 7, strict) | fehlerfrei |
| `npm test` (Vitest) | **54/54 bestanden** – Einheiten, Rotation, Transformation, Hierarchie, Gelenkgrenzen, SAT-Eindringtiefe, parametrische Plattenstärken, Serialisierung, Migration, Stückliste, Referenzmaße Toyota, Kalibrierung, Bewegungsprüfung |
| `cargo test` (Rust) | **4/4 bestanden** – atomisches Speichern, Sicherung, beschädigte Datei überschreibt keine Sicherung, Autosave-Rotation |
| `npm run e2e` (Playwright, Chrome mit SwiftShader) | **15/15 bestanden** – Akzeptanztests A, C (+ Hindernis, + Maus-Ziehen), D, F, G, N1, N2, N3, S1 (Zeichnen), S2 (WASD), S3 (Schiebetür, 0 %), S4 (Hecktüren, Türzonen) |
| Desktop-App (Linux, Release, Xvfb) | startet, rendert, Status „Desktop · offline“ (Screenshot docs/screenshot-desktop-linux.png) |
| Windows-Installer (GitHub-Actions-Build) | **auf Windows x64 des Nutzers installiert und gestartet (08.12.2026)**: Installation nach A:\Programme\VanForge\VanForge 3D, Startmenü-Verknüpfung, `.vanforge`-Dateizuordnung, WebView2 vorhanden, ca. 400 MB RAM |
| Windows-Oberflächentest (Computer Use) | Beispielprojekt laden, „Alle öffnen/schließen“, Heckschublade mit der Maus bis 600 mm ziehen (Grenze eingehalten, „Bewegungsweg frei“), Stückliste & Materialbedarf geöffnet – **bestanden**. Dabei gefunden und behoben: (1) Fehlwarnung „Abstand zu Laderaumboden 0,0 mm“ für Möbel auf dem Boden, (2) 3D-Beschriftungen lagen über Dialogen. Speichern/Öffnen (A) und Kalibrierung (D) auf Windows noch nicht per Oberfläche geprüft |
| Akzeptanztest B (Schrank aus Platten gruppieren) | als Unit-Test abgedeckt, nicht als Oberflächentest |
| Akzeptanztest E (Montage) | **nicht möglich – Montagemodus fehlt** |

## 5. Build-Befehle

```bash
npm ci
npm run typecheck && npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run e2e                                   # CHROME_PATH=/pfad/zu/chrome bei Bedarf
npm run tauri:dev                             # Entwicklung
npm run build:web                             # Browser-Version: dist-web/VanForge3D.html
npx tauri build                               # Windows: NSIS + MSI (auf Windows ausführen)
powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
```

## 6. Nächster konkreter Implementierungsschritt

1. Installer auf Windows 10/11 installieren und Akzeptanztests A–G manuell durchgehen; Ergebnis hier eintragen.
2. Fahrzeug am echten Proace City vermessen (Liste in FAHRZEUGDATEN.md, Abschnitt 4) und im Messassistenten eintragen.
3. Danach: Montagemodus (Phase 5) – Datenmodell `AssemblyStep { parts, from, to, duration, description, fasteners, tools, dependsOn }`
   in `src/core/model.ts`, automatisch vorgeschlagene Reihenfolge aus dem Korpusgenerator (Boden → Seiten → Rückwand → Deckel →
   Führungen → Schubladen), Zeitleiste mit Play/Pause/Scrubbing in einem neuen `src/ui/AssemblyPanel.tsx`.
