# Toyota Proace City L2 — VanForge3D Asset v1.0

**Zweck:** planungsorientiertes Fahrzeug-Mesh für den konkreten weißen Proace City aus den bereitgestellten Fotos und dem Video. 29 Bildansichten und ein ca. 53 Sekunden langes Video (27 herausgelöste Kontrollbilder) dienten als visuelle Referenz. Es wurde ein separates, editierbares Blender-Modell erstellt; keine Fotogrammetrie oder vermessene Punktwolke.

## Öffnen
- Blender 4.3+: `Proace_City_L2_Editable.blend` öffnen. Im Outliner sind die 16 Elementgruppen organisiert; bei Bedarf Dach, rechte Außen-/Innenwand und Türen ausblenden. Die Collections und Mesh-Namen sind bewusst beschreibend. Frame 1: geschlossen. Frame 25: offene Hecktüren und Schiebetür. Frame 49: geschlossen.
- GLB: in einem glTF-2.0-Viewer, Blender oder VanForge3D mit GLTFLoader/entsprechender Bibliothek importieren. Y-up, Meter. Die Version Detailed enthält die gesamte Außenhaut einschließlich Dachträgern. Planning und Browser sind für Innenraum und interaktive Planung gedacht.
- Claude: ZIP plus `CLAUDE_INTEGRATION.md` als Arbeitsauftrag verwenden. Die Dateien werden als neue Assets übergeben, der vorhandene VanForge-Quellcode wurde nicht geändert.
- Rebuild: `blender -b --python build_model.py -- ./Rebuild`. Der Builder exportiert GLB und Blender-Datei und erzeugt drei Workbench-Vorschauen. `optimize_browser.py` reduziert die Planungsvariante für das interaktive Rendering; ggf. Dateipfade laut Kopfkommentar angeben.

## Wesentliche Details
- Bodenprägungen in mehreren Bereichen, Übergang zur Kabine, Verzurrösen und seitlicher Türeinstieg.
- Gewölbte, höhenabhängige Wandprofile mit großen Einprägungen, Feldtrennung, Holmen und Serviceöffnungen, nicht bloß flache Wände.
- Gerundete, profilierte Radhausabdeckungen; Dach mit Längssicken, geformten Querholmen und Seitenkanälen.
- Hecköffnung mit Dichtung, asymmetrische separate Türblätter, Schiebetür mit separatem Parent und Animation.
- Fahrer-/Beifahrersitz, umgelegter Mittelsitz, reduzierte Innenraumdetails von Armaturenbrett/Lenkrad/Ablage.
- Außenhaut, Räder, Rück- und Frontleuchten, Stoßfänger, Spiegel und drei Querträger. Außenform ist sekundär zur Planungsfunktion.
- Näherungsweise Kabelbaum, Steuergerät, Entlüftungsklappen und Innenleuchte; Bohrungen sind teilweise echte Öffnungen, kleinere Montageöffnungen teilweise durch dunkle Elemente dargestellt.

## Genauigkeit
Nominale Herstellerabmessungen wurden als Skalierungsanker übernommen. Modellkonturen, Ausschnitte, Radhaushöhe/-tiefe, Sitz- und Dachträgerpositionen, Türkinematik, Materialeindruck, Frontform und Kleinteile sind **visuelle Näherungen**. Kleine Öffnungen sind nicht im Fertigungsmaßstab exakt. Der GLB enthält prozedural angelegte Oberflächen und PBR-Materialfarben, keine projizierten Foto-Texturen. Die Karosserie ist ein Oberflächenmodell mit überlappenden Teilflächen; nicht geschlossen, nicht für 3D-Druck/Fertigung oder strukturelle Sicherheitsnachweise. Kollisionserkennung und Import in die konkrete VanForge-Version sind noch nicht implementiert/getestet.
Die früher genannten 1400 mm sind als ungefähre nutzbare lokale Breite notiert, nicht als globale Breite. Die Herstellerwerte 1630 mm mit einer Schiebetür, 1527 mm mit zwei und 1229 mm zwischen Radkästen sind Maximal-/Nennmaße, nicht überall gleichzeitig verfügbar.

## Herstellerquellen (2020 Modellgeneration)
- Toyota Europe, The new Toyota PROACE City, Hauptabmessungen: https://newsroom.toyota.eu/the-new-toyota-proace-city-1/
- Toyota Deutschland, technische Daten Proace City ab 2020: https://www.toyota-media.de/blog/toyota-modelle/thema/proace-city-ab-2020/technische-daten
- Toyota UK, 2019 Broschüre: https://autocatalogarchive.com/wp-content/uploads/2020/04/Toyota-Proace-City-2019-UK.pdf

Siehe vehicle_spec.json für Nennmaße, modellierte Anker und Nachmessliste. Vor Holz-Zuschnitt, dauerhafter Befestigung, Dämmung an Mechaniken oder tatsächlichem Umbau reale Messwerte und geeignete Prüfung nutzen.

## Validierung der gelieferten Dateien
Alle drei GLB-Dateien wurden strukturell geprüft und separat in Blender 4.3.2 erneut importiert. Die drei Tür-Animationsclips und die drei Referenzabstände wurden gefunden; die Sollabstände 2,167 m, 1,229 m und 2,975 m stimmen im Modell. Siehe validation_import.json und node_index.json. Die Browser-Version enthält ca. 268.000 Dreiecke, die detaillierte Vollversion ca. 1,13 Mio. Dreiecke. Die resultierenden Colliders, VanForge-Integration, Web-/Windows-Performance und reale Istmaße bleiben zu testen. Die gelieferten Ansichten sind direkt aus dem Modell gerendert.
