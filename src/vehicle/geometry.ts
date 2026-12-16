import { Matrix4, Vector3 } from "three";
import type { BuildLayer, Project, Vec3, VerificationStatus } from "../core/model";
import { need } from "./resolve";
import type { ResolvedMeasurement } from "./types";
import { worstStatus } from "./types";
import { tr } from "../core/i18n";

export type VehicleSolidKind = "body" | "wheelarch" | "seat" | "opening" | "layer";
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
  /** Nur Hüllquader für Kollision/Auflage (nicht zeichnen, nicht wiegen): z. B. Lattung, die einzeln gezeichnet wird */
  proxy?: boolean;
  /** Bodenlattung: Latte (Holz der Lattung) oder Füllung dazwischen (Material der Schicht) */
  layerPart?: "batten" | "infill";
  /** Maserrichtung (0 = X, 1 = Y), sonst aus der Verlegerichtung der Schicht */
  grain?: 0 | 1;
}

export interface UsableSpace {
  finishedFloorZ: number;
  clearHeight: number;
  clearWidthMax: number;
  clearWidthBetweenArches: number;
  cargoLength: number;
  floorBuildUp: number;
  wallBuildUp: number;
  ceilingBuildUp: number;
  /** Einfluss der unsicheren Geometrie auf die Breite/Höhe (±mm) */
  uncertainty: number;
}

export interface VehicleGeometry {
  solids: VehicleSolid[];
  usable: UsableSpace;
  /** Trennwandebene (entfernt) */
  partitionY: number;
  /** roofW = lichte Breite am Dach (zwischen den Dacheinzügen) */
  dims: { W: number; Wa: number; H: number; L: number; roofW?: number };
}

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

export function buildVehicleGeometry(ms: Map<string, ResolvedMeasurement>, layers: BuildLayer[]): VehicleGeometry {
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
  const aLen = need(ms, "arch.length");
  const aH = need(ms, "arch.height");
  const aC = need(ms, "arch.centerY");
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

  // Dach
  s.push(box("roof", tr("Dach (Innenhöhe max.)"), "body", "roof", { x: -hw - SHELL, y: -SHELL, z: H.v }, { x: hw + SHELL, y: cabEnd, z: H.v + SHELL }, H.s, H.tol));

  // Linke Wand (geschlossen) bis Beginn Dacheinzug, durchgehend bis zur Kabine (keine Trennwand)
  const wallStatus = worstStatus(W.s, "ABGELEITET");
  s.push(box("wall-left", tr("Seitenwand links"), "body", "wallLeft", { x: -hw - SHELL, y: 0, z: 0 }, { x: -hw, y: L.v, z: zTaper }, wallStatus, 30));

  // Rechte Wand mit Schiebetüröffnung
  const d1 = Math.min(dFront.v, L.v);
  const d0 = Math.max(0, d1 - dW.v);
  const doorStatus = worstStatus(dW.s, dFront.s);
  const doorTol = Math.max(dW.tol, dFront.tol);
  if (d0 > 0) s.push(box("wall-right-rear", tr("Seitenwand rechts (hinter Schiebetür)"), "body", "wallRight", { x: hw, y: 0, z: 0 }, { x: hw + SHELL, y: d0, z: zTaper }, worstStatus(wallStatus, doorStatus), doorTol));
  if (dH.v < zTaper) s.push(box("wall-right-top", tr("Seitenwand rechts (über Schiebetür)"), "body", "wallRight", { x: hw, y: d0, z: dH.v }, { x: hw + SHELL, y: d1, z: zTaper }, worstStatus(wallStatus, dH.s, doorStatus), doorTol));
  if (d1 < L.v) s.push(box("wall-right-front", tr("Seitenwand rechts (vor Schiebetür)"), "body", "wallRight", { x: hw, y: d1, z: 0 }, { x: hw + SHELL, y: L.v, z: zTaper }, worstStatus(wallStatus, doorStatus), doorTol));

  // Freihaltezone Schiebetür (Einstieg)
  s.push(box("opening-side", tr("Freihaltezone Schiebetür rechts"), "opening", "wallRight", { x: hw - 300, y: d0, z: 0 }, { x: hw, y: d1, z: dH.v }, doorStatus, doorTol));

  // Dacheinzug (schräge Wandabschnitte) beidseitig
  const inset = Math.max(0, (W.v - roofW.v) / 2);
  const rise = H.v - zTaper;
  const slope = Math.hypot(inset, rise);
  if (slope > 1) {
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
  // Doppel-Beifahrersitzbank (Fahrzeug des Nutzers): von der rechten Wand nach innen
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
  const floorRects = floorOutline({ hw, L: L.v, rDepth: rDepth.v, rearHalf: rWb.v / 2, archHalf: Wa.v / 2, ay0, ay1 });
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
  let c = 0;
  for (const l of layers.filter((x) => x.enabled && x.zone === "ceiling")) {
    s.push({ ...box(`layer-${l.id}`, tr("Schicht: {0}", tr(l.label)), "layer", "layers", { x: -roofW.v / 2, y: rDepth.v, z: H.v - c - l.thickness }, { x: roofW.v / 2, y: L.v, z: H.v - c }, "ABGELEITET", 0), layerId: l.id });
    c += l.thickness;
  }
  if (archT > 0) {
    // Oberfläche = zuletzt aufgebrachte Radkastenschicht (bestimmt Material/Optik)
    const archLayer = layers.filter((x) => x.enabled && x.zone === "wheelarch").at(-1);
    const lid = archLayer ? { layerId: archLayer.id } : {};
    s.push({ ...box("layer-arch-L", tr("Radkastenverkleidung links"), "layer", "layers", { x: -Wa.v / 2, y: ay0 - archT, z: floorT }, { x: -Wa.v / 2 + archT, y: ay1 + archT, z: aH.v + archT }, archStatus, archTol), ...lid });
    s.push({ ...box("layer-arch-R", tr("Radkastenverkleidung rechts"), "layer", "layers", { x: Wa.v / 2 - archT, y: ay0 - archT, z: floorT }, { x: Wa.v / 2, y: ay1 + archT, z: aH.v + archT }, archStatus, archTol), ...lid });
  }

  const usable: UsableSpace = {
    finishedFloorZ: floorT,
    floorBuildUp: floorT,
    wallBuildUp: wallT,
    ceilingBuildUp: ceilT,
    clearHeight: H.v - floorT - ceilT,
    clearWidthMax: W.v - 2 * wallT,
    clearWidthBetweenArches: Wa.v - 2 * archT,
    cargoLength: L.v,
    uncertainty: Math.max(W.tol, H.tol, archTol),
  };
  return { solids: s, usable, partitionY: L.v, dims: { W: W.v, Wa: Wa.v, H: H.v, L: L.v, roofW: Math.min(W.v, roofW.v) } };
}

/** Standard-Lattung der Bodenunterkonstruktion: Fichte 40 mm breit, Achsabstand höchstens 400 mm. */
export const DEFAULT_BATTENS = { width: 40, spacing: 400, materialId: "spruce" } as const;

export function defaultLayers(): BuildLayer[] {
  return [
    { id: "ins-wall", label: tr("Dämmung Wand"), zone: "wall", thickness: 19, materialId: "felt", enabled: false, visible: true },
    { id: "lining-wall", label: tr("Wandverkleidung"), zone: "wall", thickness: 4, materialId: "poplar", enabled: false, visible: true },
    { id: "subfloor", label: tr("Unterkonstruktion: Latten 20 × 40 mm + Armaflex dazwischen"), zone: "floor", thickness: 20, materialId: "armaflex", battens: { ...DEFAULT_BATTENS }, enabled: false, visible: true },
    { id: "floorboard", label: tr("Bodenplatte"), zone: "floor", thickness: 12, materialId: "poplar", enabled: false, visible: true },
    { id: "vinyl", label: tr("Vinylboden"), zone: "floor", thickness: 3, materialId: "vinyl", enabled: false, visible: true },
    { id: "ceiling", label: tr("Deckenverkleidung inkl. Dämmung"), zone: "ceiling", thickness: 25, materialId: "poplar", enabled: false, visible: true },
    { id: "arch-lining", label: tr("Radkastenverkleidung"), zone: "wheelarch", thickness: 10, materialId: "felt", enabled: false, visible: true },
  ];
}

export type { Project };
