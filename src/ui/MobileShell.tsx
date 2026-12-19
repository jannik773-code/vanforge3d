import { useEffect, type ReactNode } from "react";
import {
  ArrowUpDown,
  Bot,
  Bus,
  Camera,
  ClipboardList,
  Copy,
  Crosshair,
  FilePlus,
  FolderOpen,
  Hammer,
  Info,
  Layers,
  LayoutGrid,
  ListChecks,
  ListTree,
  Menu,
  Moon,
  Package,
  Palette,
  PersonStanding,
  Plus,
  Redo2,
  RotateCw,
  RulerDimensionLine,
  Save,
  ScanEye,
  Share2,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Sun,
  Trash2,
  Undo2,
  Warehouse,
  WandSparkles,
  X,
} from "lucide-react";
import { useStore, type RenderQuality, type ViewPreset } from "../state/store";
import { useDevice, type MobileSheet } from "../state/device";
import { useAnalysis } from "../state/derived";
import { useEveryday } from "../state/everyday";
import { findNode } from "../core/project";
import { getLang, LANGUAGES, tr, type Lang } from "../core/i18n";
import { actions } from "./actions";
import { enterScenario } from "./EverydayPanel";

const I = { size: 18, strokeWidth: 1.75 } as const;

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

/** Compact app bar for phones: undo/redo, day/night, view and "new part"; everything else sits in the menu sheet. */
export function MobileToolbar() {
  const ui = useStore((s) => s.ui);
  const setUi = useStore((s) => s.setUi);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const mode = useStore((s) => s.project.mode ?? "day");
  const setLivingMode = useStore((s) => s.setLivingMode);
  return (
    <header className="toolbar mobile-toolbar" role="toolbar" data-testid="mobile-toolbar">
      <div className="tb-row">
        <span className="brand-mark" aria-hidden>
          <svg viewBox="0 0 24 24" width="18" height="18">
            <path d="M3 16V9.5C3 8.1 4.1 7 5.5 7H15l3.6 3.4c.3.3.7.4 1.1.5l1.3.2V16h-1.6a2.4 2.4 0 0 0-4.8 0H9.4a2.4 2.4 0 0 0-4.8 0H3Z" fill="currentColor" />
          </svg>
        </span>
        <button className="tb icon-only" aria-label={tr("Rückgängig (Strg+Z)")} onClick={() => useStore.getState().undo()} disabled={!canUndo} data-testid="tb-undo">
          <Undo2 {...I} />
        </button>
        <button className="tb icon-only" aria-label={tr("Wiederholen (Strg+Y)")} onClick={() => useStore.getState().redo()} disabled={!canRedo} data-testid="tb-redo">
          <Redo2 {...I} />
        </button>
        <div className="seg-ctl mode-toggle" role="group" aria-label={tr("Wohnmodus")}>
          <button className={`tb icon-only ${mode === "day" ? "active" : ""}`} aria-label={tr("Tag")} onClick={() => setLivingMode("day")} data-testid="tb-mode-day">
            <Sun {...I} />
          </button>
          <button className={`tb icon-only ${mode === "night" ? "active" : ""}`} aria-label={tr("Nacht")} onClick={() => setLivingMode("night")} data-testid="tb-mode-night">
            <Moon {...I} />
          </button>
        </div>
        <span className="tb-spacer" />
        <select className="tb-select" aria-label={tr("Ansicht wählen")} value={ui.view} onChange={(e) => setUi({ view: e.target.value as ViewPreset, viewNonce: ui.viewNonce + 1 })} data-testid="tb-view">
          {VIEWS.map((v) => (
            <option key={v.v} value={v.v}>
              {v.label}
            </option>
          ))}
        </select>
        <button className="tb icon-only primary" aria-label={tr("Neues Bauteil")} onClick={() => setUi({ dialog: "newPart" })} data-testid="tb-new-part">
          <Plus {...I} />
        </button>
      </div>
    </header>
  );
}

/** Bottom sheet over the 3D view; the view stays usable above it. */
export function Sheet({ children, onClose, tall, testId }: { children: ReactNode; onClose: () => void; tall?: boolean; testId?: string }) {
  return (
    <div className={`sheet ${tall ? "tall" : ""}`} data-testid={testId}>
      <button className="sheet-close" aria-label={tr("Schließen")} onClick={onClose}>
        <X size={16} />
      </button>
      {children}
    </div>
  );
}

function NavBtn({ sheet, label, icon, badge, testId }: { sheet: Exclude<MobileSheet, null>; label: string; icon: ReactNode; badge?: number; testId: string }) {
  const open = useDevice((s) => s.sheet === sheet);
  const setSheet = useDevice((s) => s.setSheet);
  return (
    <button
      className={`nav-btn ${open ? "active" : ""}`}
      onClick={() => {
        // Only one panel at a time on a phone: the chat and storage panels make way for the sheet
        useStore.getState().setUi({ chatOpen: false, storageOpen: false });
        setSheet(open ? null : sheet);
      }}
      data-testid={testId}
    >
      <span className="nav-icon">
        {icon}
        {!!badge && <span className="nav-badge">{badge}</span>}
      </span>
      <span>{label}</span>
    </button>
  );
}

/** Bottom navigation of the compact layout. */
export function MobileNav() {
  const { issues, enabled } = useAnalysis();
  const errors = enabled ? issues.filter((i) => i.severity === "error").length : 0;
  return (
    <nav className="mobile-nav" data-testid="mobile-nav">
      <NavBtn sheet="library" label={tr("Bibliothek")} icon={<LayoutGrid {...I} />} testId="nav-library" />
      <NavBtn sheet="properties" label={tr("Eigenschaften")} icon={<SlidersHorizontal {...I} />} badge={errors} testId="nav-properties" />
      <NavBtn sheet="menu" label={tr("Menü")} icon={<Menu {...I} />} testId="nav-menu" />
    </nav>
  );
}

function Tile({ label, icon, onClick, active, testId }: { label: string; icon: ReactNode; onClick: () => void; active?: boolean; testId?: string }) {
  return (
    <button className={`tile ${active ? "active" : ""}`} onClick={onClick} data-testid={testId}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

/** Everything from the desktop toolbar, as large touch targets. */
export function MobileMenu() {
  const ui = useStore((s) => s.ui);
  const setUi = useStore((s) => s.setUi);
  const setSheet = useDevice((s) => s.setSheet);
  const everyday = useEveryday((s) => s.scenario);
  const left = (tab: typeof ui.leftTab) => {
    setUi({ leftTab: tab });
    setSheet("library");
  };
  const dialog = (d: NonNullable<typeof ui.dialog>, extra?: Partial<typeof ui>) => {
    setSheet(null);
    setUi({ dialog: d, ...extra });
  };
  const side = (patch: Partial<typeof ui>) => {
    setSheet(null);
    setUi(patch);
  };
  return (
    <div className="mobile-menu" data-testid="mobile-menu">
      <h4>{tr("Projekt")}</h4>
      <div className="tiles">
        <Tile label={tr("Neu")} icon={<FilePlus {...I} />} onClick={() => { setSheet(null); void actions.newProject(); }} />
        <Tile label={tr("Öffnen")} icon={<FolderOpen {...I} />} onClick={() => { setSheet(null); void actions.open(); }} />
        <Tile label={tr("Speichern")} icon={<Save {...I} />} onClick={() => void actions.save(false)} />
        <Tile label={tr("Teilen")} icon={<Share2 {...I} />} onClick={() => dialog("planning", { planningTab: "share" })} />
        <Tile label={tr("Projekt")} icon={<ListTree {...I} />} onClick={() => left("tree")} />
        <Tile label={tr("Fahrzeug")} icon={<Bus {...I} />} onClick={() => left("vehicle")} />
        <Tile label={tr("Material")} icon={<Palette {...I} />} onClick={() => left("material")} />
        <Tile label={tr("Ausbau")} icon={<Layers {...I} />} onClick={() => left("layers")} />
      </div>
      <h4>{tr("Planen")}</h4>
      <div className="tiles">
        <Tile label={tr("Generator")} icon={<WandSparkles {...I} />} onClick={() => dialog("generator")} testId="menu-generator" />
        <Tile label={tr("Werkbank")} icon={<Hammer {...I} />} onClick={() => dialog("workbench", { workbenchTarget: null, workbenchType: null })} />
        <Tile label={tr("Stauraum")} icon={<Package {...I} />} active={ui.storageOpen} onClick={() => side({ storageOpen: true, chatOpen: false, storageFocus: null })} />
        <Tile label={tr("Alltagstest")} icon={<PersonStanding {...I} />} active={everyday !== null} onClick={() => { setSheet(null); enterScenario(everyday ? null : "day"); }} />
        <Tile label={tr("Planung")} icon={<ClipboardList {...I} />} onClick={() => dialog("planning")} />
        <Tile label={tr("Stückliste")} icon={<ListChecks {...I} />} onClick={() => dialog("bom")} />
        <Tile label={tr("KI-Chat")} icon={<Bot {...I} />} active={ui.chatOpen} onClick={() => side({ chatOpen: true, storageOpen: false })} />
        <Tile label={tr("Foto rendern")} icon={<Camera {...I} />} active={ui.photoRender} onClick={() => side({ photoRender: !ui.photoRender })} />
      </div>
      <h4>{tr("Ansicht")}</h4>
      <div className="tiles">
        <Tile label={tr("Werkstatt")} icon={<Warehouse {...I} />} active={ui.scenery} onClick={() => setUi({ scenery: !ui.scenery })} testId="menu-scenery" />
        <Tile label={tr("Maße")} icon={<RulerDimensionLine {...I} />} active={ui.showDimensions} onClick={() => setUi({ showDimensions: !ui.showDimensions })} />
        <Tile label={tr("Röntgen")} icon={<ScanEye {...I} />} active={ui.xray} onClick={() => setUi({ xray: !ui.xray })} />
        <Tile
          label={tr("Kollision {0}", ui.collisionEnabled ? tr("an") : tr("aus"))}
          icon={ui.collisionEnabled ? <ShieldCheck {...I} /> : <ShieldOff {...I} />}
          active={ui.collisionEnabled}
          onClick={() => setUi({ collisionEnabled: !ui.collisionEnabled })}
        />
        <Tile label={ui.theme === "dark" ? tr("Hell") : tr("Dunkel")} icon={ui.theme === "dark" ? <Sun {...I} /> : <Moon {...I} />} onClick={() => setUi({ theme: ui.theme === "dark" ? "light" : "dark" })} />
        <Tile label={tr("Info")} icon={<Info {...I} />} onClick={() => dialog("about")} />
      </div>
      <div className="menu-selects">
        <select value={ui.renderQuality} onChange={(e) => setUi({ renderQuality: e.target.value as RenderQuality })} aria-label={tr("Grafikqualität")} data-testid="menu-quality">
          {QUALITY.map((q) => (
            <option key={q.v} value={q.v}>
              {q.label}
            </option>
          ))}
        </select>
        <select value={getLang()} onChange={(e) => void actions.switchLanguage(e.target.value as Lang)} aria-label={tr("Sprache")}>
          {LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <p className="hint">{tr("Bedienung: ein Finger dreht die Ansicht, zwei Finger zoomen und verschieben. Möbel antippen wählt sie aus; kurz gedrückt halten und ziehen verschiebt sie.")}</p>
      <p className="legal-links menu-legal">
        <button className="linkish" onClick={() => dialog("legal", { legalTab: "impressum" })} data-testid="menu-impressum">{tr("Impressum")}</button>
        <button className="linkish" onClick={() => dialog("legal", { legalTab: "datenschutz" })} data-testid="menu-datenschutz">{tr("Datenschutz")}</button>
        <button className="linkish" onClick={() => dialog("legal", { legalTab: "nutzung" })}>{tr("Nutzung & Haftung")}</button>
        <button className="linkish" onClick={() => dialog("legal", { legalTab: "lizenzen" })}>{tr("Lizenzen")}</button>
      </p>
    </div>
  );
}

/**
 * Actions for the selection on touch screens, where there are no shortcut keys: height mode for dragging,
 * rotate 90°, duplicate, delete, focus and the properties sheet.
 */
export function TouchSelectionBar() {
  const selection = useStore((s) => s.selection);
  const name = useStore((s) => (s.selection.length === 1 ? findNode(s.project, s.selection[0]!)?.name : undefined));
  const setUi = useStore((s) => s.setUi);
  const heightDrag = useDevice((s) => s.heightDrag);
  const setHeightDrag = useDevice((s) => s.setHeightDrag);
  const sheet = useDevice((s) => s.sheet);
  const setSheet = useDevice((s) => s.setSheet);
  // Leaving the selection also leaves the height mode, so the next drag moves on the floor again
  useEffect(() => {
    if (selection.length === 0) setHeightDrag(false);
  }, [selection.length, setHeightDrag]);
  if (selection.length === 0 || sheet !== null) return null;
  return (
    <div className="touch-selbar" data-testid="touch-selbar">
      <span className="ts-name">{name ? tr(name) : tr("{0} Elemente", selection.length)}</span>
      <button className={heightDrag ? "active" : ""} aria-label={tr("Höhe verschieben")} title={tr("Höhe verschieben")} onClick={() => setHeightDrag(!heightDrag)} data-testid="touch-height">
        <ArrowUpDown size={18} />
      </button>
      <button aria-label={tr("Drehen")} onClick={() => actions.rotateSelection(90)} data-testid="touch-rotate">
        <RotateCw size={18} />
      </button>
      <button aria-label={tr("Duplizieren")} onClick={actions.duplicateSelection} disabled={selection.length !== 1}>
        <Copy size={18} />
      </button>
      <button aria-label={tr("Fokus")} onClick={() => setUi({ focusNonce: useStore.getState().ui.focusNonce + 1 })}>
        <Crosshair size={18} />
      </button>
      <button aria-label={tr("Löschen")} onClick={actions.deleteSelection} data-testid="touch-delete">
        <Trash2 size={18} />
      </button>
      <button aria-label={tr("Eigenschaften")} onClick={() => setSheet("properties")} data-testid="touch-props">
        <SlidersHorizontal size={18} />
      </button>
    </div>
  );
}

/** First start on a touch screen: explain the gestures once. */
export function useTouchHint() {
  const touch = useDevice((s) => s.touch);
  useEffect(() => {
    if (!touch) return;
    try {
      if (globalThis.localStorage?.getItem("vanforge.touchHint")) return;
      globalThis.localStorage?.setItem("vanforge.touchHint", "1");
    } catch {
      return;
    }
    useStore.getState().toast("info", tr("Bedienung: ein Finger dreht die Ansicht, zwei Finger zoomen und verschieben. Möbel antippen wählt sie aus; kurz gedrückt halten und ziehen verschiebt sie."));
  }, [touch]);
}
