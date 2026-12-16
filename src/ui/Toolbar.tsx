import { useStore, type ViewPreset } from "../state/store";
import { actions } from "./actions";
import { getLang, LANGUAGES, tr, type Lang } from "../core/i18n";

function Btn({ label, title, onClick, active, disabled, testId }: { label: string; title: string; onClick: () => void; active?: boolean; disabled?: boolean; testId?: string }) {
  return (
    <button className={`tb ${active ? "active" : ""}`} title={title} onClick={onClick} disabled={disabled} data-testid={testId}>
      {label}
    </button>
  );
}

const VIEWS: { v: ViewPreset; label: string }[] = [
  { v: "persp", label: tr("Perspektive") },
  { v: "top", label: tr("Draufsicht") },
  { v: "left", label: tr("Seite links") },
  { v: "right", label: tr("Seite rechts") },
  { v: "front", label: tr("Front") },
  { v: "rear", label: tr("Heck") },
  { v: "eye", label: tr("Innenraum (Augenhöhe)") },
  { v: "outside", label: tr("Außen (Stehhöhe)") },
];

/** Tag/Nacht-Umschalter: immer sichtbar, für Presets und eigene Ausbauten (Taste U). */
function ModeToggle() {
  const mode = useStore((s) => s.project.mode ?? "day");
  const setLivingMode = useStore((s) => s.setLivingMode);
  const split = useStore((s) => s.ui.modeSplit);
  const hasAnim = useStore((s) => !!s.project.modeAnimation);
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="tb-group mode-toggle" role="group" aria-label={tr("Wohnmodus")}>
      <button className={`tb ${mode === "day" ? "active" : ""}`} title={tr("Tagmodus: Sofa/Sitzplatz (Taste U wechselt)")} onClick={() => setLivingMode("day")} data-testid="tb-mode-day">
        {tr("☀ Tag")}
      </button>
      <button className={`tb ${mode === "night" ? "active" : ""}`} title={tr("Nachtmodus: Bett (Taste U wechselt)")} onClick={() => setLivingMode("night")} data-testid="tb-mode-night">
        {tr("☾ Nacht")}
      </button>
      <button
        className={`tb ${split ? "active split-on" : ""}`}
        title={tr("Tag und Nacht getrennt bearbeiten: Verschieben, Einfügen und Löschen gelten nur für den aktuellen Modus")}
        onClick={() => setUi({ modeSplit: !split })}
        data-testid="tb-mode-split"
      >
        {tr("✎ Getrennt")}
      </button>
      <button className="tb" title={hasAnim ? tr("Umbau-Animation ansehen, anpassen oder neu erzeugen") : tr("Umbau-Animation Tag ↔ Nacht mit einem Klick erzeugen")} onClick={() => setUi({ dialog: "modeAnim" })} data-testid="tb-mode-anim">
        {hasAnim ? tr("▶ Umbau") : tr("✨ Umbau")}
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
        <button className="primary tb" title={tr("Neues Bauteil einfügen (Kühlbox, Powerstation, Platte, Schrank …) – Taste N")} onClick={() => setUi({ dialog: "newPart" })} data-testid="tb-new-part">
          {tr("＋ Neues Bauteil")}
        </button>
        <Btn label={tr("▤ Auszug")} title={tr("Auszug-Editor: eigene Auszüge und Schubladen erstellen und als Vorlage speichern")} onClick={() => setUi({ dialog: "drawer", drawerEditorTarget: null, drawerEditorTemplate: null })} testId="tb-drawer" />
        <Btn
          label={tr("✎ Zeichnen")}
          title={tr("Skizzieren auf Boden/Wand: Linie mit Lineal, Freihand, Rechteck; Längen direkt eintippen (B)")}
          active={ui.sketchTool !== null}
          onClick={() => setUi({ sketchTool: ui.sketchTool ? null : "line", measureMode: false, measurePoints: [] })}
          testId="tb-sketch"
        />
      </div>
      <ModeToggle />
      <div className="tb-group">
        <Btn label={tr("Neu")} title={tr("Neues Projekt (Strg+N)")} onClick={actions.newProject} />
        <Btn label={tr("Öffnen")} title={tr("Projekt öffnen (Strg+O)")} onClick={actions.open} testId="tb-open" />
        <Btn label={tr("Speichern")} title={tr("Projekt speichern (Strg+S)")} onClick={() => actions.save(false)} testId="tb-save" />
        <Btn label={tr("Speichern unter")} title={tr("Projekt unter neuem Namen speichern (Strg+Umschalt+S)")} onClick={() => actions.save(true)} />
      </div>
      <div className="tb-group">
        <Btn label="↶" title={tr("Rückgängig (Strg+Z)")} onClick={undo} disabled={!canUndo} testId="tb-undo" />
        <Btn label="↷" title={tr("Wiederholen (Strg+Y)")} onClick={redo} disabled={!canRedo} testId="tb-redo" />
      </div>
      <div className="tb-group">
        <Btn label={tr("Verschieben")} title={tr("Werkzeug Verschieben (V)")} active={ui.transformMode === "translate"} onClick={() => setUi({ transformMode: "translate" })} />
        <Btn label={tr("Drehen")} title={tr("Werkzeug Drehen (T)")} active={ui.transformMode === "rotate"} onClick={() => setUi({ transformMode: "rotate" })} />
        <Btn label={tr("Raster {0}", settings.snapEnabled ? tr("an") : tr("aus"))} title={tr("Fangraster beim Verschieben/Drehen ein/aus")} active={settings.snapEnabled} onClick={() => commit(tr("Raster"), (d) => void (d.settings.snapEnabled = !d.settings.snapEnabled))} />
        <select className="tb-select" title={tr("Rasterweite")} value={settings.gridMm} onChange={(e) => commit(tr("Rasterweite"), (d) => void (d.settings.gridMm = Number(e.target.value)))}>
          {[1, 5, 10, 25, 50, 100].map((g) => (
            <option key={g} value={g}>
              {g} mm
            </option>
          ))}
        </select>
        <Btn
          label={tr("Kollision {0}", ui.collisionEnabled ? tr("an") : tr("aus"))}
          title={tr("Kollisions- und Bewegungsprüfung ein/aus (K). Aus: keine roten Markierungen und Konfliktmeldungen, z. B. beim Umbauen.")}
          active={ui.collisionEnabled}
          onClick={() => setUi({ collisionEnabled: !ui.collisionEnabled })}
          testId="tb-collision"
        />
        <Btn label={tr("Messen")} title={tr("Abstand zwischen zwei angeklickten Punkten messen (M)")} active={ui.measureMode} onClick={() => setUi({ measureMode: !ui.measureMode, measurePoints: [] })} testId="tb-measure" />
        <Btn label={tr("Maße")} title={tr("Fahrzeugmaßlinien ein/aus")} active={ui.showDimensions} onClick={() => setUi({ showDimensions: !ui.showDimensions })} />
      </div>
      <div className="tb-group">
        <select className="tb-select" title={tr("Ansicht wählen")} value={ui.view} onChange={(e) => setUi({ view: e.target.value as ViewPreset, viewNonce: ui.viewNonce + 1 })} data-testid="tb-view">
          {VIEWS.map((v) => (
            <option key={v.v} value={v.v}>
              {tr(v.label)}
            </option>
          ))}
        </select>
        <Btn label={tr("Fokus")} title={tr("Kamera auf Auswahl ausrichten (F)")} onClick={() => setUi({ focusNonce: ui.focusNonce + 1 })} disabled={selection.length === 0} />
        <Btn label={tr("Reset")} title={tr("Kamera zurücksetzen")} onClick={() => setUi({ view: "persp", viewNonce: ui.viewNonce + 1 })} />
        <Btn label={tr("Röntgen")} title={tr("Karosserie transparent darstellen")} active={ui.xray} onClick={() => setUi({ xray: !ui.xray })} />
        <Btn label={tr("Karosserie")} title={tr("Außenansicht des Fahrzeugs (Darstellung, nicht maßgeblich für die Kollisionsprüfung) ein-/ausblenden")} active={!hidden.exterior} onClick={() => toggleHidden("exterior")} testId="tb-exterior" />
        <Btn label={tr("Dach")} title={tr("Dach ein-/ausblenden")} active={!hidden.roof} onClick={() => toggleHidden("roof")} />
        <Btn label={tr("Wand L")} title={tr("Linke Seitenwand ein-/ausblenden")} active={!hidden.wallLeft} onClick={() => toggleHidden("wallLeft")} />
        <Btn label={tr("Wand R")} title={tr("Rechte Seitenwand ein-/ausblenden")} active={!hidden.wallRight} onClick={() => toggleHidden("wallRight")} />
        <Btn label={tr("Heck")} title={tr("Heckpfosten/Hecköffnung ein-/ausblenden")} active={!hidden.rear} onClick={() => toggleHidden("rear")} />
        <Btn label={tr("Türzonen")} title={tr("Grüne Freihaltezonen an Schiebe- und Hecktür ein-/ausblenden (nur Anzeige – die Kollisionsprüfung bleibt aktiv)")} active={!hidden.openings} onClick={() => toggleHidden("openings")} testId="tb-openings" />
        <Btn label={tr("Kabine")} title={tr("Fahrerkabine ein-/ausblenden")} active={!hidden.cab} onClick={() => toggleHidden("cab")} />
        <Btn label={tr("Schnitt")} title={tr("Schnittansicht mit verschiebbarer Ebene (Einstellung rechts unten)")} active={ui.section.enabled} onClick={() => setUi({ section: { ...ui.section, enabled: !ui.section.enabled } })} />
      </div>
      <div className="tb-group">
        <Btn label={tr("Gruppieren")} title={tr("Auswahl zu Baugruppe zusammenfassen (Strg+G)")} onClick={actions.groupSelection} disabled={selection.length < 2} />
        <Btn label={tr("Auflösen")} title={tr("Baugruppe auflösen")} onClick={actions.ungroupSelection} disabled={selection.length !== 1} />
        <Btn label={tr("Duplizieren")} title={tr("Duplizieren (Strg+D)")} onClick={actions.duplicateSelection} disabled={selection.length !== 1} />
        <Btn label={tr("Spiegeln")} title={tr("An Fahrzeugmitte spiegeln")} onClick={actions.mirrorSelection} disabled={selection.length !== 1} />
        <Btn label={tr("Löschen")} title={tr("Löschen (Entf)")} onClick={actions.deleteSelection} disabled={selection.length === 0} />
      </div>
      <div className="tb-group">
        <Btn label={tr("Alle öffnen")} title={tr("Simulation: alle Schubladen/Gelenke an die obere Grenze fahren")} onClick={() => actions.setAllJoints(true)} testId="tb-open-all" />
        <Btn label={tr("Alle schließen")} title={tr("Simulation: alle Schubladen/Gelenke schließen")} onClick={() => actions.setAllJoints(false)} />
      </div>
      <div className="tb-group">
        <Btn label={tr("Planung")} title={tr("Gewicht & Achslast, Strom, Zuschnitt, Zulassungs-Check, Bauanleitung (PDF), Teilen per Link")} onClick={() => setUi({ dialog: "planning" })} testId="tb-planning" />
        <Btn label={tr("Teilen")} title={tr("Ausbau per Link teilen")} onClick={() => setUi({ dialog: "planning", planningTab: "share" })} testId="tb-share" />
        <Btn label={tr("Stückliste")} title={tr("Stückliste, Materialbedarf und Gewicht")} onClick={() => setUi({ dialog: "bom" })} testId="tb-bom" />
        <select
          className="tb-select"
          title={tr("Export")}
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
            {tr("Export …")}
          </option>
          <option value="csv">{tr("Stückliste als CSV (Excel)")}</option>
          <option value="json">{tr("Projekt als JSON")}</option>
          <option value="glb">{tr("3D-Szene als GLB")}</option>
          <option value="cut">{tr("Zuschnittplan (PDF/CSV) …")}</option>
          <option value="instr">{tr("Bauanleitung als PDF …")}</option>
        </select>
      </div>
      <div className="tb-group">
        <Btn label={tr("☰ Projekt")} title={tr("Projektstruktur: Bauteile, Baugruppen, Skizzen (öffnet links)")} active={ui.leftTab === "tree"} onClick={() => setUi({ leftTab: "tree" })} testId="tab-tree" />
        <Btn label={tr("🚐 Fahrzeug")} title={tr("Fahrzeugdaten, Maße, Messassistent (öffnet links)")} active={ui.leftTab === "vehicle"} onClick={() => setUi({ leftTab: "vehicle" })} testId="tab-vehicle" />
        <Btn label={tr("◧ Material")} title={tr("Material für Wände, Decke, Boden und Radkästen wählen (öffnet links)")} active={ui.leftTab === "material"} onClick={() => setUi({ leftTab: "material" })} testId="tb-material" />
      </div>
      <div className="tb-group right">
        <Btn label={ui.expert ? tr("Expertenmodus") : tr("Einfacher Modus")} title={tr("Zwischen einfachem Modus und Expertenmodus wechseln")} active={ui.expert} onClick={() => setUi({ expert: !ui.expert })} testId="tb-mode" />
        <Btn label={tr("✦ KI-Chat")} title={tr("Gemini-Chat als Seitenleiste ein/aus (Taste J) – kennt deinen aktuellen Ausbau")} active={ui.chatOpen} onClick={() => setUi({ chatOpen: !ui.chatOpen })} testId="tb-chat" />
        <Btn label={tr("Natur")} title={tr("Natur-Szenerie um das Fahrzeug ein/aus (Taste L) – Wiese, Wald, Berge, Himmel; nur Darstellung")} active={ui.scenery} onClick={() => setUi({ scenery: !ui.scenery })} testId="tb-scenery" />
        <Btn label={ui.theme === "dark" ? tr("Hell") : tr("Dunkel")} title={tr("Farbschema wechseln")} onClick={() => setUi({ theme: ui.theme === "dark" ? "light" : "dark" })} />
        <select className="tb-select" value={getLang()} title={tr("Sprache der Oberfläche (lädt die App neu, der aktuelle Stand bleibt erhalten)")} onChange={(e) => void actions.switchLanguage(e.target.value as Lang)} data-testid="tb-lang">
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
        <Btn label={tr("Info")} title={tr("Über VanForge 3D, Koordinatensystem, Hinweise")} onClick={() => setUi({ dialog: "about" })} />
      </div>
    </div>
  );
}
