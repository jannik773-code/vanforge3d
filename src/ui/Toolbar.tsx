import { useStore, type ViewPreset } from "../state/store";
import { actions } from "./actions";
import { MEASURE_TEXT } from "./measureText";

function Btn({ label, title, onClick, active, disabled, testId }: { label: string; title: string; onClick: () => void; active?: boolean; disabled?: boolean; testId?: string }) {
  return (
    <button className={`tb ${active ? "active" : ""}`} title={title} onClick={onClick} disabled={disabled} data-testid={testId}>
      {label}
    </button>
  );
}

const VIEWS: { v: ViewPreset; label: string }[] = [
  { v: "persp", label: "Perspektive" },
  { v: "top", label: "Draufsicht" },
  { v: "left", label: "Seite links" },
  { v: "right", label: "Seite rechts" },
  { v: "front", label: "Front" },
  { v: "rear", label: "Heck" },
  { v: "eye", label: "Innenraum (Augenhöhe)" },
  { v: "outside", label: "Außen (Stehhöhe)" },
];

/** Tag/Nacht-Umschalter: immer sichtbar, für Presets und eigene Ausbauten (Taste U). */
function ModeToggle() {
  const mode = useStore((s) => s.project.mode ?? "day");
  const setLivingMode = useStore((s) => s.setLivingMode);
  const split = useStore((s) => s.ui.modeSplit);
  const hasAnim = useStore((s) => !!s.project.modeAnimation);
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="tb-group mode-toggle" role="group" aria-label="Wohnmodus">
      <button className={`tb ${mode === "day" ? "active" : ""}`} title="Tagmodus: Sofa/Sitzplatz (Taste U wechselt)" onClick={() => setLivingMode("day")} data-testid="tb-mode-day">
        ☀ Tag
      </button>
      <button className={`tb ${mode === "night" ? "active" : ""}`} title="Nachtmodus: Bett (Taste U wechselt)" onClick={() => setLivingMode("night")} data-testid="tb-mode-night">
        ☾ Nacht
      </button>
      <button
        className={`tb ${split ? "active split-on" : ""}`}
        title="Tag und Nacht getrennt bearbeiten: Verschieben, Einfügen und Löschen gelten nur für den aktuellen Modus"
        onClick={() => setUi({ modeSplit: !split })}
        data-testid="tb-mode-split"
      >
        ✎ Getrennt
      </button>
      <button className="tb" title={hasAnim ? "Umbau-Animation ansehen, anpassen oder neu erzeugen" : "Umbau-Animation Tag ↔ Nacht mit einem Klick erzeugen"} onClick={() => setUi({ dialog: "modeAnim" })} data-testid="tb-mode-anim">
        {hasAnim ? "▶ Umbau" : "✨ Umbau"}
      </button>
    </div>
  );
}

export function Toolbar() {
  const ui = useStore((s) => s.ui);
  const setUi = useStore((s) => s.setUi);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const selection = useStore((s) => s.selection);
  const settings = useStore((s) => s.project.settings);
  const commit = useStore((s) => s.commit);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const hidden = ui.hidden;
  const toggleHidden = (k: keyof typeof hidden) => setUi({ hidden: { ...hidden, [k]: !hidden[k] } });
  return (
    <div className="toolbar" role="toolbar">
      <div className="tb-group">
        <button className="primary tb" title="Neues Bauteil einfügen (Kühlbox, Powerstation, Platte, Schrank …) – Taste N" onClick={() => setUi({ dialog: "newPart" })} data-testid="tb-new-part">
          ＋ Neues Bauteil
        </button>
        <Btn label="▤ Auszug" title="Auszug-Editor: eigene Auszüge und Schubladen erstellen und als Vorlage speichern" onClick={() => setUi({ dialog: "drawer", drawerEditorTarget: null, drawerEditorTemplate: null })} testId="tb-drawer" />
        <Btn
          label="✎ Zeichnen"
          title="Skizzieren auf Boden/Wand: Linie mit Lineal, Freihand, Rechteck; Längen direkt eintippen (B)"
          active={ui.sketchTool !== null}
          onClick={() => setUi({ sketchTool: ui.sketchTool ? null : "line", measureMode: false, measureStart: null })}
          testId="tb-sketch"
        />
      </div>
      <ModeToggle />
      <div className="tb-group">
        <Btn label="Neu" title="Neues Projekt (Strg+N)" onClick={actions.newProject} />
        <Btn label="Öffnen" title="Projekt öffnen (Strg+O)" onClick={actions.open} testId="tb-open" />
        <Btn label="Speichern" title="Projekt speichern (Strg+S)" onClick={() => actions.save(false)} testId="tb-save" />
        <Btn label="Speichern unter" title="Projekt unter neuem Namen speichern (Strg+Umschalt+S)" onClick={() => actions.save(true)} />
      </div>
      <div className="tb-group">
        <Btn label="↶" title="Rückgängig (Strg+Z)" onClick={undo} disabled={!canUndo} testId="tb-undo" />
        <Btn label="↷" title="Wiederholen (Strg+Y)" onClick={redo} disabled={!canRedo} testId="tb-redo" />
      </div>
      <div className="tb-group">
        <Btn label="Verschieben" title="Werkzeug Verschieben (V)" active={ui.transformMode === "translate"} onClick={() => setUi({ transformMode: "translate" })} />
        <Btn label="Drehen" title="Werkzeug Drehen (T)" active={ui.transformMode === "rotate"} onClick={() => setUi({ transformMode: "rotate" })} />
        <Btn label={`Raster ${settings.snapEnabled ? "an" : "aus"}`} title="Fangraster beim Verschieben/Drehen ein/aus" active={settings.snapEnabled} onClick={() => commit("Raster", (d) => void (d.settings.snapEnabled = !d.settings.snapEnabled))} />
        <select className="tb-select" title="Rasterweite" value={settings.gridMm} onChange={(e) => commit("Rasterweite", (d) => void (d.settings.gridMm = Number(e.target.value)))}>
          {[1, 5, 10, 25, 50, 100].map((g) => (
            <option key={g} value={g}>
              {g} mm
            </option>
          ))}
        </select>
        <Btn
          label={`Kollision ${ui.collisionEnabled ? "an" : "aus"}`}
          title="Kollisions- und Bewegungsprüfung ein/aus (K). Aus: keine roten Markierungen und Konfliktmeldungen, z. B. beim Umbauen."
          active={ui.collisionEnabled}
          onClick={() => setUi({ collisionEnabled: !ui.collisionEnabled })}
          testId="tb-collision"
        />
        <Btn label={MEASURE_TEXT.toolbarLabel} title={MEASURE_TEXT.toolbarTitle} active={ui.measureMode} onClick={() => actions.setMeasureMode(!ui.measureMode)} testId="tb-measure" />
        <Btn label="Maße" title="Fahrzeugmaßlinien ein/aus" active={ui.showDimensions} onClick={() => setUi({ showDimensions: !ui.showDimensions })} />
      </div>
      <div className="tb-group">
        <select className="tb-select" title="Ansicht wählen" value={ui.view} onChange={(e) => setUi({ view: e.target.value as ViewPreset, viewNonce: ui.viewNonce + 1 })} data-testid="tb-view">
          {VIEWS.map((v) => (
            <option key={v.v} value={v.v}>
              {v.label}
            </option>
          ))}
        </select>
        <Btn label="Fokus" title="Kamera auf Auswahl ausrichten (F)" onClick={() => setUi({ focusNonce: ui.focusNonce + 1 })} disabled={selection.length === 0} />
        <Btn label="Reset" title="Kamera zurücksetzen" onClick={() => setUi({ view: "persp", viewNonce: ui.viewNonce + 1 })} />
        <Btn label="Röntgen" title="Karosserie transparent darstellen" active={ui.xray} onClick={() => setUi({ xray: !ui.xray })} />
        <Btn label="Karosserie" title="Außenansicht des Fahrzeugs (Darstellung, nicht maßgeblich für die Kollisionsprüfung) ein-/ausblenden" active={!hidden.exterior} onClick={() => toggleHidden("exterior")} testId="tb-exterior" />
        <Btn label="Dach" title="Dach ein-/ausblenden" active={!hidden.roof} onClick={() => toggleHidden("roof")} />
        <Btn label="Wand L" title="Linke Seitenwand ein-/ausblenden" active={!hidden.wallLeft} onClick={() => toggleHidden("wallLeft")} />
        <Btn label="Wand R" title="Rechte Seitenwand ein-/ausblenden" active={!hidden.wallRight} onClick={() => toggleHidden("wallRight")} />
        <Btn label="Heck" title="Heckpfosten/Hecköffnung ein-/ausblenden" active={!hidden.rear} onClick={() => toggleHidden("rear")} />
        <Btn label="Türzonen" title="Grüne Freihaltezonen an Schiebe- und Hecktür ein-/ausblenden (nur Anzeige – die Kollisionsprüfung bleibt aktiv)" active={!hidden.openings} onClick={() => toggleHidden("openings")} testId="tb-openings" />
        <Btn label="Kabine" title="Fahrerkabine ein-/ausblenden" active={!hidden.cab} onClick={() => toggleHidden("cab")} />
        <Btn label="Schnitt" title="Schnittansicht mit verschiebbarer Ebene (Einstellung rechts unten)" active={ui.section.enabled} onClick={() => setUi({ section: { ...ui.section, enabled: !ui.section.enabled } })} />
      </div>
      <div className="tb-group">
        <Btn label="Gruppieren" title="Auswahl zu Baugruppe zusammenfassen (Strg+G)" onClick={actions.groupSelection} disabled={selection.length < 2} />
        <Btn label="Auflösen" title="Baugruppe auflösen" onClick={actions.ungroupSelection} disabled={selection.length !== 1} />
        <Btn label="Duplizieren" title="Duplizieren (Strg+D)" onClick={actions.duplicateSelection} disabled={selection.length !== 1} />
        <Btn label="Spiegeln" title="An Fahrzeugmitte spiegeln" onClick={actions.mirrorSelection} disabled={selection.length !== 1} />
        <Btn label="Löschen" title="Löschen (Entf)" onClick={actions.deleteSelection} disabled={selection.length === 0} />
      </div>
      <div className="tb-group">
        <Btn label="Alle öffnen" title="Simulation: alle Schubladen/Gelenke an die obere Grenze fahren" onClick={() => actions.setAllJoints(true)} testId="tb-open-all" />
        <Btn label="Alle schließen" title="Simulation: alle Schubladen/Gelenke schließen" onClick={() => actions.setAllJoints(false)} />
      </div>
      <div className="tb-group">
        <Btn label="Planung" title="Gewicht & Achslast, Strom, Zuschnitt, Zulassungs-Check, Bauanleitung (PDF), Teilen per Link" onClick={() => setUi({ dialog: "planning" })} testId="tb-planning" />
        <Btn label="Teilen" title="Ausbau per Link teilen" onClick={() => setUi({ dialog: "planning", planningTab: "share" })} testId="tb-share" />
        <Btn label="Stückliste" title="Stückliste, Materialbedarf und Gewicht" onClick={() => setUi({ dialog: "bom" })} testId="tb-bom" />
        <select
          className="tb-select"
          title="Export"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            if (v === "csv") void actions.exportBomCsv();
            if (v === "json") void actions.exportJson();
            if (v === "glb") void actions.exportGlb();
            if (v === "cut") setUi({ dialog: "planning", planningTab: "cut" });
            if (v === "instr") setUi({ dialog: "planning", planningTab: "instructions" });
          }}
        >
          <option value="" disabled>
            Export …
          </option>
          <option value="csv">Stückliste als CSV (Excel)</option>
          <option value="json">Projekt als JSON</option>
          <option value="glb">3D-Szene als GLB</option>
          <option value="cut">Zuschnittplan (PDF/CSV) …</option>
          <option value="instr">Bauanleitung als PDF …</option>
        </select>
      </div>
      <div className="tb-group">
        <Btn label="☰ Projekt" title="Projektstruktur: Bauteile, Baugruppen, Skizzen (öffnet links)" active={ui.leftTab === "tree"} onClick={() => setUi({ leftTab: "tree" })} testId="tab-tree" />
        <Btn label="🚐 Fahrzeug" title="Fahrzeugdaten, Maße, Messassistent (öffnet links)" active={ui.leftTab === "vehicle"} onClick={() => setUi({ leftTab: "vehicle" })} testId="tab-vehicle" />
        <Btn label="◧ Material" title="Material für Wände, Decke, Boden und Radkästen wählen (öffnet links)" active={ui.leftTab === "material"} onClick={() => setUi({ leftTab: "material" })} testId="tb-material" />
      </div>
      <div className="tb-group right">
        <Btn label={ui.expert ? "Expertenmodus" : "Einfacher Modus"} title="Zwischen einfachem Modus und Expertenmodus wechseln" active={ui.expert} onClick={() => setUi({ expert: !ui.expert })} testId="tb-mode" />
        <Btn label="✦ KI-Chat" title="Gemini-Chat als Seitenleiste ein/aus (Taste J) – kennt deinen aktuellen Ausbau" active={ui.chatOpen} onClick={() => setUi({ chatOpen: !ui.chatOpen })} testId="tb-chat" />
        <Btn label="Natur" title="Natur-Szenerie um das Fahrzeug ein/aus (Taste L) – Wiese, Wald, Berge, Himmel; nur Darstellung" active={ui.scenery} onClick={() => setUi({ scenery: !ui.scenery })} testId="tb-scenery" />
        <Btn label={ui.theme === "dark" ? "Hell" : "Dunkel"} title="Farbschema wechseln" onClick={() => setUi({ theme: ui.theme === "dark" ? "light" : "dark" })} />
        <Btn label="Info" title="Über VanForge 3D, Koordinatensystem, Hinweise" onClick={() => setUi({ dialog: "about" })} />
      </div>
    </div>
  );
}
