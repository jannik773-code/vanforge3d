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
  Warehouse,
  Undo2,
  Ungroup,
  WandSparkles,
  Package,
  Hammer,
  PersonStanding,
} from "lucide-react";
import { useStore, type RenderQuality, type ViewPreset } from "../state/store";
import { actions } from "./actions";
import { getLang, LANGUAGES, tr, type Lang } from "../core/i18n";
import { MEASURE_TEXT } from "./measureText";
import { enterScenario } from "./EverydayPanel";
import { useEveryday } from "../state/everyday";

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
  { v: "persp", label: tr("Perspektive") },
  { v: "top", label: tr("Draufsicht") },
  { v: "left", label: tr("Seite links") },
  { v: "right", label: tr("Seite rechts") },
  { v: "front", label: tr("Front") },
  { v: "rear", label: tr("Heck") },
  { v: "eye", label: tr("Innenraum (Augenhöhe)") },
  { v: "outside", label: tr("Außen (Stehhöhe)") },
];

const QUALITY: { v: RenderQuality; label: string }[] = [
  { v: "auto", label: tr("Grafik: Automatisch") },
  { v: "high", label: tr("Grafik: Hoch") },
  { v: "low", label: tr("Grafik: Schnell") },
];

/** Day/night switch: always visible, for presets and custom builds (key U). */
function ModeToggle() {
  const mode = useStore((s) => s.project.mode ?? "day");
  const setLivingMode = useStore((s) => s.setLivingMode);
  const split = useStore((s) => s.ui.modeSplit);
  const hasAnim = useStore((s) => !!s.project.modeAnimation);
  const setUi = useStore((s) => s.setUi);
  return (
    <div className="tb-group mode-toggle" role="group" aria-label={tr("Wohnmodus")}>
      <div className="seg-ctl">
        <button className={`tb ${mode === "day" ? "active" : ""}`} title={tr("Tagmodus: Sofa/Sitzplatz (Taste U wechselt)")} onClick={() => setLivingMode("day")} data-testid="tb-mode-day">
          <Sun {...I} />
          <span className="tb-label">{tr("Tag")}</span>
        </button>
        <button className={`tb ${mode === "night" ? "active" : ""}`} title={tr("Nachtmodus: Bett (Taste U wechselt)")} onClick={() => setLivingMode("night")} data-testid="tb-mode-night">
          <Moon {...I} />
          <span className="tb-label">{tr("Nacht")}</span>
        </button>
      </div>
      <Btn
        label={tr("Getrennt")}
        icon={<Split {...I} />}
        className={`compact ${split ? "split-on" : ""}`}
        title={tr("Tag und Nacht getrennt bearbeiten: Verschieben, Einfügen und Löschen gelten nur für den aktuellen Modus")}
        active={split}
        onClick={() => setUi({ modeSplit: !split })}
        testId="tb-mode-split"
      />
      <Btn
        label={tr("Umbau")} className="compact"
        icon={hasAnim ? <Play {...I} /> : <Sparkles {...I} />}
        title={hasAnim ? tr("Umbau-Animation ansehen, anpassen oder neu erzeugen") : tr("Umbau-Animation Tag ↔ Nacht mit einem Klick erzeugen")}
        onClick={() => setUi({ dialog: "modeAnim" })}
        testId="tb-mode-anim"
      />
    </div>
  );
}

export function Toolbar() {
  const ui = useStore((s) => s.ui);
  const setUi = useStore((s) => s.setUi);
  const everyday = useEveryday((s) => s.scenario);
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
        <div className="brand" title={tr("VanForge 3D – Camper-Ausbauplaner")}>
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
          <Btn label={tr("Neu")} icon={<FilePlus {...I} />} iconOnly title={tr("Neues Projekt (Strg+N)")} onClick={actions.newProject} />
          <Btn label={tr("Öffnen")} icon={<FolderOpen {...I} />} iconOnly title={tr("Projekt öffnen (Strg+O)")} onClick={actions.open} testId="tb-open" />
          <Btn label={tr("Speichern")} icon={<Save {...I} />} iconOnly title={tr("Projekt speichern (Strg+S)")} onClick={() => actions.save(false)} testId="tb-save" />
          <Btn label={tr("Speichern unter")} icon={<SaveAll {...I} />} iconOnly title={tr("Projekt unter neuem Namen speichern (Strg+Umschalt+S)")} onClick={() => actions.save(true)} />
        </div>
        <div className="tb-group">
          <Btn label="↶" icon={<Undo2 {...I} />} iconOnly title={tr("Rückgängig (Strg+Z)")} onClick={undo} disabled={!canUndo} testId="tb-undo" />
          <Btn label="↷" icon={<Redo2 {...I} />} iconOnly title={tr("Wiederholen (Strg+Y)")} onClick={redo} disabled={!canRedo} testId="tb-redo" />
        </div>
        <ModeToggle />
        <div className="tb-group seg-ctl panels" role="group" aria-label={tr("Seitenleiste")}>
          <Btn label={tr("Projekt")} icon={<ListTree {...I} />} title={tr("Projektstruktur: Bauteile, Baugruppen, Skizzen (öffnet links)")} active={ui.leftTab === "tree"} onClick={() => setUi({ leftTab: "tree" })} testId="tab-tree" />
          <Btn label={tr("Fahrzeug")} icon={<Bus {...I} />} title={tr("Fahrzeugdaten, Maße, Messassistent (öffnet links)")} active={ui.leftTab === "vehicle"} onClick={() => setUi({ leftTab: "vehicle" })} testId="tab-vehicle" />
          <Btn label={tr("Material")} icon={<Palette {...I} />} title={tr("Material für Wände, Decke, Boden und Radkästen wählen (öffnet links)")} active={ui.leftTab === "material"} onClick={() => setUi({ leftTab: "material" })} testId="tb-material" />
        </div>
        <div className="tb-spacer" />
        <div className="tb-group">
          <Btn label={tr("Generator")} className="compact" icon={<WandSparkles {...I} />} title={tr("Ausbau-Generator: Anforderungen eingeben, drei bewertete Ausbaukonzepte vergleichen und übernehmen")} onClick={() => setUi({ dialog: "generator" })} testId="tb-generator" />
          <Btn label={tr("Stauraum")} className="compact" icon={<Package {...I} />} title={tr("Stauraum & Inventar (H): Heatmap, ungenutzte Hohlräume, Erreichbarkeit Tag/Nacht, wohin mit der Ausrüstung")} active={ui.storageOpen} onClick={() => setUi({ storageOpen: !ui.storageOpen, storageFocus: null })} testId="tb-storage" />
          <Btn label={tr("Werkbank")} className="compact" icon={<Hammer {...I} />} title={tr("Werkbank: Möbel aus dem Baukasten (Lattenrostbett, Sitzbank, Radkastenschrank, Kühlbox-Auszug, Heckküche, Campingmodul) millimetergenau einstellen")} onClick={() => setUi({ dialog: "workbench", workbenchTarget: null, workbenchType: null })} testId="tb-workbench" />
          <Btn label={tr("Alltagstest")} className="compact" icon={<PersonStanding {...I} />} title={tr("Alltagstest: Tag, Nacht, Kochen und Hund mit maßstäblichen Figuren durchspielen und prüfen")} active={everyday !== null} onClick={() => enterScenario(everyday ? null : "day")} testId="tb-everyday" />
          <Btn label={tr("Planung")} className="compact" icon={<ClipboardList {...I} />} title={tr("Gewicht & Achslast, Strom, Zuschnitt, Zulassungs-Check, Bauanleitung (PDF), Teilen per Link")} onClick={() => setUi({ dialog: "planning" })} testId="tb-planning" />
          <Btn label={tr("Stückliste")} className="compact" icon={<ListChecks {...I} />} title={tr("Stückliste, Materialbedarf und Gewicht")} onClick={() => setUi({ dialog: "bom" })} testId="tb-bom" />
          <Btn label={tr("Teilen")} icon={<Share2 {...I} />} iconOnly title={tr("Ausbau per Link teilen")} onClick={() => setUi({ dialog: "planning", planningTab: "share" })} testId="tb-share" />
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
          <Btn
            label={tr("Foto rendern")}
            icon={<Camera {...I} />}
            className="accent"
            title={tr("Fotorealistisch rendern (Path Tracing): echtes Licht mit Reflexionen und weichen Schatten. Das Bild wird mit der Zeit immer rauschfreier.")}
            active={ui.photoRender}
            onClick={() => setUi({ photoRender: !ui.photoRender })}
            testId="tb-photo"
          />
          <Btn label={tr("KI-Chat")} className="compact" icon={<Bot {...I} />} title={tr("Gemini-Chat als Seitenleiste ein/aus (Taste J) – kennt deinen aktuellen Ausbau")} active={ui.chatOpen} onClick={() => setUi({ chatOpen: !ui.chatOpen })} testId="tb-chat" />
        </div>
        <div className="tb-group right">
          <Btn label={tr("Werkstatt")} icon={<Warehouse {...I} />} iconOnly title={tr("Werkstatt um das Fahrzeug ein/aus (Taste L) – helle, schattenfreie Halle mit Werkbank und Regalen; nur Darstellung")} active={ui.scenery} onClick={() => setUi({ scenery: !ui.scenery })} testId="tb-scenery" />
          <Btn label={ui.theme === "dark" ? tr("Hell") : tr("Dunkel")} icon={ui.theme === "dark" ? <Sun {...I} /> : <Moon {...I} />} iconOnly title={tr("Farbschema wechseln")} onClick={() => setUi({ theme: ui.theme === "dark" ? "light" : "dark" })} />
          <select className="tb-select quality" title={tr("Grafikqualität der 3D-Ansicht. Automatisch: hohe Qualität mit Grafikkarte, schnelle Darstellung ohne.")} value={ui.renderQuality} onChange={(e) => setUi({ renderQuality: e.target.value as RenderQuality })} data-testid="tb-quality">
            {QUALITY.map((q) => (
              <option key={q.v} value={q.v}>
                {q.label}
              </option>
            ))}
          </select>
          <Btn label={ui.expert ? tr("Expertenmodus") : tr("Einfacher Modus")} icon={<SlidersHorizontal {...I} />} iconOnly title={tr("{0} – klicken zum Wechseln", ui.expert ? tr("Expertenmodus") : tr("Einfacher Modus"))} active={ui.expert} onClick={() => setUi({ expert: !ui.expert })} testId="tb-mode" />
          <Btn label={tr("Info")} icon={<Info {...I} />} iconOnly title={tr("Über VanForge 3D, Koordinatensystem, Hinweise")} onClick={() => setUi({ dialog: "about" })} />
          <select className="tb-select narrow" value={getLang()} title={tr("Sprache der Oberfläche (lädt die App neu, der aktuelle Stand bleibt erhalten)")} onChange={(e) => void actions.switchLanguage(e.target.value as Lang)} data-testid="tb-lang">
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ------------------------------------------------ row 2: tools and view */}
      <div className="tb-row tool-row">
        <div className="tb-group">
          <Btn label={tr("Neues Bauteil")} icon={<Plus {...I} />} className="primary" title={tr("Neues Bauteil einfügen (Kühlbox, Powerstation, Platte, Schrank …) – Taste N")} onClick={() => setUi({ dialog: "newPart" })} testId="tb-new-part" />
          <Btn label={tr("Auszug")} className="compact" icon={<Archive {...I} />} title={tr("Auszug-Editor: eigene Auszüge und Schubladen erstellen und als Vorlage speichern")} onClick={() => setUi({ dialog: "drawer", drawerEditorTarget: null, drawerEditorTemplate: null })} testId="tb-drawer" />
          <Btn
            label={tr("Zeichnen")} className="compact"
            icon={<Pencil {...I} />}
            title={tr("Skizzieren auf Boden/Wand: Linie mit Lineal, Freihand, Rechteck; Längen direkt eintippen (B)")}
            active={ui.sketchTool !== null}
            onClick={() => setUi({ sketchTool: ui.sketchTool ? null : "line", measureMode: false, measureStart: null })}
            testId="tb-sketch"
          />
        </div>
        <div className="tb-group">
          <div className="seg-ctl">
            <Btn label={tr("Verschieben")} icon={<Move {...I} />} iconOnly title={tr("Werkzeug Verschieben (V) – Möbel mit der rechten Maustaste ziehen")} active={ui.transformMode === "translate"} onClick={() => setUi({ transformMode: "translate" })} />
            <Btn label={tr("Drehen")} icon={<RotateCw {...I} />} iconOnly title={tr("Werkzeug Drehen (T)")} active={ui.transformMode === "rotate"} onClick={() => setUi({ transformMode: "rotate" })} />
          </div>
          <Btn label={tr("Raster {0}", settings.snapEnabled ? tr("an") : tr("aus"))} icon={<Grid3x3 {...I} />} iconOnly title={tr("Fangraster beim Verschieben/Drehen ein/aus")} active={settings.snapEnabled} onClick={() => commit(tr("Raster"), (d) => void (d.settings.snapEnabled = !d.settings.snapEnabled))} />
          <select className="tb-select narrow" title={tr("Rasterweite")} value={settings.gridMm} onChange={(e) => commit(tr("Rasterweite"), (d) => void (d.settings.gridMm = Number(e.target.value)))}>
            {[1, 5, 10, 25, 50, 100].map((g) => (
              <option key={g} value={g}>
                {g} mm
              </option>
            ))}
          </select>
          <Btn
            label={tr("Kollision {0}", ui.collisionEnabled ? tr("an") : tr("aus"))}
            icon={ui.collisionEnabled ? <ShieldCheck {...I} /> : <ShieldOff {...I} />}
            iconOnly
            title={tr("Kollisions- und Bewegungsprüfung {0} (K). Aus: keine roten Markierungen und Konfliktmeldungen, z. B. beim Umbauen.", ui.collisionEnabled ? tr("an") : tr("aus"))}
            active={ui.collisionEnabled}
            onClick={() => setUi({ collisionEnabled: !ui.collisionEnabled })}
            testId="tb-collision"
          />
          <Btn label={MEASURE_TEXT.toolbarLabel} icon={<Ruler {...I} />} iconOnly title={MEASURE_TEXT.toolbarTitle} active={ui.measureMode} onClick={() => actions.setMeasureMode(!ui.measureMode)} testId="tb-measure" />
          <Btn label={tr("Maße")} icon={<RulerDimensionLine {...I} />} iconOnly title={tr("Fahrzeugmaßlinien ein/aus")} active={ui.showDimensions} onClick={() => setUi({ showDimensions: !ui.showDimensions })} />
        </div>
        <div className="tb-group">
          <Btn label={tr("Gruppieren")} icon={<Group {...I} />} iconOnly title={tr("Auswahl zu Baugruppe zusammenfassen (Strg+G)")} onClick={actions.groupSelection} disabled={selection.length < 2} />
          <Btn label={tr("Auflösen")} icon={<Ungroup {...I} />} iconOnly title={tr("Baugruppe auflösen")} onClick={actions.ungroupSelection} disabled={selection.length !== 1} />
          <Btn label={tr("Duplizieren")} icon={<Copy {...I} />} iconOnly title={tr("Duplizieren (Strg+D)")} onClick={actions.duplicateSelection} disabled={selection.length !== 1} />
          <Btn label={tr("Spiegeln")} icon={<FlipHorizontal2 {...I} />} iconOnly title={tr("An Fahrzeugmitte spiegeln")} onClick={actions.mirrorSelection} disabled={selection.length !== 1} />
          <Btn label={tr("Löschen")} icon={<Trash2 {...I} />} iconOnly title={tr("Löschen (Entf)")} onClick={actions.deleteSelection} disabled={selection.length === 0} />
        </div>
        <div className="tb-group">
          <Btn label={tr("Alle öffnen")} icon={<ChevronsUpDown {...I} />} iconOnly title={tr("Simulation: alle Schubladen/Gelenke an die obere Grenze fahren")} onClick={() => actions.setAllJoints(true)} testId="tb-open-all" />
          <Btn label={tr("Alle schließen")} icon={<ChevronsDownUp {...I} />} iconOnly title={tr("Simulation: alle Schubladen/Gelenke schließen")} onClick={() => actions.setAllJoints(false)} />
        </div>
        <div className="tb-spacer" />
        <div className="tb-group">
          <select className="tb-select" title={tr("Ansicht wählen")} value={ui.view} onChange={(e) => setUi({ view: e.target.value as ViewPreset, viewNonce: ui.viewNonce + 1 })} data-testid="tb-view">
            {VIEWS.map((v) => (
              <option key={v.v} value={v.v}>
                {v.label}
              </option>
            ))}
          </select>
          <Btn label={tr("Fokus")} icon={<Crosshair {...I} />} iconOnly title={tr("Kamera auf Auswahl ausrichten (G)")} onClick={() => setUi({ focusNonce: ui.focusNonce + 1 })} disabled={selection.length === 0} />
          <Btn label={tr("Reset")} icon={<Home {...I} />} iconOnly title={tr("Kamera zurücksetzen")} onClick={() => setUi({ view: "persp", viewNonce: ui.viewNonce + 1 })} />
          <Btn label={tr("Röntgen")} icon={<ScanEye {...I} />} iconOnly title={tr("Karosserie transparent darstellen (Röntgen)")} active={ui.xray} onClick={() => setUi({ xray: !ui.xray })} />
        </div>
        <div className="tb-group chips right" role="group" aria-label={tr("Sichtbarkeit")}>
          {chip("exterior", tr("Karosserie"), tr("Außenansicht des Fahrzeugs (Darstellung, nicht maßgeblich für die Kollisionsprüfung) ein-/ausblenden"), "tb-exterior")}
          {chip("roof", tr("Dach"), tr("Dach ein-/ausblenden"))}
          {chip("wallLeft", tr("Wand L"), tr("Linke Seitenwand ein-/ausblenden"))}
          {chip("wallRight", tr("Wand R"), tr("Rechte Seitenwand ein-/ausblenden"))}
          {chip("rear", tr("Heck"), tr("Heckpfosten/Hecköffnung ein-/ausblenden"))}
          {chip("openings", tr("Türzonen"), tr("Grüne Freihaltezonen an Schiebe- und Hecktür ein-/ausblenden (nur Anzeige – die Kollisionsprüfung bleibt aktiv)"), "tb-openings")}
          {chip("cab", tr("Kabine"), tr("Fahrerkabine ein-/ausblenden"))}
          <button className={`chip ${ui.section.enabled ? "active" : ""}`} title={tr("Schnittansicht mit verschiebbarer Ebene (Einstellung rechts unten)")} onClick={() => setUi({ section: { ...ui.section, enabled: !ui.section.enabled } })}>
            {tr("Schnitt")}
          </button>
        </div>
      </div>
    </header>
  );
}
