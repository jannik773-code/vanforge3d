import { Matrix4, Vector3 } from "three";
import type { BuildLayer, Project, Vec3, VerificationStatus } from "../core/model";
import { measurementsOf, need, type VehicleRef } from "./resolve";
import type { ResolvedMeasurement } from "./types";
import { worstStatus } from "./types";
import { tr } from "../core/i18n";
import { buildContour, ceilingCells, contourFileOf, hasReferenceContour, liningBands, minCeiling, wallCells, widthAtHeight, type BodyContour, type ContourFile, type WidthRow } from "./contour";
import { contourProfile, crownProfile, liningHalfWidth, roofCavity, roofCurve, sweepOn, sweepSection, sweepWidth, type RoofProfile, type Sweep } from "./roof";

export type VehicleSolidKind = "body" | "wheelarch" | "seat" | "opening" | "layer" | "service";
export type VehicleZone = "floor" | "roof" | "wallLeft" | "wallRight" | "rear" | "cab" | "arches" | "layers";

/** Quaderförmiger Fahrzeug-Festkörper in Fahrzeugkoordinaten (mm). */
export interface VehicleSolid {
  id: string;
  label: string;
  kind: VehicleSolidKind;
  zone: VehicleZone;
  /** Matrix der Bezugsecke; lokal reicht der Quader von 0 bis size */
  matrix: Matrix4;
  size: Vec3;
  status: VerificationStatus;
  /** Unsicherheit der Lage in mm */
  tolerance: number;
  /** nimmt an der Kollisionsprüfung teil (Öffnungen: Freihaltezonen) */
  collides: boolean;
  layerId?: string;
  /** Wandschicht oberhalb der Trennhöhe: Material = upperMaterialId der Schicht */
  layerUpper?: boolean;
  /** Auflagefläche (Boden, Bodenschichten): Möbel dürfen darauf stehen, nur Überschneidungen zählen */
  support?: boolean;
  /** Collision/support envelope only (not drawn, not weighed), e.g. battens that are drawn one by one */
  proxy?: boolean;
  /** Bent part following the roof (local coordinates of `matrix`, extruded along Y); size is its bounding box */
  sweep?: Sweep;
  /** Substructure: batten (wood of the battens) or infill between them (material of the layer) */
  layerPart?: "batten" | "infill";
  /** Maserrichtung (0 = X, 1 = Y), sonst aus der Verlegerichtung der Schicht */
  grain?: 0 | 1;
  /** Door leaf in its current state (closed or deliberately opened): only checked along motion paths */
  doorLeaf?: "rear" | "slide";
}

export interface UsableSpace {
  finishedFloorZ: number;
  /** Finished floor to ceiling in the middle of the van */
  clearHeight: number;
  /** Finished floor to ceiling at the edge of the ceiling (curved roofs are lower there) */
  clearHeightEdge: number;
  /** Room between the lowest roof bows and the roof skin (0 = unknown) */
  roofCavity: number;
  clearWidthMax: number;
  clearWidthBetweenArches: number;
  cargoLength: number;
  floorBuildUp: number;
  wallBuildUp: number;
  ceilingBuildUp: number;
  /** Einfluss der unsicheren Geometrie auf die Breite/Höhe (±mm) */
  uncertainty: number;
  /** Contour model only: free width per height after wall build-up (narrowest, typical, widest) */
  widthByHeight?: WidthRow[];
}

export interface VehicleGeometry {
  solids: VehicleSolid[];
  usable: UsableSpace;
  /** Trennwandebene (entfernt) */
  partitionY: number;
  /** roofW = lichte Breite am Dach (zwischen den Dacheinzügen) */
  dims: { W: number; Wa: number; H: number; L: number; roofW?: number; /** height where the wall taper meets the roof */ roofEdgeZ: number };
  /** Line across the van a ceiling lining rests on */
  roof: RoofProfile;
  /** Which body model the collision solids come from */
  bodyModel: BodyModel;
  /** Calibrated body contour (contour model only) */
  contour?: BodyContour;
}

/**
 * Collision model of the body. "nominal": boxes from the published dimensions (walls at the maximum width).
 * "contour": walls, roof, crossbows and wheel housings follow the reference model (estimated, calibratable).
 */
export type BodyModel = "nominal" | "contour";

export interface GeometryOptions {
  bodyModel?: BodyModel;
  /** Contour file for the "contour" model (default: the reference model of the Proace City L2) */
  contourFile?: ContourFile;
  /**
   * Nominal model with a curved roof: the roof edge is lower than the middle by `body.roofCrown`. Off for vehicles
   * with a reference contour, whose nominal boxes stay as existing projects were planned against them.
   */
  curvedRoof?: boolean;
  /**
   * Door states for the motion check. Without this option no door leaves are added (legacy behaviour).
   * A door counts as open only when it is fully and deliberately opened; anything else is checked as closed.
   */
  doors?: { slideOpen: boolean; rearOpen: boolean };
}

/** Body model actually used for a project: "contour" needs a variant that ships one. */
export function bodyModelOf(p: { vehicle: VehicleRef & { bodyModel?: BodyModel | undefined } }): BodyModel {
  return p.vehicle.bodyModel === "contour" && hasReferenceContour(p.vehicle) ? "contour" : "nominal";
}

/** Geometry options that follow from the vehicle of a project */
export function geometryOptionsOf(p: Pick<Project, "vehicle">): GeometryOptions {
  const file = contourFileOf(p.vehicle);
  return { bodyModel: bodyModelOf(p), curvedRoof: !file, ...(file ? { contourFile: file } : {}) };
}

/** Vehicle geometry of a project: its vehicle, variant, measured values and build-up */
export function projectGeometry(p: Pick<Project, "vehicle" | "layers">, opts: GeometryOptions = {}): VehicleGeometry {
  return buildVehicleGeometry(measurementsOf(p), p.layers, { ...geometryOptionsOf(p), ...opts });
}

/** Rear door leaves of the reference model (hinge axis, leaf width, opening angle). Estimated, not OEM kinematics. */
export const REAR_DOORS = {
  hingeX: 706,
  hingeY: -47,
  leftWidth: 811,
  rightWidth: 594,
  openDeg: 95,
  thickness: 80,
  z0: -205,
  z1: 1245,
} as const;

const SHELL = 40; // Darstellungsstärke der Blechhaut nach außen (kein Maß des Fahrzeugs)

function box(
  id: string,
  label: string,
  kind: VehicleSolidKind,
  zone: VehicleZone,
  min: Vec3,
  max: Vec3,
  status: VerificationStatus,
  tolerance: number,
  collides = true,
): VehicleSolid {
  return {
    id,
    label,
    kind,
    zone,
    matrix: new Matrix4().makeTranslation(min.x, min.y, min.z),
    size: { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z },
    status,
    tolerance,
    collides,
  };
}

function basisBox(
  id: string,
  label: string,
  zone: VehicleZone,
  origin: Vec3,
  ax: Vector3,
  ay: Vector3,
  az: Vector3,
  size: Vec3,
  status: VerificationStatus,
  tolerance: number,
): VehicleSolid {
  const m = new Matrix4().makeBasis(ax, ay, az).setPosition(origin.x, origin.y, origin.z);
  return { id, label, kind: "body", zone, matrix: m, size, status, tolerance, collides: true };
}

const fmtMm = (v: number) => String(Math.round(v));

export interface FloorRect {
  key: string;
  label: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Zuschnitt der Bodenschichten: Hauptfläche vor den Radkästen, Mittelstück zwischen den Radkästen,
 * Fläche dahinter und der Streifen zwischen den Heckpfosten bis zur Ladekante. Größtes Stück zuerst.
 */
export function floorOutline(o: { hw: number; L: number; rDepth: number; rearHalf: number; archHalf: number; ay0: number; ay1: number }): FloorRect[] {
  const out: FloorRect[] = [];
  const add = (key: string, label: string, x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 > 1 && y1 - y0 > 1) out.push({ key, label, x0, x1, y0, y1 });
  };
  const yA = Math.min(o.L, Math.max(o.rDepth, o.ay0));
  const yB = Math.min(o.L, Math.max(yA, o.ay1));
  add("vorne", tr("vor den Radkästen"), -o.hw, o.hw, yB, o.L);
  add("mitte", tr("zwischen den Radkästen"), -Math.min(o.hw, o.archHalf), Math.min(o.hw, o.archHalf), yA, yB);
  add("hinten", tr("hinter den Radkästen"), -o.hw, o.hw, o.rDepth, yA);
  add("heck", tr("zwischen den Heckpfosten"), -Math.min(o.hw, o.rearHalf), Math.min(o.hw, o.rearHalf), 0, o.rDepth);
  return out;
}

/** Straight oriented boxes along the roof curve (conservative: chords lie below the arched roof). */
function curveStrips(id: string, label: string, kind: VehicleSolidKind, zone: VehicleZone, roof: RoofProfile, half: number, depth: number, t: number, y0: number, y1: number, status: VerificationStatus, tol: number): VehicleSolid[] {
  const n = Math.max(4, Math.ceil((2 * half) / 100));
  const out: VehicleSolid[] = [];
  for (let i = 0; i < n; i++) {
    const xa = -half + (2 * half * i) / n;
    const xb = -half + (2 * half * (i + 1)) / n;
    const dir = new Vector3(xb - xa, 0, roof(xb) - roof(xa));
    const len = dir.length();
    dir.divideScalar(len);
    const up = new Vector3(-dir.z, 0, dir.x);
    const o = new Vector3(xa, y0, roof(xa)).addScaledVector(up, -(depth + t));
    out.push({ ...basisBox(`${id}-${i}`, label, zone, { x: o.x, y: o.y, z: o.z }, dir, new Vector3(0, 1, 0), up, { x: len, y: y1 - y0, z: t }, status, tol), kind });
  }
  return out;
}

/** Drawn and weighed bent part; collision uses the strips. */
function sweepSolid(id: string, label: string, sw: Sweep, y0: number, y1: number): VehicleSolid {
  const all = [...sw.outer, ...sw.inner];
  const min = { x: Math.min(...all.map((p) => p.x)), z: Math.min(...all.map((p) => p.z)) };
  const max = { x: Math.max(...all.map((p) => p.x)), z: Math.max(...all.map((p) => p.z)) };
  const local = (l: Sweep["outer"]) => l.map((p) => ({ x: p.x - min.x, z: p.z - min.z }));
  return { ...box(id, label, "layer", "layers", { x: min.x, y: y0, z: min.z }, { x: max.x, y: y1, z: max.z }, "ABGELEITET", 0, false), sweep: { outer: local(sw.outer), inner: local(sw.inner) } };
}

/** Material volume of a solid in mm³ */
export function solidVolume(s: Pick<VehicleSolid, "size" | "sweep">): number {
  return s.sweep ? sweepSection(s.sweep) * s.size.y : s.size.x * s.size.y * s.size.z;
}

/** Sheet area of a layer solid in mm² (bent parts: developed area) */
export function solidArea(s: Pick<VehicleSolid, "size" | "sweep">): number {
  if (s.sweep) return sweepWidth(s.sweep) * s.size.y;
  const d = [s.size.x, s.size.y, s.size.z].sort((a, b) => b - a);
  return d[0]! * d[1]!;
}

/** Batten direction: across on the floor, lengthwise on the ceiling (straight battens on a roof curved across). */
export function battenDirection(l: Pick<BuildLayer, "zone" | "direction">): "length" | "cross" {
  return l.direction ?? (l.zone === "ceiling" ? "length" : "cross");
}

/**
 * Latten quer zur Verlegeachse zwischen a0 und a1: je eine Randlatte an beiden Enden,
 * dazwischen gleichmäßig verteilt mit höchstens `spacing` Achsabstand. Lücken = Dämmung.
 */
export function battenLayout(a0: number, a1: number, width: number, spacing: number): { battens: [number, number][]; gaps: [number, number][] } {
  const len = a1 - a0;
  const w = Math.max(1, width);
  if (len <= w * 2 + 10) return { battens: [[a0, a1]], gaps: [] };
  const n = Math.max(1, Math.ceil((len - w) / Math.max(w + 10, spacing)));
  const step = (len - w) / n;
  const battens: [number, number][] = [];
  const gaps: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const p = a0 + i * step;
    battens.push([p, p + w]);
    if (i < n) gaps.push([p + w, p + step]);
  }
  return { battens, gaps };
}

export function layerThickness(layers: BuildLayer[], zone: BuildLayer["zone"]): number {
  return layers.filter((l) => l.enabled && l.zone === zone).reduce((s, l) => s + l.thickness, 0);
}

export function buildVehicleGeometry(ms: Map<string, ResolvedMeasurement>, layers: BuildLayer[], opts: GeometryOptions = {}): VehicleGeometry {
  const bodyModel: BodyModel = opts.bodyModel ?? "nominal";
  const contour = bodyModel === "contour" ? buildContour(ms, opts.contourFile) : undefined;
  const W = need(ms, "cargo.maxWidth");
  const Wa = need(ms, "cargo.widthBetweenArches");
  const H = need(ms, "cargo.maxHeight");
  const L = need(ms, "cargo.floorLength");
  const Lsc = need(ms, "cargo.floorLengthSmartCargo");
  const dW = need(ms, "door.sideWidth");
  const dH = need(ms, "door.sideHeight");
  const dFront = need(ms, "door.sideFrontEdgeY");
  const rWb = need(ms, "door.rearWidthBottom");
  const rWt = need(ms, "door.rearWidthTop");
  const rH = need(ms, "door.rearHeight");
  const rDepth = need(ms, "door.rearPillarDepth");
  let aLen = need(ms, "arch.length");
  let aH = need(ms, "arch.height");
  let aC = need(ms, "arch.centerY");
  if (contour) {
    // Contour model: wheel housings as modelled (estimated) unless they were measured
    const wl = contour.wheelhouse.left;
    const wr = contour.wheelhouse.right;
    const y0 = Math.min(wl.min.y, wr.min.y);
    const y1 = Math.max(wl.max.y, wr.max.y);
    if (!ms.get("arch.length")?.overridden) aLen = { ...aLen, v: y1 - y0 };
    if (!ms.get("arch.centerY")?.overridden) aC = { ...aC, v: (y0 + y1) / 2 };
    if (!ms.get("arch.height")?.overridden) aH = { ...aH, v: Math.max(wl.max.z, wr.max.z) };
  }
  const taperZ = need(ms, "body.wallTaperStartZ");
  const roofW = need(ms, "body.roofWidth");
  const bP = need(ms, "body.bPillarDepth");
  const seatOff = need(ms, "cab.seatBackOffsetY");
  const seatW = need(ms, "cab.seatWidth");
  const seatH = need(ms, "cab.seatHeight");
  const benchW = need(ms, "cab.benchWidth");

  const hw = W.v / 2;
  const cabEnd = Lsc.v + 300;
  const zTaper = Math.min(taperZ.v, H.v - 1);
  const s: VehicleSolid[] = [];

  // Boden (Z=0 per Definition; Sicken/Bodenwellen UNBEKANNT)
  s.push({ ...box("floor", tr("Laderaumboden (eben vereinfacht)"), "body", "floor", { x: -hw - SHELL, y: -SHELL, z: -SHELL }, { x: hw + SHELL, y: cabEnd, z: 0 }, worstStatus(W.s, L.s, "ABGELEITET"), 0), support: true });

  // Contour model: the body follows the reference model instead of flat walls at the maximum width
  const contourStatus: VerificationStatus = contour && contour.correction.every((c) => c !== 0) ? "GEMESSEN" : "GESCHAETZT";
  const contourTol = contourStatus === "GEMESSEN" ? 5 : 25;
  if (contour) {
    const yMax = L.v;
    const outer = (x: number) => Math.max(hw, x) + SHELL;
    wallCells(contour, contour.left, 10, 0, yMax).forEach((c, i) => {
      s.push(box(`wall-left-c${i}`, tr("Seitenwand links (Kontur)"), "body", "wallLeft", { x: -outer(c.x), y: c.y0, z: c.z0 }, { x: -c.x, y: c.y1, z: c.z1 }, contourStatus, contourTol));
    });
    wallCells(contour, contour.rightOpen, 10, 0, yMax).forEach((c, i) => {
      s.push(box(`wall-right-c${i}`, tr("Seitenwand rechts (Kontur)"), "body", "wallRight", { x: c.x, y: c.y0, z: c.z0 }, { x: outer(c.x), y: c.y1, z: c.z1 }, contourStatus, contourTol));
    });
    ceilingCells(contour).forEach((c, i) => {
      const y0 = Math.max(0, c.y0);
      const y1 = Math.min(yMax, c.y1);
      if (y1 - y0 < 1) return;
      s.push(box(`roof-c${i}`, tr("Dach mit Spriegeln (Kontur)"), "body", "roof", { x: c.x0, y: y0, z: c.z }, { x: c.x1, y: y1, z: Math.max(H.v, c.z) + SHELL }, contourStatus, contourTol));
    });
    // Service parts: wiring looms, pressure relief vents, parking sensor control unit (access must stay free)
    for (const z of contour.service) {
      s.push(box(`service-${z.id}`, tr(z.label), "service", z.min.x < 0 ? "wallLeft" : "wallRight", z.min, z.max, "GESCHAETZT", 30));
    }
    if (opts.doors && !opts.doors.slideOpen) {
      // Closed sliding door: its inner panel closes the opening
      const leaf = contour.slideDoor.map((col, i) => col.map((v, h) => (contour.rightOpen[i]![h] === null ? v : null)));
      wallCells(contour, leaf, 10, 0, yMax).forEach((c, i) => {
        s.push({ ...box(`door-slide-c${i}`, tr("Schiebetür (geschlossen)"), "body", "wallRight", { x: c.x, y: c.y0, z: c.z0 }, { x: outer(c.x), y: c.y1, z: c.z1 }, "GESCHAETZT", 30), doorLeaf: "slide" });
      });
    }
  }

  // Roof. With a curved roof the box covers the highest point, strips below it follow the crown towards the edges.
  const roofHalf = roofW.v / 2;
  const crown = Math.max(0, ms.get("body.roofCrown")?.value ?? 0);
  const roofEdgeZ = !contour && opts.curvedRoof ? Math.max(zTaper + 1, H.v - crown) : H.v;
  const roof: RoofProfile = contour ? contourProfile(contour, rDepth.v, L.v, H.v) : crownProfile(H.v, crown, roofHalf);
  if (roofEdgeZ < H.v) {
    const st = ms.get("body.roofCrown")!;
    s.push(...curveStrips("roof-curve", tr("Dach (Wölbung)"), "body", "roof", roof, roofHalf, -SHELL, SHELL, 0, cabEnd, worstStatus(H.s, st.status), Math.max(H.tol, st.tolerance)));
  }
  if (!contour) s.push(box("roof", tr("Dach (Innenhöhe max.)"), "body", "roof", { x: -hw - SHELL, y: -SHELL, z: H.v }, { x: hw + SHELL, y: cabEnd, z: H.v + SHELL }, H.s, H.tol));

  // Linke Wand (geschlossen) bis Beginn Dacheinzug, durchgehend bis zur Kabine (keine Trennwand)
  const wallStatus = worstStatus(W.s, "ABGELEITET");
  if (!contour) s.push(box("wall-left", tr("Seitenwand links"), "body", "wallLeft", { x: -hw - SHELL, y: 0, z: 0 }, { x: -hw, y: L.v, z: zTaper }, wallStatus, 30));

  // Rechte Wand mit Schiebetüröffnung
  const d1 = Math.min(dFront.v, L.v);
  const d0 = Math.max(0, d1 - dW.v);
  const doorStatus = worstStatus(dW.s, dFront.s);
  const doorTol = Math.max(dW.tol, dFront.tol);
  if (!contour && d0 > 0) s.push(box("wall-right-rear", tr("Seitenwand rechts (hinter Schiebetür)"), "body", "wallRight", { x: hw, y: 0, z: 0 }, { x: hw + SHELL, y: d0, z: zTaper }, worstStatus(wallStatus, doorStatus), doorTol));
  if (!contour && dH.v < zTaper) s.push(box("wall-right-top", tr("Seitenwand rechts (über Schiebetür)"), "body", "wallRight", { x: hw, y: d0, z: dH.v }, { x: hw + SHELL, y: d1, z: zTaper }, worstStatus(wallStatus, dH.s, doorStatus), doorTol));
  if (!contour && d1 < L.v) s.push(box("wall-right-front", tr("Seitenwand rechts (vor Schiebetür)"), "body", "wallRight", { x: hw, y: d1, z: 0 }, { x: hw + SHELL, y: L.v, z: zTaper }, worstStatus(wallStatus, doorStatus), doorTol));

  // Freihaltezone Schiebetür (Einstieg)
  s.push(box("opening-side", tr("Freihaltezone Schiebetür rechts"), "opening", "wallRight", { x: hw - 300, y: d0, z: 0 }, { x: hw, y: d1, z: dH.v }, doorStatus, doorTol));

  // Dacheinzug (schräge Wandabschnitte) beidseitig
  const inset = Math.max(0, (W.v - roofW.v) / 2);
  const rise = roofEdgeZ - zTaper;
  const slope = Math.hypot(inset, rise);
  if (!contour && opts.doors && !opts.doors.slideOpen) {
    s.push({ ...box("door-slide", tr("Schiebetür (geschlossen)"), "body", "wallRight", { x: hw, y: d0, z: 0 }, { x: hw + SHELL, y: d1, z: dH.v }, doorStatus, doorTol), doorLeaf: "slide" });
  }
  if (!contour && slope > 1) {
    const taperStatus = worstStatus(taperZ.s, roofW.s);
    const taperTol = Math.max(taperZ.tol, roofW.tol);
    // rechts: Normale nach außen (+x/+z), Richtung nach oben/innen
    const nR = new Vector3(rise, 0, inset).divideScalar(slope);
    const dR = new Vector3(-inset, 0, rise).divideScalar(slope);
    s.push(basisBox("taper-right", tr("Dacheinzug rechts"), "wallRight", { x: hw, y: 0, z: zTaper }, nR, new Vector3(0, 1, 0), dR, { x: SHELL, y: L.v, z: slope }, taperStatus, taperTol));
    const nL = new Vector3(-rise, 0, inset).divideScalar(slope);
    const dL = new Vector3(inset, 0, rise).divideScalar(slope);
    s.push(basisBox("taper-left", tr("Dacheinzug links"), "wallLeft", { x: -hw, y: L.v, z: zTaper }, nL, new Vector3(0, -1, 0), dL, { x: SHELL, y: L.v, z: slope }, taperStatus, taperTol));
  }

  // Radkästen
  const archStatus = worstStatus(aLen.s, aH.s, aC.s, Wa.s, W.s);
  const archTol = Math.max(aLen.tol, aH.tol, aC.tol);
  const ay0 = aC.v - aLen.v / 2;
  const ay1 = aC.v + aLen.v / 2;
  s.push(box("arch-left", tr("Radkasten links"), "wheelarch", "arches", { x: -hw, y: ay0, z: 0 }, { x: -Wa.v / 2, y: ay1, z: aH.v }, archStatus, archTol));
  s.push(box("arch-right", tr("Radkasten rechts"), "wheelarch", "arches", { x: Wa.v / 2, y: ay0, z: 0 }, { x: hw, y: ay1, z: aH.v }, archStatus, archTol));

  // Heck: Pfosten ragen in den Laderaum, da Öffnung schmaler als Laderaum
  const rearStatus = worstStatus(rWb.s, rDepth.s);
  s.push(box("rear-pillar-left", tr("Heckpfosten links"), "body", "rear", { x: -hw, y: 0, z: 0 }, { x: -rWb.v / 2, y: rDepth.v, z: H.v }, rearStatus, rDepth.tol));
  s.push(box("rear-pillar-right", tr("Heckpfosten rechts"), "body", "rear", { x: rWb.v / 2, y: 0, z: 0 }, { x: hw, y: rDepth.v, z: H.v }, rearStatus, rDepth.tol));
  if (rH.v < H.v) s.push(box("rear-header", tr("Heckquerträger oben"), "body", "rear", { x: -hw, y: 0, z: rH.v }, { x: hw, y: rDepth.v, z: H.v }, worstStatus(rH.s, rDepth.s), rDepth.tol));
  if (opts.doors) {
    // Without a reference model: two equal leaves around the measured rear opening
    const half = rWb.v / 2 + 85;
    const D = opts.curvedRoof ? { ...REAR_DOORS, hingeX: half, leftWidth: half, rightWidth: half, z1: rH.v + 49 } : REAR_DOORS;
    if (!opts.doors.rearOpen) {
      // Closed rear doors: a pull-out cannot leave the van at the back
      s.push({ ...box("door-rear-closed", tr("Hecktüren (geschlossen)"), "body", "rear", { x: -D.hingeX, y: D.hingeY - D.thickness / 2 - 20, z: D.z0 }, { x: D.hingeX, y: -20, z: D.z1 }, "GESCHAETZT", 20), doorLeaf: "rear" });
    } else {
      // Opened leaves (estimated angle): they stand beside the opening behind the van
      const a = (D.openDeg * Math.PI) / 180;
      for (const side of [-1, 1] as const) {
        const width = side < 0 ? D.leftWidth : D.rightWidth;
        // closed direction from the hinge toward the centre, rotated outward/backward by the opening angle
        const dir = new Vector3(-side * Math.cos(a), -Math.sin(a), 0);
        const n = new Vector3(-dir.y, dir.x, 0);
        const o = new Vector3(side * D.hingeX, D.hingeY, D.z0).addScaledVector(n, -D.thickness / 2);
        s.push({ ...basisBox(side < 0 ? "door-rear-left-open" : "door-rear-right-open", side < 0 ? tr("Hecktür links (geöffnet)") : tr("Hecktür rechts (geöffnet)"), "rear", { x: o.x, y: o.y, z: o.z }, dir, n, new Vector3(0, 0, 1), { x: width, y: D.thickness, z: D.z1 - D.z0 }, "GESCHAETZT", 50), doorLeaf: "rear" });
      }
    }
  }
  s.push(box("opening-rear", tr("Hecköffnung (Möbel dürfen nicht über Y=0 hinausragen)"), "opening", "rear", { x: -rWb.v / 2, y: -400, z: 0 }, { x: rWb.v / 2, y: 0, z: rH.v }, worstStatus(rWb.s, rWt.s, rH.s), 0));

  // Verbleibende Struktur nach entfernter Trennwand: B-Säule links (rechts ist sie Teil des Türrahmens)
  s.push(box("b-pillar-left", tr("B-Säule links (verbleibend)"), "body", "wallLeft", { x: -hw, y: L.v - 20, z: 0 }, { x: -hw + 70, y: L.v - 20 + bP.v, z: H.v }, bP.s, bP.tol));

  // Kabine: Wände, Sitze, Armaturentafel (alles GESCHÄTZT)
  s.push(box("cab-wall-left", tr("Kabine Seitenwand links"), "body", "cab", { x: -hw - SHELL, y: L.v, z: 0 }, { x: -hw, y: cabEnd, z: H.v }, "GESCHAETZT", 50));
  s.push(box("cab-wall-right", tr("Kabine Seitenwand rechts"), "body", "cab", { x: hw, y: L.v, z: 0 }, { x: hw + SHELL, y: cabEnd, z: H.v }, "GESCHAETZT", 50));
  const seatY = L.v + seatOff.v;
  const seatStatus = worstStatus(seatOff.s, seatW.s, seatH.s);
  const seatTol = Math.max(seatOff.tol, seatW.tol, seatH.tol);
  const seatX = Math.min(hw - 60, 420);
  s.push(box("seat-driver", tr("Fahrersitz (Lehne, hinterste Stellung)"), "seat", "cab", { x: -seatX - seatW.v / 2, y: seatY, z: 0 }, { x: -seatX + seatW.v / 2, y: seatY + 650, z: seatH.v }, seatStatus, seatTol));
  // Double passenger bench: from the right wall inwards
  const benchX1 = hw - 40;
  const benchX0 = Math.max(-seatX + seatW.v / 2 + 40, benchX1 - benchW.v);
  s.push(box("seat-passenger", tr("Doppel-Beifahrersitzbank (Lehne)"), "seat", "cab", { x: benchX0, y: seatY, z: 0 }, { x: benchX1, y: seatY + 650, z: seatH.v }, worstStatus(seatStatus, benchW.s), Math.max(seatTol, benchW.tol)));
  s.push(box("dashboard", tr("Armaturentafel (Lage aus Smart-Cargo-Länge abgeleitet)"), "body", "cab", { x: -hw, y: Lsc.v, z: 350 }, { x: hw, y: cabEnd, z: 950 }, worstStatus(Lsc.s, "GESCHAETZT"), 100));

  // Ausbauschichten (vereinfachte Aufbauannahme: konstante Stärke an ebenen Ersatzflächen)
  const floorT = layerThickness(layers, "floor");
  const wallT = layerThickness(layers, "wall");
  const ceilT = layerThickness(layers, "ceiling");
  const archT = layerThickness(layers, "wheelarch");
  // Bodenfläche wie zugeschnitten: Radkästen ausgespart, zwischen den Heckpfosten bis zur Ladekante
  // Contour model: floor boards end at the lowest wall bulge instead of the maximum width
  const floorHw = contour ? Math.min(hw, ...[contour.left, contour.rightOpen].map((g) => liningBands(contour, g, rDepth.v, L.v - 20, 0, Math.max(50, floorT), 1000).reduce((m, b) => Math.min(m, b.x), hw))) : hw;
  const floorRects = floorOutline({ hw: floorHw, L: L.v, rDepth: rDepth.v, rearHalf: rWb.v / 2, archHalf: Wa.v / 2, ay0, ay1 });
  let z = 0;
  for (const l of layers.filter((x) => x.enabled && x.zone === "floor")) {
    const bt = l.battens && l.thickness > 0 ? l.battens : null;
    floorRects.forEach((r, i) => {
      const id = i === 0 ? `layer-${l.id}` : `layer-${l.id}-${r.key}`;
      const label = tr("Schicht: {0}{1}", tr(l.label), i === 0 ? "" : ` (${r.label})`);
      // Mit Lattung: ein unsichtbarer Hüllquader für Kollision/Auflage, gezeichnet werden Latten + Dämmung
      s.push({ ...box(id, label, "layer", "layers", { x: r.x0, y: r.y0, z }, { x: r.x1, y: r.y1, z: z + l.thickness }, "ABGELEITET", 0), layerId: l.id, support: true, ...(bt ? { proxy: true } : {}) });
      if (!bt) return;
      const along: "x" | "y" = (l.direction ?? "cross") === "cross" ? "x" : "y";
      const lay = battenLayout(along === "x" ? r.y0 : r.x0, along === "x" ? r.y1 : r.x1, bt.width, bt.spacing);
      const rect = (a0: number, a1: number) => (along === "x" ? { x0: r.x0, x1: r.x1, y0: a0, y1: a1 } : { x0: a0, x1: a1, y0: r.y0, y1: r.y1 });
      lay.battens.forEach(([a0, a1], k) => {
        const q = rect(a0, a1);
        s.push({ ...box(`${id}-latte-${k}`, tr("Latte {0} × {1} mm: {2}", fmtMm(q.x1 - q.x0), fmtMm(q.y1 - q.y0), tr(l.label)), "layer", "layers", { x: q.x0, y: q.y0, z }, { x: q.x1, y: q.y1, z: z + l.thickness }, "ABGELEITET", 0, false), layerId: l.id, layerPart: "batten", grain: along === "x" ? 0 : 1 });
      });
      lay.gaps.forEach(([a0, a1], k) => {
        const q = rect(a0, a1);
        s.push({ ...box(`${id}-fuell-${k}`, tr("Dämmung zwischen Latten: {0}", tr(l.label)), "layer", "layers", { x: q.x0, y: q.y0, z }, { x: q.x1, y: q.y1, z: z + l.thickness }, "ABGELEITET", 0, false), layerId: l.id, layerPart: "infill" });
      });
    });
    z += l.thickness;
  }
  let w = 0;
  for (const l of layers.filter((x) => x.enabled && x.zone === "wall")) {
    const t = l.thickness;
    // Zwei Materialien: unterhalb/oberhalb der Trennhöhe getrennte Platten
    const split = l.upperMaterialId ? Math.max(floorT, Math.min(zTaper, floorT + (l.splitHeight ?? 750))) : null;
    const wallPanel = (key: string, label: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
      if (y1 - y0 < 1 || z1 - z0 < 1) return;
      if (split !== null && split > z0 + 1 && split < z1 - 1) {
        s.push({ ...box(`layer-${l.id}-${key}`, `${label} unten: ${l.label}`, "layer", "layers", { x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: split }, "ABGELEITET", 0), layerId: l.id });
        s.push({ ...box(`layer-${l.id}-up-${key}`, `${label} oben: ${l.label}`, "layer", "layers", { x: x0, y: y0, z: split }, { x: x1, y: y1, z: z1 }, "ABGELEITET", 0), layerId: l.id, layerUpper: true });
      } else s.push({ ...box(`layer-${l.id}-${key}`, `${label}: ${l.label}`, "layer", "layers", { x: x0, y: y0, z: z0 }, { x: x1, y: y1, z: z1 }, "ABGELEITET", 0), layerId: l.id, ...(split !== null && z0 >= split - 1 ? { layerUpper: true } : {}) });
    };
    if (contour) {
      // Contour model: panels rest on the innermost points of each wall section, banded by height
      const top = (minCeiling(contour, -hw, hw, rDepth.v, L.v) ?? H.v) - 1;
      const banded = (key: string, label: string, side: -1 | 1, grid: (number | null)[][], y0: number, y1: number, z0: number) => {
        liningBands(contour, grid, y0, y1, z0, top).forEach((b, k) => {
          const xi = b.x - w;
          wallPanel(`${key}-b${k}`, label, side < 0 ? -xi : xi - t, side < 0 ? -xi + t : xi, y0, y1, b.z0, b.z1);
        });
      };
      banded("L", tr("Schicht links"), -1, contour.left, rDepth.v, L.v - 20, floorT);
      banded("R", tr("Schicht rechts"), 1, contour.rightOpen, rDepth.v, Math.max(rDepth.v, d0), floorT);
      banded("top-R", tr("Schicht rechts über Schiebetür"), 1, contour.rightOpen, Math.max(rDepth.v, d0), d1, dH.v);
      if (d1 < L.v - 20) banded("front-R", tr("Schicht rechts vor Schiebetür"), 1, contour.rightOpen, d1, L.v - 20, floorT);
      w += t;
      continue;
    }
    wallPanel("L", tr("Schicht links"), -hw + w, -hw + w + t, rDepth.v, L.v - 20, floorT, zTaper);
    // rechts: hinter der Schiebetür, über der Türöffnung und davor
    wallPanel("R", tr("Schicht rechts"), hw - w - t, hw - w, rDepth.v, Math.max(rDepth.v, d0), floorT, zTaper);
    if (dH.v < zTaper) wallPanel("top-R", tr("Schicht rechts über Schiebetür"), hw - w - t, hw - w, Math.max(rDepth.v, d0), d1, dH.v, zTaper);
    if (d1 < L.v - 20) wallPanel("front-R", tr("Schicht rechts vor Schiebetür"), hw - w - t, hw - w, d1, L.v - 20, floorT, zTaper);
    // Dacheinzug (Schräge zwischen Wand und Decke) ebenfalls verkleiden
    if (slope > 1) {
      const upper = split !== null ? { layerUpper: true } : {};
      const nR = new Vector3(rise, 0, inset).divideScalar(slope);
      const dR = new Vector3(-inset, 0, rise).divideScalar(slope);
      const oR = new Vector3(hw, rDepth.v, zTaper).addScaledVector(nR, -(w + t));
      s.push({ ...basisBox(`layer-${l.id}-taper-R`, tr("Schicht rechts Dacheinzug: {0}", tr(l.label)), "layers", { x: oR.x, y: oR.y, z: oR.z }, nR, new Vector3(0, 1, 0), dR, { x: t, y: L.v - 20 - rDepth.v, z: slope }, "ABGELEITET", 0), kind: "layer", layerId: l.id, ...upper });
      const nL = new Vector3(-rise, 0, inset).divideScalar(slope);
      const dL = new Vector3(inset, 0, rise).divideScalar(slope);
      const oL = new Vector3(-hw, L.v - 20, zTaper).addScaledVector(nL, -(w + t));
      s.push({ ...basisBox(`layer-${l.id}-taper-L`, tr("Schicht links Dacheinzug: {0}", tr(l.label)), "layers", { x: oL.x, y: oL.y, z: oL.z }, nL, new Vector3(0, -1, 0), dL, { x: t, y: L.v - 20 - rDepth.v, z: slope }, "ABGELEITET", 0), kind: "layer", layerId: l.id, ...upper });
    }
    w += t;
  }
  // Free half-width at height z, wall lining included: here a ceiling lining ends
  const wallCache = new Map<number, number>();
  const wallAt = (zz: number): number => {
    const z = Math.round(zz / 5) * 5;
    let v = wallCache.get(z);
    if (v === undefined) wallCache.set(z, (v = freeHalfAt(z)));
    return v;
  };
  const freeHalfAt = (z: number): number => {
    if (!contour) return (z <= zTaper ? hw : hw - (inset * (z - zTaper)) / rise) - wallT * (z <= zTaper ? 1 : slope / rise);
    // Local posts (door frame edges) are notched out of the lining: they do not narrow the ceiling over its whole length
    const h = Math.max(0, Math.min(contour.heights.length - 1, Math.round((z - contour.heights[0]!) / (contour.heights[1]! - contour.heights[0]!))));
    const sides = [contour.left, contour.rightOpen].map((grid) => {
      const xs = contour.stations.flatMap((y, i) => (y >= rDepth.v && y <= L.v - 20 && grid[i]?.[h] != null ? [grid[i]![h]!] : [])).sort((p, q) => p - q);
      return xs.length ? xs[Math.floor(xs.length * 0.1)]! : hw;
    });
    return Math.min(...sides) - wallT;
  };
  const curvedLayers = layers.filter((x) => x.enabled && x.zone === "ceiling" && x.curved !== false && x.thickness > 0);
  const curvedT = curvedLayers.reduce((sum, l) => sum + l.thickness, 0);
  const curveHalf = liningHalfWidth(roof, curvedT, wallAt, contour ? Math.max(...contour.roofX) : hw);
  if (curvedT > 0 && curveHalf > 0) {
    const curve = roofCurve(roof, curveHalf);
    const y0 = rDepth.v;
    const y1 = L.v;
    // Collision and headroom: short straight strips under the whole build-up; the bent layers themselves are drawn and weighed
    s.push(...curveStrips("ceiling-envelope", tr("Deckenverkleidung"), "layer", "layers", roof, curveHalf, 0, curvedT, y0, y1, "ABGELEITET", 0).map((x) => ({ ...x, proxy: true })));
    let depth = 0;
    for (const l of curvedLayers) {
      const label = tr("Schicht: {0}", tr(l.label));
      const piece = (id: string, text: string, s0: number, s1: number, ya: number, yb: number, extra: Partial<VehicleSolid>) => s.push({ ...sweepSolid(id, text, sweepOn(curve, s0, s1, depth, l.thickness), ya, yb), layerId: l.id, ...extra });
      const bt = l.battens;
      if (!bt) piece(`layer-${l.id}`, label, 0, curve.length, y0, y1, {});
      else {
        const lengthwise = battenDirection(l) === "length";
        const lay = lengthwise ? battenLayout(0, curve.length, bt.width, bt.spacing) : battenLayout(y0, y1, bt.width, bt.spacing);
        const put = (id: string, text: string, [a, b]: [number, number], extra: Partial<VehicleSolid>) => (lengthwise ? piece(id, text, a, b, y0, y1, extra) : piece(id, text, 0, curve.length, a, b, extra));
        lay.battens.forEach((r, k) => put(`layer-${l.id}-latte-${k}`, tr("Dachlatte {0} mm breit: {1}", fmtMm(bt.width), tr(l.label)), r, { layerPart: "batten", grain: lengthwise ? 1 : 0 }));
        lay.gaps.forEach((r, k) => put(`layer-${l.id}-fuell-${k}`, tr("Dämmung zwischen Latten: {0}", tr(l.label)), r, { layerPart: "infill" }));
      }
      depth += l.thickness;
    }
  }
  // Flat ceiling (layers with curved = false).
  // Contour model: the ceiling lining hangs below the crossbows, as wide as the wall lining allows up there
  const ceilZ = contour ? (minCeiling(contour, -600, 600, rDepth.v, L.v) ?? H.v) : H.v;
  const ceilHalf = contour ? Math.min(...[contour.left, contour.rightOpen].map((g) => liningBands(contour, g, rDepth.v, L.v - 20, ceilZ - 60, ceilZ).reduce((m, b) => Math.min(m, b.x), hw))) - wallT : roofW.v / 2;
  let c = 0;
  const flatLayers = layers.filter((x) => x.enabled && x.zone === "ceiling" && x.curved === false);
  for (const l of flatLayers) {
    s.push({ ...box(`layer-${l.id}`, tr("Schicht: {0}", tr(l.label)), "layer", "layers", { x: -ceilHalf, y: rDepth.v, z: ceilZ - c - l.thickness }, { x: ceilHalf, y: L.v, z: ceilZ - c }, "ABGELEITET", 0), layerId: l.id });
    c += l.thickness;
  }
  if (archT > 0) {
    // Oberfläche = zuletzt aufgebrachte Radkastenschicht (bestimmt Material/Optik)
    const archLayer = layers.filter((x) => x.enabled && x.zone === "wheelarch").at(-1);
    const lid = archLayer ? { layerId: archLayer.id } : {};
    s.push({ ...box("layer-arch-L", tr("Radkastenverkleidung links"), "layer", "layers", { x: -Wa.v / 2, y: ay0 - archT, z: floorT }, { x: -Wa.v / 2 + archT, y: ay1 + archT, z: aH.v + archT }, archStatus, archTol), ...lid });
    s.push({ ...box("layer-arch-R", tr("Radkastenverkleidung rechts"), "layer", "layers", { x: Wa.v / 2 - archT, y: ay0 - archT, z: floorT }, { x: Wa.v / 2, y: ay1 + archT, z: aH.v + archT }, archStatus, archTol), ...lid });
  }

  const widthByHeight = contour ? [100, 250, 450, 600, 800, 1000].map((zz) => widthAtHeight(contour, zz, wallT, rDepth.v, L.v - 20)) : undefined;
  // Free height under the lining in the middle and at the edge; without a lining under the roof itself
  const flatRoof = !contour && roofEdgeZ === H.v;
  const flatZ = flatLayers.length ? ceilZ - c : Infinity;
  const under = (x: number) => Math.min(flatZ, curvedT > 0 ? roof(x) - curvedT : flatRoof ? H.v : roof(x));
  const edgeX = curvedT > 0 ? curveHalf : flatLayers.length ? ceilHalf : Math.max(0, Math.min(roofHalf, contour ? Math.max(...contour.roofX) : roofHalf));
  const usable: UsableSpace = {
    finishedFloorZ: floorT,
    floorBuildUp: floorT,
    wallBuildUp: wallT,
    ceilingBuildUp: ceilT,
    clearHeight: Math.round((under(0) - floorT) * 10) / 10,
    clearHeightEdge: Math.round((under(edgeX) - floorT) * 10) / 10,
    roofCavity: contour ? roofCavity(contour, rDepth.v, L.v, roof) : 0,
    clearWidthMax: contour ? Math.max(...widthByHeight!.map((r) => r.min ?? 0)) : W.v - 2 * wallT,
    clearWidthBetweenArches: Wa.v - 2 * archT,
    cargoLength: L.v,
    uncertainty: contour ? Math.max(contourTol, archTol) : Math.max(W.tol, H.tol, archTol),
    ...(widthByHeight ? { widthByHeight } : {}),
  };
  return { solids: s, usable, partitionY: L.v, dims: { W: W.v, Wa: Wa.v, H: H.v, L: L.v, roofW: Math.min(W.v, roofW.v), roofEdgeZ }, roof, bodyModel, ...(contour ? { contour } : {}) };
}

/** Default battens of a substructure: spruce, 40 mm wide, at most 400 mm apart (centre to centre). */
export const DEFAULT_BATTENS = { width: 40, spacing: 400, materialId: "spruce" } as const;

export type { Project };
