# Fahrzeugdaten Toyota Proace City (HSN 5013 / TSN AOM) – Rechercheergebnis

Stand der Prüfung: 08.12.2026. Maschinenlesbar in `src/vehicle/data/toyota-proace-city.json`
(jede Angabe mit Status, Quelle, Toleranz, Variante).

## 1. Fahrzeugidentifikation

| Merkmal | Ergebnis | Status |
|---|---|---|
| HSN 5013 | Toyota | ABGELEITET |
| TSN AOM | Eine Versicherungs-Typklassen-Datenbank (BavariaDirekt) ordnet 5013/AOM dem **„Proace City Doppelkabine L2 1.5 D-4D, 96 kW (130 PS)“** zu (Schalt- und Automatikvariante). | ABGELEITET, **nicht amtlich** |
| Kastenwagen oder Doppelkabine | **Kastenwagen** mit Fahrersitz und Doppel-Beifahrersitzbank (Angabe des Nutzers, 08.12.2026) | GEMESSEN (Nutzerangabe) |
| L1 / L2 | **L2** – Zulassungsbescheinigung Feld 18: 4.753 mm | BESTÄTIGT (Fahrzeugschein) |

**Wichtig:** Eine amtliche KBA-Auskunft zu HSN/TSN war online nicht verfügbar. Bitte am Fahrzeug bzw. in der
Zulassungsbescheinigung Teil I prüfen:

* Feld 18 (Länge): 4.403 mm = L1, 4.753 mm = L2
* Feld 19 (Breite), Feld 20 (Höhe)
* Feld F.2 und G: 2.400 kg bzw. 1.505–1.692 kg (vom Nutzer übermittelt, 08.12.2026); VanForge rechnet konservativ mit 1.692 kg Leermasse = 708 kg Zuladung
* Ob eine zweite Sitzreihe / ein Trenngitter hinter Reihe 2 verbaut war (Doppelkabine)

Die Software startet mit **L2** (umschaltbar im Reiter „Fahrzeug“).

## 2. Bestätigte Herstellerangaben (Kastenwagen)

Quelle: Toyota Deutschland GmbH, „Toyota Proace City – Preise & Fakten“, Artikel-Nr. M2PROC+PA, Stand 01.02.2022, S. 22–25.
https://www.toyota.de/content/dam/toyota/nmsc/germany/new-cars/proace-city/Toyota_ProaceCity_PREISE_FAKTEN_02_2022_M2PROC%2BP_tcm-17-2454389.pdf

| Maß | L1 | L2 |
|---|---|---|
| Fahrzeuglänge | 4.403 | 4.753 |
| Breite ohne Spiegel | 1.848 | 1.848 |
| Höhe | 1.796–1.860 | 1.812–1.860 |
| Radstand | 2.785 | 2.975 |
| Überhang vorne / hinten | 892 / 726 | 892 / 886 |
| Max. Laderaumlänge Boden (ohne Smart Cargo) | 1.817 | 2.167 |
| Max. Laderaumlänge Boden mit Smart Cargo | 3.090 | 3.440 |
| Laderaumlänge in mittlerer Höhe | 1.525 | 1.875 |
| Breite zwischen den Radkästen | 1.229 | 1.229 |
| Max. Laderaumbreite (eine Schiebetür) | 1.630 | 1.630 |
| Max. Laderaumhöhe | 1.200–1.270 | 1.200–1.271 |
| Schiebetür lichte Breite / Höhe | 641–675 / 1.072 | 641–675 / 1.072 |
| Hecköffnung Breite unten / oben / Höhe | 1.241 / 1.087 / 1.196 | 1.242 / 1.087 / 1.196 |
| Ladekantenhöhe hinten | 547–625 | 560–617 |
| Zuladung (motorabhängig) | bis 650 / 1.000 kg | bis 1.000 kg |

Alle Werte in mm. Bei Spannen verwendet VanForge den **kleineren (konservativen)** Wert und zeigt die Spanne an.
Die Daten gelten für Modelljahr 2022; ob sich beim Facelift (ab 2024) Innenmaße geändert haben, wurde **nicht** geprüft.

## 3. Was NICHT belegt ist (muss gemessen werden)

Für die folgenden Konturen wurden keine verlässlichen, frei verfügbaren Quellen gefunden. Sie sind in der Software als
**GESCHÄTZT** (orange) markiert und mit Toleranz versehen:

* Radkasten: Länge (Annahme 850 ± 150 mm), Höhe (300 ± 80 mm), Lage in Längsrichtung (Mitte ~790 mm ab Ladekante, ± 100 mm)
* Radkasten-Überstand je Seite 200,5 mm: ABGELEITET aus (1630 − 1229)/2 unter Symmetrieannahme
* Lage der Schiebetüröffnung entlang der Fahrzeuglänge
* Wandkrümmung und Dacheinzug (vereinfachte Annahme: senkrechte Wand bis 950 mm, dann geradliniger Einzug auf 1.400 mm Breite)
* Tiefe der Heckpfosten im Laderaum, verbleibende B-Säule nach Entfernen der Trennwand
* Lage/Höhe der Vordersitze, Kabinenboden, Armaturentafel (Lage aus Smart-Cargo-Länge abgeleitet)
* Bodensicken, Zurrösen und Gewindepunkte: UNBEKANNT, noch nicht modelliert

Nicht gefunden bzw. nicht verwendet:

* Originale CAD-Daten von Toyota/Stellantis: nicht frei verfügbar. Kommerzielle 3D-Modelle wurden aus Lizenzgründen **nicht** heruntergeladen.
* Aufbaurichtlinien (Toyota Body Builder Guide / Stellantis „Carrossier“-Portal) sind registrierungspflichtig bzw. wurden nicht frei zugänglich gefunden. Empfehlung: über einen Toyota-Händler oder das Stellantis-Aufbauherstellerportal anfragen – dort sind Zurrpunkte und Befestigungsbereiche dokumentiert.
* Baugleiche Stellantis-Fahrzeuge (Citroën Berlingo, Peugeot Partner, Opel Combo, alle Plattform EMP2/K9): sehr wahrscheinlich identische Karosserie; Daten daraus werden aber erst übernommen, wenn die Identität der konkreten Geometrie belegt ist.

## 4. Empfohlene Messungen am Fahrzeug (Messassistent)

1. Radkasten links/rechts: Anfang und Ende (Abstand von der hinteren Ladekante), Höhe über Bodenblech, Innenkante zur Fahrzeugmitte.
2. Schiebetür: Abstand Ladekante → Hinter- und Vorderkante der Öffnung.
3. Innenbreite in 3–4 Höhen (100, 500, 900, 1.100 mm) an 3 Längspositionen.
4. Innenhöhe in der Mitte an 3 Längspositionen.
5. Heckpfosten: Tiefe in den Laderaum.
6. Rückseite Vordersitze (hinterste Stellung) relativ zur Trennwandebene.
7. Zurrösen: Positionen (X/Y).

Jeder eingetragene Wert erhält den Status GEMESSEN mit Zeitstempel; Geometrie und Kollisionsprüfung werden sofort neu berechnet.
