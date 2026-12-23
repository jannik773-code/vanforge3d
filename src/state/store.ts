import type { ProductCategoryId } from "../core/products";
import { create } from "zustand";
import { createProject } from "../core/project";
import { withBuiltinMaterials } from "../core/materials";
import { migrateFloorBattens } from "../core/floorBuild";
import { migrateCeiling } from "../core/buildUps";
import { hasReferenceContour } from "../vehicle/contour";
import { newProjectVehicle } from "./myVehicle";
import type { LivingMode, Project, ProjectVersion, SceneNode, Vec3 } from "../core/model";
import type { MeasureLine } from "../core/measure";
import type { SketchPlane, SketchTool } from "../core/sketch";
import { clampJointValue } from "../core/transforms";
import type { Concept } from "../core/buildGenerator";
import { saveVersion } from "../core/versions";
import { applyMode, projectMode, splitModeEdit, isActiveInMode } from "../core/modes";
import { stepsFor, animationLength } from "../core/modeAnimation";
import { indexNodes } from "../core/transforms";
import { modePlayback, type PlaybackItem } from "./modePlayback";
import { tr } from "../core/i18n";
import type { LegalTab } from "../core/legal";
import { startupBudget, useDevice } from "./device";

export type PlanningTab = "weight" | "costs" | "versions" | "power" | "cut" | "registration" | "instructions" | "share";
export type ViewPreset = "persp" | "top" | "left" | "right" | "front" | "rear" | "eye" | "outside";
export type VehicleZoneToggle =
  | "roof"
  | "wallLeft"
  | "wallRight"
  | "rear"
  | "cab"
  | "arches"
  | "layers"
  | "openings"
  | "floor"
  | "exterior"
  // component groups of the detailed vehicle model
  | "doorSlide"
  | "doorRearLeft"
  | "doorRearRight"
  | "wiring"
  | "roofRack";

/**
 * Vehicle model in the viewport. "browser": reduced reference model without outer skin (default, fast);
 * "detailed": full reference model with outer skin, wheels and roof rack; "simple": the former procedural model.
 * Only one of the two reference files is loaded at a time.
 */
export type VehicleModelPref = "browser" | "detailed" | "simple";

/** Door opening 0 (closed) … 1 (fully open) as target of the door animation */
export interface DoorTargets {
  slide: number;
  rearLeft: number;
  rearRight: number;
}

export interface Animation {
  from: number;
  to: number;
  start: number;
  duration: number;
}

export interface UiState {
  view: ViewPreset;
  viewNonce: number;
  focusNonce: number;
  transformMode: "translate" | "rotate";
  xray: boolean;
  hidden: Record<VehicleZoneToggle, boolean>;
  expert: boolean;
  theme: "dark" | "light";
  /** Measuring tool ("Zollstock", key M): first point of the line being drawn, finished lines (session only, not saved) */
  measureMode: boolean;
  measureStart: Vec3 | null;
  measureLines: MeasureLine[];
  showDimensions: boolean;
  section: { enabled: boolean; axis: "x" | "y" | "z"; value: number; flip: boolean };
  leftTab: "library" | "material" | "tree" | "vehicle" | "layers";
  dialog: null | "cabinet" | "bom" | "about" | "newPart" | "drawer" | "planning" | "modeAnim" | "cut" | "generator" | "workbench" | "legal";
  planningTab: PlanningTab;
  /** "Rechtliches" dialog: active tab */
  legalTab: LegalTab;
  /** Projekt wurde über einen geteilten Link geöffnet */
  sharedView: boolean;
  cabinetPreset: string | null;
  /** Category the "new part" dialog opens with; null = general parts */
  newPartCategory: ProductCategoryId | null;
  /** Zeichenwerkzeug: aktives Werkzeug (null = aus), Ebene, Farbe */
  sketchTool: SketchTool | null;
  /** Befestiger setzen: gewählter Typ (core/fasteners.ts), null = aus */
  fastenerTool: string | null;
  sketchPlane: SketchPlane;
  sketchColor: string;
  /** Durchsichtigkeit des Außenblechs in % (0 = geschlossenes Auto, nicht durchsichtig) */
  bodyTransparency: number;
  /** Schiebetür rechts: Zielzustand (offen/zu) – die Animation läuft in der Ansicht */
  slideDoorOpen: boolean;
  /** Hecktüren (60/40): Zielzustand offen/zu */
  rearDoorOpen: boolean;
  /**
   * Continuous door targets (0 = closed, 1 = open). Kept in sync with slideDoorOpen/rearDoorOpen. A door counts as
   * open for the collision check only at 1 (deliberately opened); partly open doors are checked as closed.
   */
  doors: DoorTargets;
  /** Vehicle model shown in the viewport (remembered locally) */
  vehicleModel: VehicleModelPref;
  /** Reference points of the vehicle model (datums) with the scale check */
  showDatums: boolean;
  /** "Einbauraum": free contour at this height above the raw floor (mm), null = off */
  spaceSliceZ: number | null;
  /** Kollisions- und Bewegungsprüfung an/aus (Bedienzustand, wird lokal gemerkt, nicht im Projekt) */
  collisionEnabled: boolean;
  /** Auszug-Editor: vorhandenes Möbel bearbeiten (Knoten-ID) bzw. mit gespeicherter Vorlage starten */
  drawerEditorTarget: string | null;
  /** Workbench (furniture kit): group being edited, or the type to start a new one with */
  workbenchTarget: string | null;
  workbenchType: string | null;
  /** Zuschnitt-Editor: Platte (Knoten-ID) */
  cutEditorTarget: string | null;
  drawerEditorTemplate: string | null;
  /** Workshop hall around the vehicle (display only, remembered locally; key kept for stored preferences) */
  scenery: boolean;
  /** Aufstellfenster: Zielzustand aufgestellt/zu – nur Darstellung */
  windowsOpen: boolean;
  /** Tag und Nacht getrennt bearbeiten: Änderungen gelten nur für den aktuellen Wohnmodus */
  modeSplit: boolean;
  /** KI-Chat (Gemini) als Seitenleiste rechts – lokal gemerkt */
  chatOpen: boolean;
  /**
   * Render quality of the interactive viewport, remembered locally. "auto" picks "low" on software renderers
   * (no GPU) and "high" otherwise; "high" adds ambient occlusion, soft shadows, bloom and anti-aliasing.
   */
  renderQuality: RenderQuality;
  /** Path-traced photo render ("Foto rendern") is running in the viewport: display only, not persisted */
  photoRender: boolean;
  /** Storage and inventory side panel (remembered locally) and what it shows in the viewport */
  storageOpen: boolean;
  storageTab: "analysis" | "inventory";
  storageHeatmap: boolean;
  storageItems: boolean;
  /** Box highlighted in the viewport (a compartment, a cavity or an item), mm */
  storageFocus: { min: Vec3; max: Vec3 } | null;
}

export type RenderQuality = "auto" | "low" | "high";


export interface Toast {
  id: number;
  kind: "info" | "error" | "success";
  text: string;
}

/** A proposed change shown in the viewport before it is accepted (AI advisor, generator concept). */
export interface PreviewState {
  /** Project as it was before the preview; restored on discard. */
  base: Project;
  title: string;
  /** Operation log of the proposal (applied / skipped). */
  results: { text: string; ok: boolean }[];
  /** Set when a generator concept is shown: it can be kept as a version without touching the user's own build. */
  concept?: { letter: string; concept: Concept };
  /** The proposal as it was started, without drawers opened or modes switched while looking at it. */
  proposed: Project;
  /** Editor state from before the preview; restored when the user's build comes back. */
  before: { dirty: boolean; theme: UiState["theme"] };
}

/** Built-in materials and migrations every project gets before it is shown. */
export function prepareProject(p: Project): Project {
  return migrateCeiling(migrateFloorBattens(withBuiltinMaterials(p)));
}

interface State {
  project: Project;
  preview: PreviewState | null;
  /** Shows a proposed project in place of the current one (no undo step yet). */
  startPreview: (proposed: Project, info: Omit<PreviewState, "base" | "proposed" | "before">) => void;
  /** Keeps the previewed project as one undoable step. */
  acceptPreview: () => void;
  discardPreview: () => void;
  /** Stores the previewed proposal as a version of the user's own build (one undo step), which is shown again. */
  keepPreviewAsVersion: (name: string) => ProjectVersion | null;
  past: Project[];
  future: Project[];
  selection: string[];
  filePath: string | null;
  dirty: boolean;
  animations: Record<string, Animation>;
  ui: UiState;
  toasts: Toast[];
  /** Bearbeitung mit Undo-Eintrag */
  /** bothModes: a structural change that applies by day and at night, even while day and night are edited separately. */
  commit: (label: string, fn: (draft: Project) => void, opts?: { bothModes?: boolean }) => void;
  undo: () => void;
  redo: () => void;
  /** Gelenkwert ohne Undo-Eintrag (Bedienung/Simulation, kein Konstruktionsschritt) */
  setJointValue: (id: string, value: number) => void;
  animateJoint: (id: string, to: number, durationMs?: number, delayMs?: number) => void;
  stepAnimations: (now: number) => void;
  select: (ids: string[], additive?: boolean) => void;
  setUi: (patch: Partial<UiState>) => void;
  replaceProject: (p: Project, path: string | null) => void;
  /** Wohnmodus setzen (Tag = Sofa, Nacht = Bett): Gelenke mit Moduswerten fahren animiert in ihre Stellung. Kein Undo-Schritt. */
  setLivingMode: (mode: LivingMode) => void;
  markSaved: (path: string) => void;
  toast: (kind: Toast["kind"], text: string) => void;
  dismissToast: (id: number) => void;
}

const HISTORY_LIMIT = 100;

function readPref(key: string, fallback: boolean): boolean {
  try {
    const v = globalThis.localStorage?.getItem(key);
    return v === null || v === undefined ? fallback : v === "1";
  } catch {
    return fallback;
  }
}
function readVehicleModelPref(): VehicleModelPref {
  try {
    const v = globalThis.localStorage?.getItem("vanforge.vehicleModel");
    return v === "detailed" || v === "simple" ? v : "browser";
  } catch {
    return "browser";
  }
}
function readQualityPref(): RenderQuality {
  try {
    const v = globalThis.localStorage?.getItem("vanforge.renderQuality");
    return v === "low" || v === "high" ? v : "auto";
  } catch {
    return "auto";
  }
}
function writePref(key: string, value: boolean) {
  try {
    globalThis.localStorage?.setItem(key, value ? "1" : "0");
  } catch {
    /* Speicher nicht verfügbar – Einstellung gilt nur für diese Sitzung */
  }
}
let toastId = 0;

/** View settings that survive a restart or page reload (not part of the project). */
const VIEW_PREFS_KEY = "vanforge.viewPrefs";
const VIEW_PREF_FIELDS = ["showDimensions", "hidden", "xray", "expert", "bodyTransparency"] as const;
type ViewPrefs = Partial<Pick<UiState, (typeof VIEW_PREF_FIELDS)[number]>>;
function readViewPrefs(): ViewPrefs {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(VIEW_PREFS_KEY) ?? "{}") as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    if (typeof v.showDimensions === "boolean") out.showDimensions = v.showDimensions;
    if (typeof v.xray === "boolean") out.xray = v.xray;
    if (typeof v.expert === "boolean") out.expert = v.expert;
    if (typeof v.bodyTransparency === "number") out.bodyTransparency = v.bodyTransparency;
    if (v.hidden && typeof v.hidden === "object") out.hidden = v.hidden;
    return out as ViewPrefs;
  } catch {
    return {};
  }
}
const viewPrefs = readViewPrefs();

/** Fresh start (no autosave): an empty project planned against the body contour of the reference model */
function startProject(): Project {
  const p = createProject(undefined, newProjectVehicle());
  if (hasReferenceContour(p.vehicle)) p.vehicle.bodyModel = "contour";
  return p;
}

export const useStore = create<State>((set, get) => ({
  project: startProject(),
  past: [],
  future: [],
  selection: [],
  filePath: null,
  dirty: false,
  animations: {},
  toasts: [],
  ui: {
    view: "persp",
    viewNonce: 0,
    focusNonce: 0,
    transformMode: "translate",
    xray: false,
    expert: false,
    theme: "light",
    measureMode: false,
    measureStart: null,
    measureLines: [],
    // Phones: the dimension labels would cover most of the small view
    showDimensions: !useDevice.getState().compact,
    section: { enabled: false, axis: "y", value: 1000, flip: false },
    leftTab: "library",
    dialog: null,
    cabinetPreset: null,
    newPartCategory: null,
    sketchTool: null,
    fastenerTool: null,
    sketchPlane: { kind: "floor", offset: 0 },
    sketchColor: "#e0532f",
    bodyTransparency: 80,
    slideDoorOpen: false,
    rearDoorOpen: false,
    doors: { slide: 0, rearLeft: 0, rearRight: 0 },
    vehicleModel: readVehicleModelPref(),
    showDatums: false,
    spaceSliceZ: null,
    collisionEnabled: readPref("vanforge.collisionEnabled", true),
    scenery: readPref("vanforge.scenery", startupBudget.workshopDefault),
    windowsOpen: false,
    modeSplit: readPref("vanforge.modeSplit", false),
    chatOpen: readPref("vanforge.chatOpen", false),
    renderQuality: readQualityPref(),
    photoRender: false,
    storageOpen: readPref("vanforge.storageOpen", false),
    storageTab: "analysis",
    storageHeatmap: readPref("vanforge.storageHeatmap", true),
    storageItems: readPref("vanforge.storageItems", true),
    storageFocus: null,
    drawerEditorTarget: null,
    workbenchTarget: null,
    workbenchType: null,
    cutEditorTarget: null,
    drawerEditorTemplate: null,
    planningTab: "weight",
    legalTab: "impressum",
    sharedView: false,
    ...viewPrefs,
    hidden: {
      ...{ roof: true, wallLeft: false, wallRight: false, rear: false, cab: false, arches: false, layers: false, openings: false, floor: false, exterior: false, doorSlide: false, doorRearLeft: false, doorRearRight: false, wiring: false, roofRack: false },
      ...(viewPrefs.hidden ?? {}),
    },
  },
  preview: null,
  startPreview: (proposed, info) => {
    const st = get();
    const base = st.preview?.base ?? st.project;
    const before = st.preview?.before ?? { dirty: st.dirty, theme: st.ui.theme };
    modePlayback.finish?.();
    const ids = new Set(proposed.nodes.map((n) => n.id));
    set((s) => ({ project: proposed, preview: { base, proposed, before, ...info }, animations: {}, selection: s.selection.filter((i) => ids.has(i)) }));
  },
  acceptPreview: () => {
    const pv = get().preview;
    if (!pv) return;
    const draft = structuredClone(get().project);
    draft.meta.modifiedAt = new Date().toISOString();
    const ids = new Set(draft.nodes.map((n) => n.id));
    set((s) => ({ project: draft, preview: null, past: [...s.past, pv.base].slice(-HISTORY_LIMIT), future: [], dirty: true, selection: s.selection.filter((i) => ids.has(i)) }));
  },
  discardPreview: () => {
    const pv = get().preview;
    if (!pv) return;
    modePlayback.finish?.();
    const ids = new Set(pv.base.nodes.map((n) => n.id));
    set((s) => ({ project: pv.base, preview: null, animations: {}, dirty: pv.before.dirty, ui: { ...s.ui, theme: pv.before.theme }, selection: s.selection.filter((i) => ids.has(i)) }));
  },
  keepPreviewAsVersion: (name) => {
    const pv = get().preview;
    if (!pv) return null;
    const draft = structuredClone(pv.base);
    const version = saveVersion(draft, name.trim() || pv.title, undefined, new Date(), pv.proposed);
    draft.meta.modifiedAt = version.createdAt;
    get().discardPreview();
    set((s) => ({ project: draft, past: [...s.past, pv.base].slice(-HISTORY_LIMIT), future: [], dirty: true }));
    return version;
  },
  commit: (_label, fn, opts) => {
    if (get().preview) {
      get().toast("info", tr("Erst die Vorschau übernehmen oder verwerfen."));
      return;
    }
    const cur = get().project;
    const draft = structuredClone(cur);
    try {
      fn(draft);
    } catch (e) {
      get().toast("error", (e as Error).message);
      return;
    }
    if (get().ui.modeSplit && !opts?.bothModes) splitModeEdit(cur, draft);
    draft.meta.modifiedAt = new Date().toISOString();
    const dIndex = indexNodes(draft.nodes);
    const dMode = projectMode(draft);
    const ids = new Set(draft.nodes.filter((n) => isActiveInMode(n, dIndex, dMode)).map((n) => n.id));
    set((s) => ({
      project: draft,
      past: [...s.past, cur].slice(-HISTORY_LIMIT),
      future: [],
      dirty: true,
      selection: s.selection.filter((id) => ids.has(id)),
    }));
  },
  undo: () => {
    if (get().preview) return get().discardPreview();
    modePlayback.finish?.();
    const { past, project, future } = get();
    const prev = past[past.length - 1];
    if (!prev) return;
    const ids = new Set(prev.nodes.map((n) => n.id));
    set((s) => ({ project: prev, past: past.slice(0, -1), future: [project, ...future], dirty: true, selection: s.selection.filter((i) => ids.has(i)), animations: {} }));
  },
  redo: () => {
    if (get().preview) return;
    modePlayback.finish?.();
    const { past, project, future } = get();
    const next = future[0];
    if (!next) return;
    const ids = new Set(next.nodes.map((n) => n.id));
    set((s) => ({ project: next, past: [...past, project], future: future.slice(1), dirty: true, selection: s.selection.filter((i) => ids.has(i)), animations: {} }));
  },
  setJointValue: (id, value) => {
    const p = get().project;
    const idx = p.nodes.findIndex((n) => n.id === id);
    const n = p.nodes[idx];
    if (!n || n.type !== "group" || !n.joint) return;
    const v = clampJointValue(n.joint, value);
    if (v === n.joint.value) return;
    const nodes = p.nodes.slice();
    const updated: SceneNode = { ...n, joint: { ...n.joint, value: v } };
    nodes[idx] = updated;
    set({ project: { ...p, nodes }, dirty: true });
  },
  animateJoint: (id, to, durationMs = 450, delayMs = 0) => {
    const n = get().project.nodes.find((x) => x.id === id);
    if (!n || n.type !== "group" || !n.joint) return;
    const target = clampJointValue(n.joint, to);
    set((s) => ({ animations: { ...s.animations, [id]: { from: n.joint!.value, to: target, start: performance.now() + delayMs, duration: durationMs } } }));
  },
  stepAnimations: (now) => {
    const anims = get().animations;
    const keys = Object.keys(anims);
    if (keys.length === 0) return;
    const rest: Record<string, Animation> = {};
    for (const k of keys) {
      const a = anims[k]!;
      if (now < a.start) {
        rest[k] = a;
        continue;
      }
      const t = Math.min(1, (now - a.start) / a.duration);
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      get().setJointValue(k, a.from + (a.to - a.from) * e);
      if (t < 1) rest[k] = a;
    }
    set({ animations: rest });
  },
  select: (ids, additive = false) =>
    set((s) => {
      if (!additive) return { selection: ids };
      const cur = new Set(s.selection);
      for (const i of ids) {
        if (cur.has(i)) cur.delete(i);
        else cur.add(i);
      }
      return { selection: [...cur] };
    }),
  setUi: (patch) => {
    // Chat and storage panel share the right-hand column: opening one closes the other
    if (patch.chatOpen === true && patch.storageOpen === undefined) patch = { ...patch, storageOpen: false };
    if (patch.storageOpen === true && patch.chatOpen === undefined) patch = { ...patch, chatOpen: false };
    if (patch.collisionEnabled !== undefined) writePref("vanforge.collisionEnabled", patch.collisionEnabled);
    if (patch.scenery !== undefined) writePref("vanforge.scenery", patch.scenery);
    if (patch.chatOpen !== undefined) writePref("vanforge.chatOpen", patch.chatOpen);
    if (patch.storageOpen !== undefined) writePref("vanforge.storageOpen", patch.storageOpen);
    if (patch.storageHeatmap !== undefined) writePref("vanforge.storageHeatmap", patch.storageHeatmap);
    if (patch.storageItems !== undefined) writePref("vanforge.storageItems", patch.storageItems);
    if (patch.modeSplit !== undefined) writePref("vanforge.modeSplit", patch.modeSplit);
    if (patch.vehicleModel !== undefined) {
      try {
        globalThis.localStorage?.setItem("vanforge.vehicleModel", patch.vehicleModel);
      } catch {
        /* storage unavailable: the setting lasts for this session only */
      }
    }
    // Door toggles and continuous door targets describe the same state
    const cur = get().ui.doors;
    if (patch.doors) {
      patch = { ...patch, slideDoorOpen: patch.doors.slide > 0.5, rearDoorOpen: patch.doors.rearLeft > 0.5 || patch.doors.rearRight > 0.5 };
    } else if (patch.slideDoorOpen !== undefined || patch.rearDoorOpen !== undefined) {
      const rear = patch.rearDoorOpen === undefined ? null : patch.rearDoorOpen ? 1 : 0;
      patch = { ...patch, doors: { slide: patch.slideDoorOpen === undefined ? cur.slide : patch.slideDoorOpen ? 1 : 0, rearLeft: rear ?? cur.rearLeft, rearRight: rear ?? cur.rearRight } };
    }
    if (patch.renderQuality !== undefined) {
      try {
        globalThis.localStorage?.setItem("vanforge.renderQuality", patch.renderQuality);
      } catch {
        /* storage unavailable: the setting lasts for this session only */
      }
    }
    set((s) => ({ ui: { ...s.ui, ...patch } }));
  },
  setLivingMode: (mode) => {
    // laufende Umbau-Animation sofort beenden (Projekt ist dort schon im Zielzustand)
    modePlayback.finish?.();
    const p = structuredClone(get().project);
    if (projectMode(p) === mode) return;
    const from = projectMode(p);
    const before = new Map(p.nodes.map((n) => [n.id, structuredClone(n.transform)]));
    // laufende Animationen zählen mit ihrem Ziel (sonst würde eine Zwischenstellung gemerkt)
    const anims = get().animations;
    for (const n of p.nodes) if (n.type === "group" && n.joint && anims[n.id]) n.joint.value = anims[n.id]!.to;
    // aktuellen Stand merken, Lagen des Zielmodus übernehmen; Gelenke fahren animiert
    applyMode(p, mode, false);
    // Nachtmodus schaltet auch die dunkle Oberfläche ein, Tagmodus die helle
    set((s) => ({ project: p, dirty: true, animations: {}, ui: { ...s.ui, theme: mode === "night" ? "dark" : "light" } }));
    const plan = p.modeAnimation ? stepsFor(p.modeAnimation, from) : [];
    const jointSteps = new Map(plan.filter((s) => s.kind === "joint").map((s) => [s.nodeId, s]));
    for (const n of p.nodes)
      if (n.type === "group" && n.joint?.modes) {
        const st = jointSteps.get(n.id);
        get().animateJoint(n.id, n.joint.modes[mode], st?.duration ?? 900, st?.start ?? 0);
      }
    const byId = new Map(p.nodes.map((n) => [n.id, n]));
    const items: PlaybackItem[] = [];
    for (const s of plan) {
      const n = byId.get(s.nodeId);
      if (!n || s.kind === "joint") continue;
      items.push({ ...s, from: before.get(n.id) ?? n.transform, to: structuredClone(n.transform) });
    }
    if (items.length) modePlayback.current = { start: performance.now(), total: animationLength(items), items };
  },
  replaceProject: (p, path) => {
    modePlayback.finish?.();
    set({ project: prepareProject(p), preview: null, past: [], future: [], selection: [], filePath: path, dirty: false, animations: {} });
  },
  markSaved: (path) => set({ filePath: path, dirty: false }),
  toast: (kind, text) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), kind === "error" ? 9000 : 4000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

// Ansichts-Einstellungen bei jeder Änderung merken
let lastPrefs = "";
useStore.subscribe((s) => {
  const v: Record<string, unknown> = {};
  for (const k of VIEW_PREF_FIELDS) v[k] = s.ui[k];
  const json = JSON.stringify(v);
  if (json === lastPrefs) return;
  lastPrefs = json;
  try {
    globalThis.localStorage?.setItem(VIEW_PREFS_KEY, json);
  } catch {
    /* Speicher nicht verfügbar – gilt nur für diese Sitzung */
  }
});
