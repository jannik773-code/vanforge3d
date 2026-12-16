import type { ReactNode } from "react";
import {
  Archive,
  Bot,
  Bus,
  Camera,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardList,
  Copy,
  Crosshair,
  FilePlus,
  FlipHorizontal2,
  FolderOpen,
  Grid3x3,
  Group,
  Home,
  Info,
  ListChecks,
  ListTree,
  Moon,
  Move,
  Palette,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Ruler,
  RulerDimensionLine,
  Save,
  SaveAll,
  ScanEye,
  Share2,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  Split,
  Sun,
  Trash2,
  Trees,
  Undo2,
  Ungroup,
} from "lucide-react";
import { useStore, type RenderQuality, type ViewPreset } from "../state/store";
import { actions } from "./actions";

/**
 * Toolbar button. With `iconOnly` the label stays in the DOM (screen readers, tests, tooltip) but is hidden visually.
 */
function Btn({
  label,
  title,
  onClick,
  active,
  disabled,
  testId,
  icon,
  iconOnly,
  className,
}: {
  label: string;
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  testId?: string;
  icon?: ReactNode;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <button className={`tb ${active ? "active" : ""} ${iconOnly ? "icon-only" : ""} ${className ?? ""}`} title={title} aria-label={iconOnly ? label : undefined} onClick={onClick} disabled={disabled} data-testid={testId}>
      {icon}
      <span className={iconOnly ? "sr-only" : "tb-label"}>{label}</span>
    </button>
  );
}

const I = { size: 16, strokeWidth: 1.75 } as const;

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

const QUALITY: { v: RenderQuality; label: string }[] = [
  { v: "auto", label: "Grafik: Automatisch" },
  { v: "high", label: "Grafik: Hoch" },
  { v: "low", label: "Grafik: Schnell" },
];

/** Day/night switch: always visible, for presets and custom builds (key U). */
function ModeToggle() {
  const mode = useStore((s) => s.project.mode ?? "day");
  const setLivingMode = useStore((s) => s.setLivingMode);
  const split = useStore((s) => s.ui.modeSplit);
  const hasAnim = useStore((s) => !!s.project.modeAnimation);
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="tb-group mode-toggle" role="group" aria-label="Wohnmodus">
      <div className="seg-ctl">
        <button className={`tb ${mode === "day" ? "active" : ""}`} title="Tagmodus: Sofa/Sitzplatz (Taste U wechselt)" onClick={() => setLivingMode("day")} data-testid="tb-mode-day">
          <Sun {...I} />
          <span className="tb-label">Tag</span>
        </button>
        <button className={`tb ${mode === "night" ? "active" : ""}`} title="Nachtmodus: Bett (Taste U wechselt)" onClick={() => setLivingMode("night")} data-testid="tb-mode-night">
          <Moon {...I} />
          <span className="tb-label">Nacht</span>
        </button>
      </div>
      <Btn
        label="Getrennt"
        icon={<Split {...I} />}
        className={`compact ${split ? "split-on" : ""}`}
        title="Tag und Nacht getrennt bearbeiten: Verschieben, Einfügen und Löschen gelten nur für den aktuellen Modus"
        active={split}
        onClick={() => setUi({ modeSplit: !split })}
        testId="tb-mode-split"
      />
      <Btn
        label="Umbau" className="compact"
        icon={hasAnim ? <Play {...I} /> : <Sparkles {...I} />}
        title={hasAnim ? "Umbau-Animation ansehen, anpassen oder neu erzeugen" : "Umbau-Animation Tag ↔ Nacht mit einem Klick erzeugen"}
        onClick={() => setUi({ dialog: "modeAnim" })}
        testId="tb-mode-anim"
      />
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
  const chip = (k: keyof typeof hidden, label: string, title: string, testId?: string) => (
    <button className={`chip ${!hidden[k] ? "active" : ""}`} title={title} onClick={() => toggleHidden(k)} data-testid={testId}>
      {label}
    </button>
  );
  return (
    <header className="toolbar" role="toolbar">
      {/* ------------------------------------------------ row 1: app bar */}
      <div className="tb-row app-row">
        <div className="brand" title="VanForge 3D – Camper-Ausbauplaner">
          <span className="brand-mark" aria-hidden>
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M3 16V9.5C3 8.1 4.1 7 5.5 7H15l3.6 3.4c.3.3.7.4 1.1.5l1.3.2V16h-1.6a2.4 2.4 0 0 0-4.8 0H9.4a2.4 2.4 0 0 0-4.8 0H3Z" fill="currentColor" />
            </svg>
          </span>
          <span className="brand-name">
            VanForge <b>3D</b>
          </span>
        </div>
        <div className="tb-group">
          <Btn label="Neu" icon={<FilePlus {...I} />} iconOnly title="Neues Projekt (Strg+N)" onClick={actions.newProject} />
          <Btn label="Öffnen" icon={<FolderOpen {...I} />} iconOnly title="Projekt öffnen (Strg+O)" onClick={actions.open} testId="tb-open" />
          <Btn label="Speichern" icon={<Save {...I} />} iconOnly title="Projekt speichern (Strg+S)" onClick={() => actions.save(false)} testId="tb-save" />
          <Btn label="Speichern unter" icon={<SaveAll {...I} />} iconOnly title="Projekt unter neuem Namen speichern (Strg+Umschalt+S)" onClick={() => actions.save(true)} />
        </div>
        <div className="tb-group">
          <Btn label="↶" icon={<Undo2 {...I} />} iconOnly title="Rückgängig (Strg+Z)" onClick={undo} disabled={!canUndo} testId="tb-undo" />
          <Btn label="↷" icon={<Redo2 {...I} />} iconOnly title="Wiederholen (Strg+Y)" onClick={redo} disabled={!canRedo} testId="tb-redo" />
        </div>
        <ModeToggle />
        <div className="tb-group seg-ctl panels" role="group" aria-label="Seitenleiste">
          <Btn label="Projekt" icon={<ListTree {...I} />} title="Projektstruktur: Bauteile, Baugruppen, Skizzen (öffnet links)" active={ui.leftTab === "tree"} onClick={() => setUi({ leftTab: "tree" })} testId="tab-tree" />
          <Btn label="Fahrzeug" icon={<Bus {...I} />} title="Fahrzeugdaten, Maße, Messassistent (öffnet links)" active={ui.leftTab === "vehicle"} onClick={() => setUi({ leftTab: "vehicle" })} testId="tab-vehicle" />
          <Btn label="Material" icon={<Palette {...I} />} title="Material für Wände, Decke, Boden und Radkästen wählen (öffnet links)" active={ui.leftTab === "material"} onClick={() => setUi({ leftTab: "material" })} testId="tb-material" />
        </div>
        <div className="tb-spacer" />
        <div className="tb-group">
          <Btn label="Planung" className="compact" icon={<ClipboardList {...I} />} title="Gewicht & Achslast, Strom, Zuschnitt, Zulassungs-Check, Bauanleitung (PDF), Teilen per Link" onClick={() => setUi({ dialog: "planning" })} testId="tb-planning" />
          <Btn label="Stückliste" className="compact" icon={<ListChecks {...I} />} title="Stückliste, Materialbedarf und Gewicht" onClick={() => setUi({ dialog: "bom" })} testId="tb-bom" />
          <Btn label="Teilen" icon={<Share2 {...I} />} iconOnly title="Ausbau per Link teilen" onClick={() => setUi({ dialog: "planning", planningTab: "share" })} testId="tb-share" />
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
          <Btn
            label="Foto rendern"
            icon={<Camera {...I} />}
            className="accent"
            title="Fotorealistisch rendern (Path Tracing): echtes Licht mit Reflexionen und weichen Schatten. Das Bild wird mit der Zeit immer rauschfreier."
            active={ui.photoRender}
            onClick={() => setUi({ photoRender: !ui.photoRender })}
            testId="tb-photo"
          />
          <Btn label="KI-Chat" className="compact" icon={<Bot {...I} />} title="Gemini-Chat als Seitenleiste ein/aus (Taste J) – kennt deinen aktuellen Ausbau" active={ui.chatOpen} onClick={() => setUi({ chatOpen: !ui.chatOpen })} testId="tb-chat" />
        </div>
        <div className="tb-group right">
          <Btn label="Natur" icon={<Trees {...I} />} iconOnly title="Natur-Szenerie um das Fahrzeug ein/aus (Taste L) – Wiese, Wald, Berge, Himmel; nur Darstellung" active={ui.scenery} onClick={() => setUi({ scenery: !ui.scenery })} testId="tb-scenery" />
          <Btn label={ui.theme === "dark" ? "Hell" : "Dunkel"} icon={ui.theme === "dark" ? <Sun {...I} /> : <Moon {...I} />} iconOnly title="Farbschema wechseln" onClick={() => setUi({ theme: ui.theme === "dark" ? "light" : "dark" })} />
          <select className="tb-select quality" title="Grafikqualität der 3D-Ansicht. Automatisch: hohe Qualität mit Grafikkarte, schnelle Darstellung ohne." value={ui.renderQuality} onChange={(e) => setUi({ renderQuality: e.target.value as RenderQuality })} data-testid="tb-quality">
            {QUALITY.map((q) => (
              <option key={q.v} value={q.v}>
                {q.label}
              </option>
            ))}
          </select>
          <Btn label={ui.expert ? "Expertenmodus" : "Einfacher Modus"} icon={<SlidersHorizontal {...I} />} iconOnly title={`${ui.expert ? "Expertenmodus" : "Einfacher Modus"} – klicken zum Wechseln`} active={ui.expert} onClick={() => setUi({ expert: !ui.expert })} testId="tb-mode" />
          <Btn label="Info" icon={<Info {...I} />} iconOnly title="Über VanForge 3D, Koordinatensystem, Hinweise" onClick={() => setUi({ dialog: "about" })} />
        </div>
      </div>

      {/* ------------------------------------------------ row 2: tools and view */}
      <div className="tb-row tool-row">
        <div className="tb-group">
          <Btn label="Neues Bauteil" icon={<Plus {...I} />} className="primary" title="Neues Bauteil einfügen (Kühlbox, Powerstation, Platte, Schrank …) – Taste N" onClick={() => setUi({ dialog: "newPart" })} testId="tb-new-part" />
          <Btn label="Auszug" className="compact" icon={<Archive {...I} />} title="Auszug-Editor: eigene Auszüge und Schubladen erstellen und als Vorlage speichern" onClick={() => setUi({ dialog: "drawer", drawerEditorTarget: null, drawerEditorTemplate: null })} testId="tb-drawer" />
          <Btn
            label="Zeichnen" className="compact"
            icon={<Pencil {...I} />}
            title="Skizzieren auf Boden/Wand: Linie mit Lineal, Freihand, Rechteck; Längen direkt eintippen (B)"
            active={ui.sketchTool !== null}
            onClick={() => setUi({ sketchTool: ui.sketchTool ? null : "line", measureMode: false, measurePoints: [] })}
            testId="tb-sketch"
          />
        </div>
        <div className="tb-group">
          <div className="seg-ctl">
            <Btn label="Verschieben" icon={<Move {...I} />} iconOnly title="Werkzeug Verschieben (V) – Möbel mit der rechten Maustaste ziehen" active={ui.transformMode === "translate"} onClick={() => setUi({ transformMode: "translate" })} />
            <Btn label="Drehen" icon={<RotateCw {...I} />} iconOnly title="Werkzeug Drehen (T)" active={ui.transformMode === "rotate"} onClick={() => setUi({ transformMode: "rotate" })} />
          </div>
          <Btn label={`Raster ${settings.snapEnabled ? "an" : "aus"}`} icon={<Grid3x3 {...I} />} iconOnly title="Fangraster beim Verschieben/Drehen ein/aus" active={settings.snapEnabled} onClick={() => commit("Raster", (d) => void (d.settings.snapEnabled = !d.settings.snapEnabled))} />
          <select className="tb-select narrow" title="Rasterweite" value={settings.gridMm} onChange={(e) => commit("Rasterweite", (d) => void (d.settings.gridMm = Number(e.target.value)))}>
            {[1, 5, 10, 25, 50, 100].map((g) => (
              <option key={g} value={g}>
                {g} mm
              </option>
            ))}
          </select>
          <Btn
            label={`Kollision ${ui.collisionEnabled ? "an" : "aus"}`}
            icon={ui.collisionEnabled ? <ShieldCheck {...I} /> : <ShieldOff {...I} />}
            iconOnly
            title={`Kollisions- und Bewegungsprüfung ${ui.collisionEnabled ? "an" : "aus"} (K). Aus: keine roten Markierungen und Konfliktmeldungen, z. B. beim Umbauen.`}
            active={ui.collisionEnabled}
            onClick={() => setUi({ collisionEnabled: !ui.collisionEnabled })}
            testId="tb-collision"
          />
          <Btn label="Messen" icon={<Ruler {...I} />} iconOnly title="Abstand zwischen zwei angeklickten Punkten messen (M)" active={ui.measureMode} onClick={() => setUi({ measureMode: !ui.measureMode, measurePoints: [] })} testId="tb-measure" />
          <Btn label="Maße" icon={<RulerDimensionLine {...I} />} iconOnly title="Fahrzeugmaßlinien ein/aus" active={ui.showDimensions} onClick={() => setUi({ showDimensions: !ui.showDimensions })} />
        </div>
        <div className="tb-group">
          <Btn label="Gruppieren" icon={<Group {...I} />} iconOnly title="Auswahl zu Baugruppe zusammenfassen (Strg+G)" onClick={actions.groupSelection} disabled={selection.length < 2} />
          <Btn label="Auflösen" icon={<Ungroup {...I} />} iconOnly title="Baugruppe auflösen" onClick={actions.ungroupSelection} disabled={selection.length !== 1} />
          <Btn label="Duplizieren" icon={<Copy {...I} />} iconOnly title="Duplizieren (Strg+D)" onClick={actions.duplicateSelection} disabled={selection.length !== 1} />
          <Btn label="Spiegeln" icon={<FlipHorizontal2 {...I} />} iconOnly title="An Fahrzeugmitte spiegeln" onClick={actions.mirrorSelection} disabled={selection.length !== 1} />
          <Btn label="Löschen" icon={<Trash2 {...I} />} iconOnly title="Löschen (Entf)" onClick={actions.deleteSelection} disabled={selection.length === 0} />
        </div>
        <div className="tb-group">
          <Btn label="Alle öffnen" icon={<ChevronsUpDown {...I} />} iconOnly title="Simulation: alle Schubladen/Gelenke an die obere Grenze fahren" onClick={() => actions.setAllJoints(true)} testId="tb-open-all" />
          <Btn label="Alle schließen" icon={<ChevronsDownUp {...I} />} iconOnly title="Simulation: alle Schubladen/Gelenke schließen" onClick={() => actions.setAllJoints(false)} />
        </div>
        <div className="tb-spacer" />
        <div className="tb-group">
          <select className="tb-select" title="Ansicht wählen" value={ui.view} onChange={(e) => setUi({ view: e.target.value as ViewPreset, viewNonce: ui.viewNonce + 1 })} data-testid="tb-view">
            {VIEWS.map((v) => (
              <option key={v.v} value={v.v}>
                {v.label}
              </option>
            ))}
          </select>
          <Btn label="Fokus" icon={<Crosshair {...I} />} iconOnly title="Kamera auf Auswahl ausrichten (F)" onClick={() => setUi({ focusNonce: ui.focusNonce + 1 })} disabled={selection.length === 0} />
          <Btn label="Reset" icon={<Home {...I} />} iconOnly title="Kamera zurücksetzen" onClick={() => setUi({ view: "persp", viewNonce: ui.viewNonce + 1 })} />
          <Btn label="Röntgen" icon={<ScanEye {...I} />} iconOnly title="Karosserie transparent darstellen (Röntgen)" active={ui.xray} onClick={() => setUi({ xray: !ui.xray })} />
        </div>
        <div className="tb-group chips right" role="group" aria-label="Sichtbarkeit">
          {chip("exterior", "Karosserie", "Außenansicht des Fahrzeugs (Darstellung, nicht maßgeblich für die Kollisionsprüfung) ein-/ausblenden", "tb-exterior")}
          {chip("roof", "Dach", "Dach ein-/ausblenden")}
          {chip("wallLeft", "Wand L", "Linke Seitenwand ein-/ausblenden")}
          {chip("wallRight", "Wand R", "Rechte Seitenwand ein-/ausblenden")}
          {chip("rear", "Heck", "Heckpfosten/Hecköffnung ein-/ausblenden")}
          {chip("openings", "Türzonen", "Grüne Freihaltezonen an Schiebe- und Hecktür ein-/ausblenden (nur Anzeige – die Kollisionsprüfung bleibt aktiv)", "tb-openings")}
          {chip("cab", "Kabine", "Fahrerkabine ein-/ausblenden")}
          <button className={`chip ${ui.section.enabled ? "active" : ""}`} title="Schnittansicht mit verschiebbarer Ebene (Einstellung rechts unten)" onClick={() => setUi({ section: { ...ui.section, enabled: !ui.section.enabled } })}>
            Schnitt
          </button>
        </div>
      </div>
    </header>
  );
}
