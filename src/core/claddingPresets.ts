import { bodyModelOf, buildVehicleGeometry, type VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import { addFastener, addPanel } from "./project";
import { wallSurfaceFor } from "./wallCladding";
import type { WallSide } from "./wallSurface";
import { cutAreaMm2, rectOutline } from "./panelCut";
import { findFastener, packsFor } from "./fasteners";
import { newId } from "./ids";
import { numberLocale, tr } from "./i18n";
import type { PanelCut, PanelCutHole, Project } from "./model";

/**
 * Wall cladding preset "felt + wood inlays" (J's reference picture, 2026-12-16):
 * the recesses between the body ribs stay (more interior width than a flat wall),
 *  - Alubutyl patches on the large sheet fields (about 25–30 % of each field),
 *  - Armaflex 19 mm in the large fields, 6 mm on the narrow areas (pillars, edges, lower wall),
 *  - visible panels 4 mm birch multiplex (or poplar plywood) inset into the fields,
 *  - pillars, edges and wheel arches covered with grey 4-way stretch felt,
 *  - removable service covers low on the walls, the rear ones with a black vent grille,
 *  - panels fixed in existing holes with M4 rivet nuts or U-clips, black countersunk screws with finish washers.
 *
 * Fitted to the wall surface of the vehicle (src/core/wallSurface.ts): with a body contour the inlays lie in the
 * detected recesses (Alubutyl 2 + Armaflex 19 + panel 4 on the recess bottom) and the felt pieces hug the steel around
 * them; on a flat nominal wall the estimated field pattern is used and the stack sits in front of the wall.
 * Both are ESTIMATED until the van is measured.
 */

export type InlayPanelMaterial = "birch" | "poplar";
export type InlayFixing = "rivnut" | "uclip";

export interface FeltInlayOptions {
  panelMaterial: InlayPanelMaterial;
  fixing: InlayFixing;
}

export const DEFAULT_FELT_INLAY: FeltInlayOptions = { panelMaterial: "birch", fixing: "rivnut" };

/** Marks the generated group so that applying the preset again replaces it. */
export const FELT_INLAY_ROLE = "cladding-preset-felt-inlay";

export const FELT_INLAY = {
  butyl: 2,
  armaThick: 19,
  armaThin: 6,
  felt: 3,
  panel: 4,
  /** share of each field covered with Alubutyl (target 25–30 %) */
  butylShare: 0.275,
  /** gap between service cover opening and felt edge */
  gap: 2,
  /** felt overlapping the edge of an inlay panel (covers the round corners) */
  feltLap: 25,
  feltMaterial: "felt-stretch-grey",
} as const;

export interface CostItem {
  label: string;
  eur: number;
}

export interface FeltInlayResult {
  groupId: string;
  panels: number;
  covers: number;
  grilles: number;
  fasteners: number;
  replacedGroups: number;
  disabledLayers: number;
  /** wall surface the pieces were fitted to: vehicle contour or flat nominal wall */
  surface: "contour" | "nominal";
  areas: { butylM2: number; fieldM2: number; armaThickM2: number; armaThinM2: number; feltM2: number; panelM2: number };
  costs: CostItem[];
  total: number;
}

/** Approximate rough prices (12/2026, ESTIMATED) per m² or piece. */
const PRICE = {
  butylM2: 20,
  armaThickM2: 32,
  armaThinM2: 16,
  feltM2: 12.5,
  birch4M2: 16,
  poplar4M2: 8,
  sprayCan: 16,
  /** m² felt glued per can (both sides sprayed) */
  sprayCanM2: 3,
  grille: 9,
};

const r1 = (v: number) => Math.round(v * 10) / 10;

interface Rect {
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  r: number;
}

/** Vent grille: black frame with horizontal slots. */
function grilleCut(w: number, h: number): PanelCut {
  const slots: PanelCutHole[] = [];
  const n = Math.max(3, Math.floor((h - 30) / 16));
  const pitch = (h - 30) / n;
  for (let i = 0; i < n; i++) slots.push({ id: newId("h"), kind: "rect", u: r1(w / 2), v: r1(15 + pitch * (i + 0.5)), w: r1(w - 24), h: r1(Math.max(4, pitch * 0.55)), r: 2 });
  return { outline: rectOutline(r1(w), r1(h), 8), holes: slots };
}

/** Sets the wall and wheel-arch layers for this build: felt is modelled as pieces, so wall layers go off. */
function applyLayers(project: Project): number {
  let disabled = 0;
  for (const l of project.layers) {
    if (l.zone === "wall" && l.enabled) {
      l.enabled = false;
      disabled += 1;
    }
  }
  const arch = project.layers.filter((l) => l.zone === "wheelarch");
  const label = tr("Radkasten: Armaflex 6 mm + 4-Wege-Stretchfilz");
  const t = FELT_INLAY.armaThin + FELT_INLAY.felt;
  if (arch.length) {
    arch.forEach((l, i) => {
      if (i === arch.length - 1) Object.assign(l, { label, thickness: t, materialId: FELT_INLAY.feltMaterial, enabled: true, visible: true });
      else if (l.enabled) {
        l.enabled = false;
        disabled += 1;
      }
    });
  } else {
    project.layers.push({ id: "arch-lining", label, zone: "wheelarch", thickness: t, materialId: FELT_INLAY.feltMaterial, enabled: true, visible: true });
  }
  return disabled;
}

/** Removes earlier wall-cladding groups (this preset and the plain field/full cladding) with all children. */
function removeOldCladding(project: Project): number {
  const oldNames = new Set([tr("Verkleidung Blechfelder"), tr("Wandverkleidung (Zuschnitt)"), "Verkleidung Blechfelder", "Wandverkleidung (Zuschnitt)"]);
  const roots = project.nodes.filter((n) => n.type === "group" && n.parentId === null && (n.role === FELT_INLAY_ROLE || oldNames.has(n.name))).map((n) => n.id);
  if (!roots.length) return 0;
  const drop = new Set(roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of project.nodes) if (n.parentId && drop.has(n.parentId) && !drop.has(n.id)) drop.add(n.id), (grew = true);
  }
  project.nodes = project.nodes.filter((n) => !drop.has(n.id));
  return roots.length;
}

/** Approximate felt area on both wheel arches (top and inner side of the hump plus the two ends). */
function archFeltM2(geometry: VehicleGeometry): number {
  let a = 0;
  for (const id of ["arch-left", "arch-right"]) {
    const s = geometry.solids.find((x) => x.id === id);
    if (!s) continue;
    a += (s.size.y * (s.size.x + s.size.z) * 1.15 + 2 * s.size.x * s.size.z * 0.8) / 1e6;
  }
  return a;
}

/**
 * Applies the preset to the project: layers, one group with all pieces and fasteners, cost note.
 * Earlier wall-cladding groups are replaced; the whole change is one undo step in the store.
 * Every piece is fitted to the wall surface of the vehicle (wallSurfaceFor): inlays lie in the detected recesses,
 * felt and Armaflex hug the steel around them, nothing reaches into the body.
 */
export function applyFeltInlayCladding(project: Project, measurements: Map<string, ResolvedMeasurement>, opts: FeltInlayOptions = DEFAULT_FELT_INLAY): FeltInlayResult {
  const replacedGroups = removeOldCladding(project);
  const disabledLayers = applyLayers(project);
  const geometry = buildVehicleGeometry(measurements, project.layers, { bodyModel: bodyModelOf(project) });
  const surface = wallSurfaceFor(project, geometry, measurements);
  const floorZ = geometry.usable.finishedFloorZ;
  const C = FELT_INLAY;
  const panelMat = opts.panelMaterial === "poplar" && project.materials.some((m) => m.id === "poplar") ? "poplar" : "birch";
  const feltMat = project.materials.some((m) => m.id === C.feltMaterial) ? C.feltMaterial : "felt";
  const armaMat = project.materials.some((m) => m.id === "armaflex-sk") ? "armaflex-sk" : "armaflex";
  // node names stay German in the project file and are translated for display (tr(name))
  const sideLabel = (s: WallSide) => (s === "left" ? "links" : "rechts");
  /** X of the back face of a piece of thickness t that sits `off` mm in front of steel at free half-width X */
  const xAt = (side: WallSide, X: number, off: number, t: number) => r1(side === "left" ? -X + off : X - off - t);
  /** X of the front face of the same piece */
  const frontAt = (side: WallSide, X: number, off: number) => r1(side === "left" ? -X + off : X - off);

  const groupId = newId("g");
  project.nodes.push({ id: groupId, type: "group", name: "Wandverkleidung: Filz + Holzeinlagen", parentId: null, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, visible: true, locked: false, role: FELT_INLAY_ROLE });
  const sub = (name: string) => {
    const id = newId("g");
    project.nodes.push({ id, type: "group", name, parentId: groupId, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, visible: true, locked: false });
    return id;
  };
  const gButyl = sub("Alubutyl (Teilflächen)");
  const gArma = sub("Armaflex");
  const gFelt = sub("Stretchfilz (Säulen, Ränder)");
  const gPanels = sub("Sichtpaneele (Einlagen)");
  const gCovers = sub("Serviceblenden (abnehmbar)");

  // ---- inlay panels: one per recess (bridging stiffening beads, as in the reference), inset 5 mm, rounded corners
  const inset = 5;
  const inlays: (Rect & { side: WallSide; X: number })[] = [];
  for (const fl of surface.fields) {
    const rc = { y0: r1(fl.y0 + inset), y1: r1(fl.y1 - inset), z0: r1(fl.z0 + inset), z1: r1(fl.z1 - inset), r: Math.max(0, fl.r - inset) };
    const X = surface.inner(fl.side, rc, rc.r);
    if (X !== null) inlays.push({ ...rc, side: fl.side, X });
  }

  // ---- service covers low on the wall: behind and in front of each wheel arch, over service parts where known
  const arch = geometry.solids.find((s) => s.id === "arch-left");
  const archT = geometry.solids.find((s) => s.id === "layer-arch-L")?.size.x ?? 0;
  const ay0 = arch ? arch.matrix.elements[13]! : 600;
  const ay1 = arch ? ay0 + arch.size.y : 1450;
  const aTop = arch ? arch.matrix.elements[14]! + arch.size.z : 260;
  const covers: (Rect & { side: WallSide; grille: boolean })[] = [];
  const service = geometry.solids.filter((s) => s.kind === "service");
  for (const sec of surface.sections) {
    const fieldZ0 = Math.min(...inlays.filter((f) => f.side === sec.side).map((f) => f.z0), 470);
    const coverZ0 = floorZ + 80;
    const coverZ1 = Math.min(fieldZ0 - 50, floorZ + 400);
    if (sec.z0 > coverZ0 || coverZ1 - coverZ0 < 150) continue;
    const zones: [number, number, boolean][] = [
      [sec.y0 + 50, ay0 - archT - 40, true],
      [ay1 + archT + 40, sec.y1 - 50, false],
    ];
    for (const [ya, yb, grille] of zones) {
      if (yb - ya < 180) continue;
      const rc = { side: sec.side, y0: r1(ya), y1: r1(yb), z0: r1(coverZ0), z1: r1(coverZ1), r: 30, grille };
      // wiring connectors and vents behind the cover stay reachable: grow the cover over them (within the zone)
      for (const sv of service) {
        const e = sv.matrix.elements;
        const s0 = { y0: e[13]!, y1: e[13]! + sv.size.y, z0: e[14]!, z1: e[14]! + sv.size.z };
        const onSide = sec.side === "left" ? e[12]! < 0 : e[12]! > 0;
        if (!onSide || s0.y1 - s0.y0 > 600 || s0.y0 < ya - 1 || s0.y1 > yb + 1 || s0.z1 > fieldZ0 - 60) continue;
        rc.z0 = r1(Math.max(floorZ + 30, Math.min(rc.z0, s0.z0 - 20)));
        rc.z1 = r1(Math.max(rc.z1, s0.z1 + 20));
      }
      if (surface.inner(sec.side, rc) !== null) covers.push(rc);
    }
  }

  // ---- felt + Armaflex 6: flat pieces hugging the wall around fields, covers and the wheel arch
  const archNotch = { y0: ay0 - archT - 10, y1: ay1 + archT + 10, z0: -1e6, z1: aTop + archT + 10 };
  const grow = (rc: Rect, g: number) => ({ y0: rc.y0 - g, y1: rc.y1 + g, z0: rc.z0 - g, z1: rc.z1 + g });
  let feltM2 = 0;
  let armaThinM2 = 0;
  const feltCount = { left: 0, right: 0 };
  for (const sec of surface.sections) {
    // in a real recess the felt lies in front of the panel and reaches over its edges (no steel shows at the round
    // corners); on a flat wall the panel stack stands in front of the felt, which then stops at the panel edge
    const lap = surface.source === "contour" ? -C.feltLap : C.gap;
    const exclude = [archNotch, ...inlays.filter((f) => f.side === sec.side).map((f) => grow(f, lap)), ...covers.filter((c) => c.side === sec.side).map((c) => grow(c, C.gap))];
    for (const t of surface.tile(sec, exclude, { tol: 30, step: 3, minSize: 50 })) {
      feltCount[sec.side] += 1;
      const w = r1(t.y1 - t.y0);
      const h = r1(t.z1 - t.z0);
      const name = `${sideLabel(sec.side)} ${feltCount[sec.side]}`;
      addPanel(project, { name: `Armaflex 6 mm ${name}`, parentId: gArma, size: { x: C.armaThin, y: w, z: h }, thicknessAxis: "x", materialId: armaMat, position: { x: xAt(sec.side, t.x, 0, C.armaThin), y: t.y0, z: t.z0 }, mount: "body", grain: "none" });
      addPanel(project, { name: `Stretchfilz ${name}`, parentId: gFelt, size: { x: C.felt, y: w, z: h }, thicknessAxis: "x", materialId: feltMat, position: { x: xAt(sec.side, t.x, C.armaThin, C.felt), y: t.y0, z: t.z0 }, mount: "body", grain: "none" });
      feltM2 += (w * h) / 1e6;
      armaThinM2 += (w * h) / 1e6;
    }
  }

  const fixScrew = opts.fixing === "uclip" ? "sheet-cs-4.2x32-black" : "iso10642-m4x30-black";
  const fixNut = opts.fixing === "uclip" ? "uclip-4.2-black" : "rivnut-m4";
  let fasteners = 0;
  /** screws through the face of a panel at (y, z): finish washer + countersunk screw, rivet nut/U-clip in the sheet */
  const screwAt = (panelId: string, side: WallSide, frontX: number, X: number, y: number, z: number) => {
    const n = side === "left" ? 1 : -1;
    const steel = surface.inner(side, { y0: y - 10, y1: y + 10, z0: z - 10, z1: z + 10 }) ?? X;
    addFastener(project, "finish-washer-4-black", { parentId: panelId, at: { x: frontX, y, z }, normal: { x: n, y: 0, z: 0 } });
    addFastener(project, fixScrew, { parentId: panelId, at: { x: frontX + n * 1.5, y, z }, normal: { x: n, y: 0, z: 0 } });
    addFastener(project, fixNut, { parentId: panelId, at: { x: side === "left" ? -steel : steel, y, z }, normal: { x: n, y: 0, z: 0 } });
    fasteners += 3;
  };
  const screwPattern = (rc: Rect, e: number): [number, number][] => {
    const ys = [rc.y0 + e, rc.y1 - e];
    if (rc.y1 - rc.y0 > 450) ys.splice(1, 0, (rc.y0 + rc.y1) / 2);
    return ys.flatMap((y) => [[y, rc.z0 + e] as [number, number], [y, rc.z1 - e] as [number, number]]);
  };

  let butylM2 = 0;
  let fieldM2 = 0;
  let armaThickM2 = 0;
  let panelM2 = 0;
  const count = { left: 0, right: 0 };
  for (const rc of inlays) {
    count[rc.side] += 1;
    const w = r1(rc.y1 - rc.y0);
    const h = r1(rc.z1 - rc.z0);
    const label = `${sideLabel(rc.side)} ${count[rc.side]}`;
    fieldM2 += (w * h) / 1e6;
    // Alubutyl: one centred patch, about 27.5 % of the field, on the steel at the deepest point under it
    const bw = r1(w * 0.55);
    const bh = r1(h * 0.5);
    const bRect = { y0: r1(rc.y0 + (w - bw) / 2), y1: r1(rc.y0 + (w + bw) / 2), z0: r1(rc.z0 + (h - bh) / 2), z1: r1(rc.z0 + (h + bh) / 2) };
    const bX = surface.inner(rc.side, bRect) ?? rc.X;
    addPanel(project, { name: `Alubutyl Feld ${label}`, parentId: gButyl, size: { x: C.butyl, y: bw, z: bh }, thicknessAxis: "x", materialId: "alubutyl", position: { x: xAt(rc.side, bX, 0, C.butyl), y: bRect.y0, z: bRect.z0 }, mount: "body", grain: "none" });
    butylM2 += (bw * bh) / 1e6;
    const cut: PanelCut = { outline: rectOutline(w, h, rc.r) };
    addPanel(project, { name: `Armaflex 19 mm Feld ${label}`, parentId: gArma, size: { x: C.armaThick, y: w, z: h }, thicknessAxis: "x", materialId: armaMat, position: { x: xAt(rc.side, rc.X, C.butyl, C.armaThick), y: rc.y0, z: rc.z0 }, mount: "body", grain: "none", cut });
    armaThickM2 += cutAreaMm2(cut) / 1e6;
    const off = C.butyl + C.armaThick;
    const p = addPanel(project, { name: `Sichtpaneel ${label}`, parentId: gPanels, size: { x: C.panel, y: w, z: h }, thicknessAxis: "x", materialId: panelMat, position: { x: xAt(rc.side, rc.X, off, C.panel), y: rc.y0, z: rc.z0 }, mount: "body", grain: "length", cut });
    panelM2 += (w * h) / 1e6;
    const front = frontAt(rc.side, rc.X, off + C.panel);
    for (const [y, z] of screwPattern(rc, 30)) screwAt(p.id, rc.side, front, rc.X, y, z);
  }

  // covers sit on the felt around the opening (15 mm overlap all round), grille on top
  let grilles = 0;
  const cc = { left: 0, right: 0 };
  for (const rc of covers) {
    cc[rc.side] += 1;
    const lap = 15;
    const outer: Rect = { y0: rc.y0 - lap, y1: rc.y1 + lap, z0: rc.z0 - lap, z1: rc.z1 + lap, r: rc.r + lap };
    const X = surface.inner(rc.side, outer) ?? 0;
    const w = r1(outer.y1 - outer.y0);
    const h = r1(outer.z1 - outer.z0);
    const off = C.armaThin + C.felt;
    const gw = Math.min(90, w - 60);
    const gh = Math.min(220, h - 70);
    const withGrille = rc.grille && gw >= 50 && gh >= 90;
    const holes: PanelCutHole[] = withGrille ? [{ id: newId("h"), kind: "rect", u: r1(w / 2), v: r1(h / 2), w: r1(gw - 16), h: r1(gh - 16), r: 4 }] : [];
    const label = `${sideLabel(rc.side)} ${cc[rc.side]}`;
    const cut: PanelCut = { outline: rectOutline(w, h, outer.r), ...(holes.length ? { holes } : {}) };
    const p = addPanel(project, { name: `Serviceblende ${label}`, parentId: gCovers, size: { x: C.panel, y: w, z: h }, thicknessAxis: "x", materialId: panelMat, position: { x: xAt(rc.side, X, off, C.panel), y: r1(outer.y0), z: r1(outer.z0) }, mount: "body", grain: "length", cut });
    panelM2 += (w * h) / 1e6;
    const front = frontAt(rc.side, X, off + C.panel);
    for (const [y, z] of screwPattern(outer, 22)) screwAt(p.id, rc.side, front, X, y, z);
    if (withGrille) {
      const gt = 6;
      addPanel(project, { name: `Lüftungsgitter ${label}`, parentId: gCovers, size: { x: gt, y: r1(gw), z: r1(gh) }, thicknessAxis: "x", materialId: "plastic", position: { x: rc.side === "left" ? front : front - gt, y: r1(outer.y0 + (w - gw) / 2), z: r1(outer.z0 + (h - gh) / 2) }, mount: "body", grain: "none", cut: grilleCut(gw, gh) });
      grilles += 1;
    }
  }

  // wheel arches: the arch layer covers the inner face; felt caps (Armaflex 6 + felt as one 9 mm piece) cover top and ends
  const aH = aTop - floorZ;
  const archLayer = project.layers.filter((l) => l.zone === "wheelarch" && l.enabled).at(-1);
  if (archLayer) {
    const t = archLayer.thickness;
    for (const side of ["left", "right"] as const) {
      const a = geometry.solids.find((s) => s.id === `arch-${side}`);
      if (!a) continue;
      const ax0 = a.matrix.elements[12]!;
      const ax1 = ax0 + a.size.x;
      // from the lined wall (or the steel beside the arch) to the inner face of the arch
      const wallX = surface.inner(side, { y0: ay0, y1: ay1, z0: aTop, z1: aTop + 30 });
      const xa = side === "left" ? Math.max(ax0, wallX === null ? ax0 : -wallX) : ax0;
      const xb = side === "left" ? ax1 : Math.min(ax1, wallX === null ? ax1 : wallX);
      const label = `Stretchfilz Radkasten ${sideLabel(side)}`;
      addPanel(project, { name: `${label} oben`, parentId: gFelt, size: { x: r1(xb - xa), y: r1(ay1 - ay0 + 2 * t), z: t }, thicknessAxis: "z", materialId: feltMat, position: { x: r1(xa), y: r1(ay0 - t), z: r1(aTop) }, mount: "body", grain: "none" });
      for (const [name, y] of [[`${label} hinten`, ay0 - t], [`${label} vorne`, ay1]] as const) addPanel(project, { name, parentId: gFelt, size: { x: r1(xb - xa), y: t, z: r1(aH) }, thicknessAxis: "y", materialId: feltMat, position: { x: r1(xa), y: r1(y), z: r1(floorZ) }, mount: "body", grain: "none" });
    }
  }
  const archM2 = archFeltM2(geometry);
  feltM2 += archM2;
  armaThinM2 += archM2;

  const costs = feltInlayCosts({ butylM2, armaThickM2, armaThinM2, feltM2, panelM2 }, opts, grilles, fixScrew, fixNut, fasteners / 3);
  const total = costs.reduce((s, c) => s + c.eur, 0);
  const result: FeltInlayResult = {
    groupId,
    panels: inlays.length,
    covers: covers.length,
    grilles,
    fasteners,
    replacedGroups,
    disabledLayers,
    surface: surface.source,
    areas: { butylM2, fieldM2, armaThickM2, armaThinM2, feltM2, panelM2 },
    costs,
    total,
  };
  project.meta.notes = withCladdingNote(project.meta.notes, feltInlayNote(result, opts));
  return result;
}

function feltInlayCosts(a: { butylM2: number; armaThickM2: number; armaThinM2: number; feltM2: number; panelM2: number }, opts: FeltInlayOptions, grilles: number, screwId: string, nutId: string, points: number): CostItem[] {
  const m2 = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1 });
  const eur = (v: number) => Math.round(v);
  const waste = 1.15;
  const panelPrice = opts.panelMaterial === "poplar" ? PRICE.poplar4M2 : PRICE.birch4M2;
  const cans = Math.max(1, Math.ceil(a.feltM2 / PRICE.sprayCanM2));
  const fix = [screwId, nutId, "finish-washer-4-black"].reduce((s, id) => {
    const f = findFastener(id);
    return f ? s + packsFor(f, points).pieces * f.priceEach : s;
  }, 0);
  return [
    { label: tr("Alubutyl 2 mm, Teilflächen auf den großen Blechfeldern (ca. {0} m²)", m2(a.butylM2 * waste)), eur: eur(a.butylM2 * waste * PRICE.butylM2) },
    { label: tr("Armaflex AF 19 mm selbstklebend, große Felder (ca. {0} m²)", m2(a.armaThickM2 * waste)), eur: eur(a.armaThickM2 * waste * PRICE.armaThickM2) },
    { label: tr("Armaflex AF 6 mm selbstklebend, Säulen, Ränder, Radkästen (ca. {0} m²)", m2(a.armaThinM2 * waste)), eur: eur(a.armaThinM2 * waste * PRICE.armaThinM2) },
    { label: tr("4-Wege-Stretchfilz grau (ca. {0} m² inkl. Radkästen)", m2(a.feltM2 * 1.2)), eur: eur(a.feltM2 * 1.2 * PRICE.feltM2) },
    { label: tr("Hitzefester Sprühkleber / Kontaktkleber für den Filz ({0} × 500 ml)", cans), eur: cans * PRICE.sprayCan },
    { label: opts.panelMaterial === "poplar" ? tr("Pappelsperrholz 4 mm, Sichtpaneele + Blenden (ca. {0} m²)", m2(a.panelM2 * waste)) : tr("Birke Multiplex 4 mm, Sichtpaneele + Blenden (ca. {0} m²)", m2(a.panelM2 * waste)), eur: eur(a.panelM2 * waste * panelPrice) },
    ...(grilles ? [{ label: tr("Lüftungsgitter schwarz für die Serviceblenden ({0} Stück)", grilles), eur: grilles * PRICE.grille }] : []),
    { label: opts.fixing === "uclip" ? tr("U-Clips, schwarze Senkkopf-Blechschrauben, Rosettenscheiben") : tr("M4-Einnietmuttern, schwarze Senkschrauben M4, Rosettenscheiben"), eur: eur(fix) },
  ];
}

const NOTE_START = "=== WANDVERKLEIDUNG (PRESET) ===";
const NOTE_END = "=== /WANDVERKLEIDUNG ===";

/** Replaces the cladding section of the project notes (or appends it). */
export function withCladdingNote(notes: string, section: string): string {
  const block = `${NOTE_START}\n${section}\n${NOTE_END}`;
  const a = notes.indexOf(NOTE_START);
  const b = notes.indexOf(NOTE_END);
  if (a >= 0 && b > a) return notes.slice(0, a) + block + notes.slice(b + NOTE_END.length);
  return notes ? `${notes.trimEnd()}\n\n${block}` : block;
}

function feltInlayNote(r: FeltInlayResult, opts: FeltInlayOptions): string {
  const fmt = (v: number) => v.toLocaleString(numberLocale());
  const pct = Math.round((r.areas.butylM2 / Math.max(r.areas.fieldM2, 1e-9)) * 100);
  const lines = r.costs.map((c) => `· ${c.label}: ${fmt(c.eur)} €`);
  return tr(
    "Filz + Holzeinlagen – Vertiefungen zwischen den Sicken bleiben (mehr Innenbreite, keine komplett plane Wand).\nAUFBAU\n· Alubutyl 2 mm punktuell auf den großen Blechfeldern ({0} % der Feldfläche)\n· Armaflex 19 mm in den großen Feldern, 6 mm auf schmalen Bereichen (Säulen, Ränder, unten, Radkästen)\n· Sichtpaneele: {1} ({2} Einlagen in den Vertiefungen)\n· Säulen, Rundungen und Radkästen: grauer 4-Wege-Stretchfilz\n· {3} abnehmbare Serviceblenden unten an den Wänden, {4} davon mit schwarzem Lüftungsgitter\nBEFESTIGUNG\n· Holzpaneele: vorhandene Löcher nutzen, {5}\n· Schrauben: schwarze Senkkopfschrauben mit Rosettenscheiben\n· Filz: hitzefester Sprühkleber oder Kontaktkleber, über die Kanten gezogen\n· Wartungsöffnungen unten bleiben abnehmbar\nKOSTEN (Richtpreise 12/2026, GESCHÄTZT)\n{6}\nSUMME ca. {7} €\nHINWEIS: {8}",
    pct,
    opts.panelMaterial === "poplar" ? tr("Pappelsperrholz 4 mm (leichter, günstiger)") : tr("Birke Multiplex 4 mm"),
    r.panels,
    r.covers,
    r.grilles,
    opts.fixing === "uclip" ? tr("mit U-Clips (ohne Bohren)") : tr("mit M4-Einnietmuttern"),
    lines.join("\n"),
    fmt(r.total),
    r.surface === "contour"
      ? tr("Felder und Wandverlauf aus dem Fahrzeugmodell abgeleitet (Rekonstruktion aus Fotos, nicht vermessen) – vor dem Zuschnitt am Auto messen.")
      : tr("Felder, Säulen und Radkästen sind GESCHÄTZT – vor dem Zuschnitt am Auto messen."),
  );
}
