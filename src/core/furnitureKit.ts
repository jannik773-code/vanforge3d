import type { Axis, GroupNode, Joint, LivingMode, Material, PanelCut, PartCategory, PartNode, SceneNode, Vec3 } from "./model";
import type { VehicleGeometry } from "../vehicle/geometry";
import { flapJoint } from "./flapJoint";
import { findProduct, productName } from "./products";
import { numberLocale, tr } from "./i18n";

/*
 * Parametric furniture kit ("Werkbank"): complete furniture types whose parts are derived from a few exact
 * parameters. Changing a parameter regenerates every part, slat, brace and cut size. All lengths in mm.
 *
 * Local system of every kit type (same as the cabinet generator): origin = front left bottom corner,
 * X = width, Y = depth (front at Y = 0, the back at Y = depth), Z = height. Pull-outs and drawers open towards −Y.
 * Generated nodes get stable ids (group id + role) so selection, fasteners and part numbers survive a regeneration.
 */

export type FurnitureType = "slatBed" | "wheelArchCabinet" | "coolerPullout" | "storageBench" | "rearKitchen" | "campBox";

export const FURNITURE_TYPES: readonly FurnitureType[] = ["slatBed", "storageBench", "wheelArchCabinet", "coolerPullout", "rearKitchen", "campBox"];

/** Stored on a group node (`GroupNode.furniture`). Missing values fall back to the type's defaults. */
export interface FurnitureParams {
  kind: "furniture";
  type: FurnitureType;
  values: Record<string, number>;
  /** Carcass / frame material */
  materialId: string;
  /** Slats, fronts or lids; missing = materialId */
  accentMaterialId?: string;
  /** Bought part placed in the furniture (e.g. the cooler of the cooler pull-out) */
  productId?: string;
}

export interface ParamSpec {
  key: string;
  label: string;
  /** Section heading in the workbench */
  group: string;
  def: number;
  min: number;
  max: number;
  step?: number;
  /** "mm" (default), "Stk", "°", "kg/m²", "L/…" */
  unit?: string;
  /** toggle = 0/1 checkbox */
  kind?: "number" | "toggle";
  hint?: string;
}

export interface KitIssue {
  level: "error" | "warning" | "info";
  message: string;
}

export interface KitMetric {
  key: string;
  label: string;
  value: number;
  unit: string;
  digits?: number;
  /** ok / warn colouring in the workbench */
  state?: "ok" | "warn";
  hint?: string;
}

export type KitView = "top" | "front" | "side";

/**
 * Dimension line in view coordinates: top u = X, v = Y; front u = X, v = Z; side u = Y, v = Z.
 * off = distance of the dimension line from the measured edge (mm, sign = side). state limits it to one state.
 */
export interface DimLine {
  view: KitView;
  a: [number, number];
  b: [number, number];
  off: number;
  label?: string;
  state?: "open" | "closed";
}

export interface KitResult {
  children: SceneNode[];
  issues: KitIssue[];
  metrics: KitMetric[];
  dims: DimLine[];
  /** Outer size in the closed state */
  envelope: Vec3;
}

export interface KitContext {
  /** Project materials (densities for the wood weight, E modulus by material kind) */
  materials?: readonly Material[];
  /** Clear height finished floor → ceiling (vehicle), for headroom values */
  clearHeight?: number;
}

interface TypeDef {
  type: FurnitureType;
  label: string;
  /** Default node name (German, stays in the project file) */
  name: string;
  description: string;
  params: ParamSpec[];
  materialId: string;
  accentMaterialId?: string;
  productId?: string;
  build: (k: Kit, v: Values, p: FurnitureParams, ctx: KitContext) => Vec3;
}

type Values = Record<string, number>;
type V3 = [number, number, number];

const r1 = (v: number) => Math.round(v * 10) / 10;
const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });

/** Collects the generated nodes of one furniture group. */
class Kit {
  children: SceneNode[] = [];
  issues: KitIssue[] = [];
  metrics: KitMetric[] = [];
  dims: DimLine[] = [];
  constructor(
    readonly gid: string,
    private readonly partNo: (stableId: string) => string,
  ) {}

  part(
    parentId: string,
    role: string,
    name: string,
    min: V3,
    size: V3,
    materialId: string,
    o: { category?: PartCategory; axis?: Axis; productId?: string; isHandle?: boolean; modeOnly?: LivingMode; cut?: PanelCut; edges?: boolean } = {},
  ): PartNode | null {
    const [sx, sy, sz] = size.map(r1) as V3;
    if (sx <= 0 || sy <= 0 || sz <= 0) return null;
    const axis: Axis = o.axis ?? (sz <= sx && sz <= sy ? "z" : sx <= sy ? "x" : "y");
    const id = `${parentId}:${role}`;
    const n: PartNode = {
      id,
      type: "part",
      name,
      parentId,
      role,
      partNo: this.partNo(id),
      category: o.category ?? (o.productId ? "solid" : "panel"),
      transform: { position: { x: r1(min[0]), y: r1(min[1]), z: r1(min[2]) }, rotation: { x: 0, y: 0, z: 0 } },
      size: { x: sx, y: sy, z: sz },
      thicknessAxis: axis,
      materialId,
      grain: "length",
      edges: o.edges ? { front: true, back: false, left: false, right: false } : { front: false, back: false, left: false, right: false },
      visible: true,
      locked: false,
      ...(o.productId ? { productId: o.productId } : {}),
      ...(o.isHandle ? { isHandle: true } : {}),
      ...(o.modeOnly ? { modeOnly: o.modeOnly } : {}),
      ...(o.cut ? { cut: o.cut } : {}),
    };
    this.children.push(n);
    return n;
  }

  group(parentId: string, role: string, name: string, joint?: Joint): GroupNode {
    const g: GroupNode = {
      id: `${parentId}:${role}`,
      type: "group",
      name,
      parentId,
      role,
      transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      visible: true,
      locked: false,
      ...(joint ? { joint } : {}),
    };
    this.children.push(g);
    return g;
  }

  issue(level: KitIssue["level"], message: string) {
    this.issues.push({ level, message });
  }

  metric(key: string, label: string, value: number, unit: string, o: Partial<Pick<KitMetric, "digits" | "state" | "hint">> = {}) {
    this.metrics.push({ key, label, value, unit, ...o });
  }

  dim(view: KitView, a: [number, number], b: [number, number], off: number, o: { label?: string; state?: "open" | "closed" } = {}) {
    this.dims.push({ view, a, b, off, ...o });
  }

  /**
   * Drawer box on full-extension slides: opening x0..x1 (clear), z0..z1, depth from the front plane y = 0.
   * overlay = how far the front covers the carcass left/right of the opening (half a divider between two columns).
   */
  drawer(
    parentId: string,
    role: string,
    name: string,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    depth: number,
    ext: number,
    front: { mat: string; box: string; t: number },
    slide: "side" | "heavy" = "side",
    overlay: [number, number] = [13, 13],
  ): GroupNode {
    const sh = slide === "heavy" ? 70 : 45;
    const rc = slide === "heavy" ? 15 : 12.5;
    this.part(parentId, `${role}-slide-l`, `${slide === "heavy" ? "Schwerlastauszug" : "Vollauszug"} links – ${name}`, [x0, front.t + 5, z0 + 12], [rc, depth - front.t - 10, Math.min(sh, z1 - z0 - 20)], "steel", { category: "hardware", axis: "x" });
    this.part(parentId, `${role}-slide-r`, `${slide === "heavy" ? "Schwerlastauszug" : "Vollauszug"} rechts – ${name}`, [x1 - rc, front.t + 5, z0 + 12], [rc, depth - front.t - 10, Math.min(sh, z1 - z0 - 20)], "steel", { category: "hardware", axis: "x" });
    const g = this.group(parentId, role, name, { type: "prismatic", axis: { x: 0, y: -1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: ext, value: 0, label: "Auszug" });
    this.part(g.id, "front", `Front ${name}`, [x0 - overlay[0], -front.t, z0 + 2], [x1 - x0 + overlay[0] + overlay[1], front.t, z1 - z0 - 4], front.mat, { axis: "y", edges: true });
    const bx0 = x0 + rc;
    const bx1 = x1 - rc;
    const bd = depth - front.t - 10;
    const bh = Math.max(40, z1 - z0 - 40);
    const bt = 12;
    this.part(g.id, "box-left", `Zarge links ${name}`, [bx0, 0, z0 + 10], [bt, bd, bh], front.box, { axis: "x" });
    this.part(g.id, "box-right", `Zarge rechts ${name}`, [bx1 - bt, 0, z0 + 10], [bt, bd, bh], front.box, { axis: "x" });
    this.part(g.id, "box-back", `Hinterstück ${name}`, [bx0 + bt, bd - bt, z0 + 10], [bx1 - bx0 - 2 * bt, bt, bh], front.box, { axis: "y" });
    this.part(g.id, "box-bottom", `Boden ${name}`, [bx0 + bt, 0, z0 + 10], [bx1 - bx0 - 2 * bt, bd - bt, 9], front.box, { axis: "z" });
    const gw = Math.min(140, (x1 - x0) * 0.4);
    this.part(g.id, "handle", `Griff ${name}`, [(x0 + x1) / 2 - gw / 2, -front.t - 12, z1 - 45], [gw, 12, 14], "alu", { category: "hardware", isHandle: true, axis: "z" });
    return g;
  }

  result(envelope: Vec3): KitResult {
    return { children: this.children, issues: this.issues, metrics: this.metrics, dims: this.dims, envelope };
  }
}

/* ---------- Material properties for the slat check ---------- */

/** Bending modulus E (N/mm²) along the grain by wood; rough values for solid wood and plywood. */
const E_MODULUS: Record<string, number> = { birch: 9500, beech: 14000, spruce: 11000, pine: 10000, oak: 11500, poplar: 6500, ash: 13000 };

export function bendingModulus(materialId: string): number {
  const key = Object.keys(E_MODULUS).find((k) => materialId.startsWith(k));
  return key ? E_MODULUS[key]! : 8000;
}

/** Mid-span deflection of a simply supported beam under a uniform line load w (N/mm), span L, section b × h (mm). */
export function slatDeflection(w: number, L: number, E: number, b: number, h: number): number {
  const I = (b * h ** 3) / 12;
  return (5 * w * L ** 4) / (384 * E * I);
}

/** Largest span with deflection ≤ L / limit. */
export function maxSpan(w: number, E: number, b: number, h: number, limit: number): number {
  const I = (b * h ** 3) / 12;
  return Math.cbrt((384 * E * I) / (5 * w * limit));
}

/** Slat height needed for span L at deflection ≤ L / limit. */
export function requiredSlatHeight(w: number, L: number, E: number, b: number, limit: number): number {
  const I = (5 * w * L ** 3 * limit) / (384 * E);
  return Math.cbrt((12 * I) / b);
}

/** kg/m² → N/mm² */
const areaLoad = (kgPerM2: number) => (kgPerM2 * 9.81) / 1e6;

/* ---------- Type definitions ---------- */

const G_SIZE = tr("Außenmaße");
const G_BUILD = tr("Konstruktion");
const G_BED = tr("Lattenrost");
const G_CHECK = tr("Prüfung");

const slatBed: TypeDef = {
  type: "slatBed",
  label: tr("Ausziehbares Lattenrostbett"),
  name: "Lattenrostbett (Kammauszug)",
  description: tr("Kamm-Auszug: feste und bewegliche Latten greifen ineinander. Tagsüber Sitzbank, nachts nach vorne ausgezogen zum Bett. Querholme, Stützfüße und Lattenstärke werden aus Last und Spannweite berechnet."),
  materialId: "poplar",
  accentMaterialId: "birch",
  params: [
    { key: "width", label: tr("Bettbreite (quer)"), group: G_SIZE, def: 1560, min: 600, max: 2000, hint: tr("Breite der Liegefläche über die Latten gemessen") },
    { key: "depth", label: tr("Tiefe eingefahren (Sitzbank)"), group: G_SIZE, def: 1100, min: 300, max: 2200 },
    { key: "length", label: tr("Liegelänge ausgezogen"), group: G_SIZE, def: 1900, min: 300, max: 2400, hint: tr("Körpergröße + ca. 10 cm; gleich der Tiefe = festes Bett ohne Auszug") },
    { key: "height", label: tr("Lattenrosthöhe ab Boden"), group: G_SIZE, def: 400, min: 150, max: 900 },
    { key: "frameWidth", label: tr("Unterbau-Breite"), group: G_BUILD, def: 1180, min: 300, max: 2000, hint: tr("Abstand der Seitenwände, z. B. lichte Breite zwischen den Radkästen") },
    { key: "board", label: tr("Plattenstärke Unterbau"), group: G_BUILD, def: 15, min: 6, max: 40 },
    { key: "beamWidth", label: tr("Querholm Breite"), group: G_BUILD, def: 40, min: 20, max: 120 },
    { key: "beamHeight", label: tr("Querholm Höhe"), group: G_BUILD, def: 40, min: 20, max: 120 },
    { key: "backWall", label: tr("Rückwand Unterbau"), group: G_BUILD, def: 1, min: 0, max: 1, kind: "toggle", hint: tr("aus, wenn unter dem Bett eine Heckküche zur Hecktür öffnet") },
    { key: "wallLedges", label: tr("Auflageleisten an den Wänden"), group: G_BUILD, def: 1, min: 0, max: 1, kind: "toggle", hint: tr("tragen die Querholme außen, wenn das Bett breiter als der Unterbau ist") },
    { key: "slatWidth", label: tr("Lattenbreite"), group: G_BED, def: 69, min: 20, max: 200 },
    { key: "slatThickness", label: tr("Lattenstärke"), group: G_BED, def: 22, min: 8, max: 60 },
    { key: "slatGap", label: tr("Luft zwischen den Latten"), group: G_BED, def: 2, min: 0.5, max: 100, step: 0.5, hint: tr("Kammauszug: so wenig wie möglich, damit nichts klemmt (2–3 mm)") },
    { key: "mattress", label: tr("Matratzenstärke"), group: G_BED, def: 100, min: 0, max: 250, hint: tr("0 = ohne Matratze") },
    { key: "load", label: tr("Bemessungslast"), group: G_CHECK, def: 200, min: 50, max: 600, unit: "kg/m²", step: 10, hint: tr("Richtwert: zwei Erwachsene ca. 150–200 kg/m², mit Hund auf dem Bett 250") },
    { key: "deflection", label: tr("Durchbiegung max. L/…"), group: G_CHECK, def: 200, min: 50, max: 500, unit: "", step: 10, hint: tr("200 = 1 m Spannweite darf 5 mm nachgeben") },
    { key: "minOverlap", label: tr("Mindest-Auflage Auszug"), group: G_CHECK, def: 150, min: 40, max: 600, hint: tr("so weit liegen die Auszuglatten ausgezogen noch auf dem Unterbau") },
  ],
  build: (k, v, p, ctx) => {
    const W = v.width!;
    const D = v.depth!;
    const H = v.height!;
    const t = v.board!;
    const bw = v.beamWidth!;
    const bh = v.beamHeight!;
    const sw = v.slatWidth!;
    const st = v.slatThickness!;
    const c = v.slatGap!;
    const m = v.mattress!;
    const lim = v.deflection!;
    const FW = Math.min(v.frameWidth!, W);
    const ext = Math.max(0, v.length! - D);
    const frame = p.materialId;
    const slatMat = p.accentMaterialId ?? p.materialId;
    const E = bendingModulus(slatMat);
    const q = areaLoad(v.load!);
    const gid = k.gid;

    if (v.length! < D) k.issue("warning", tr("Liegelänge kleiner als die Tiefe – das Bett hat keinen Auszug (festes Bett mit {0} mm).", fmt(D)));
    const zSlat = H - st;
    const zBeam = zSlat - bh;
    if (zBeam < 60) k.issue("error", tr("Lattenrosthöhe zu gering für Latten und Querholme (mindestens {0} mm).", fmt(st + bh + 60)));

    // Slats across the width, alternating fixed (even) and pull-out (odd) in the comb
    const pitch = sw + c;
    const n = Math.max(1, Math.floor((W + c) / pitch));
    const used = n * sw + (n - 1) * c;
    const xs = (i: number) => (W - used) / 2 + i * pitch;
    const comb = ext > 0;
    const fb = comb ? bw + 5 : 0; // the pull-out's front rail sits in front of the fixed frame when closed

    // Fixed cross beams: as many as the slat span needs (deflection ≤ L/limit), slats carry one pitch each
    const w1 = q * pitch;
    const spanMax = maxSpan(w1, E, sw, st, lim);
    const yR = D - bw;
    const run = Math.max(0, yR - fb);
    const nb = Math.max(2, Math.ceil(run / spanMax) + 1);
    const span = run / (nb - 1);
    for (let i = 0; i < nb; i++) {
      const y = fb + i * span;
      const label = i === 0 ? "vorne" : i === nb - 1 ? "hinten" : `Mitte ${i}`;
      k.part(gid, `beam-${i}`, `Querholm ${label}`, [0, y, zBeam], [W, bw, bh], frame, { axis: "z" });
    }
    // Frame: two side walls and a back wall carry the beams
    const xL = (W - FW) / 2;
    const xRr = (W + FW) / 2 - t;
    k.part(gid, "side-left", "Seitenwand links Unterbau", [xL, fb, 0], [t, D - fb, zBeam], frame, { axis: "x", edges: true });
    k.part(gid, "side-right", "Seitenwand rechts Unterbau", [xRr, fb, 0], [t, D - fb, zBeam], frame, { axis: "x", edges: true });
    if (v.backWall) k.part(gid, "back", "Rückwand Unterbau", [xL + t, D - t, 0], [FW - 2 * t, t, zBeam], frame, { axis: "y" });
    const overhang = xL;
    if (overhang > 1) {
      if (v.wallLedges) {
        // 40 × 24 mm batten screwed to the wall; flat so it clears the wheel arch below
        for (const [role, x, lbl] of [["ledge-left", 0, "links"], ["ledge-right", W - 40, "rechts"]] as const)
          k.part(gid, role, `Auflageleiste Wand ${lbl}`, [x, fb, zBeam - 24], [40, D - fb, 24], frame, { axis: "z" });
      } else if (overhang > 200) {
        k.issue("warning", tr("Querholme kragen {0} mm über den Unterbau aus – Auflageleisten an den Wänden einschalten oder den Unterbau verbreitern.", fmt(overhang)));
      }
    }
    for (let i = 0; i < n; i += comb ? 2 : 1) k.part(gid, `slat-${i}`, `Latte fest ${comb ? i / 2 + 1 : i + 1}`, [xs(i), 0, zSlat], [sw, D, st], slatMat, { axis: "z" });
    const dF = slatDeflection(w1, span, E, sw, st);

    let nFeet = 0;
    let dM = 0;
    let spanM = 0;
    let rest = 0;
    if (comb) {
      const Lm = D - 5;
      const g = k.group(gid, "pullout", "Bettauszug", { type: "prismatic", axis: { x: 0, y: -1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: ext, value: 0, label: "Bettauszug", modes: { day: 0, night: ext } });
      for (let i = 1; i < n; i += 2) k.part(g.id, `slat-${i}`, `Latte Auszug ${(i + 1) / 2}`, [xs(i), 0, zSlat], [sw, Lm, st], slatMat, { axis: "z" });
      k.part(g.id, "rail", "Auszug-Querholm vorne", [0, 0, zBeam], [W, bw, bh], frame, { axis: "z", edges: true });
      // Feet stand in line with the frame (between the wheel arches), not under the wall overhang
      nFeet = Math.max(2, Math.ceil(FW / 650) + 1);
      const fw = 40;
      for (let i = 0; i < nFeet; i++) {
        const x = xL + (i * (FW - fw)) / (nFeet - 1);
        k.part(g.id, `foot-${i}`, `Stützfuß ${i + 1} (Filzgleiter)`, [x, 0, 2], [fw, bw, zBeam - 2], frame, { axis: "x" });
      }
      // Extended: the pull-out slats rest on the front beam and on their own rail; every second slat is missing there
      rest = Lm - ext - fb;
      spanM = ext + fb;
      dM = slatDeflection(q * 2 * pitch, spanM, E, sw, st);
      if (rest < bw) k.issue("error", tr("Ausgezogen liegen die Auszuglatten nicht mehr auf dem vorderen Querholm ({0} mm). Tiefe vergrößern oder Liegelänge verkleinern.", fmt(rest)));
      else if (rest < v.minOverlap!) k.issue("warning", tr("Ausgezogen liegen die Auszuglatten nur noch {0} mm auf (Ziel {1} mm) – sie können hinten hochkippen. Tiefe vergrößern, Liegelänge verkleinern oder eine Niederhalteleiste vorsehen.", fmt(rest), fmt(v.minOverlap!)));
      const allowM = spanM / lim;
      if (dM > allowM) {
        const need = requiredSlatHeight(q * 2 * pitch, spanM, E, sw, lim);
        k.issue("warning", tr("Auszuglatten biegen sich bei {0} mm Spannweite um ca. {1} mm durch (zulässig {2} mm). Latten mindestens {3} mm stark wählen, breitere Latten nehmen oder den Auszug kürzen.", fmt(spanM), fmt(dM, 1), fmt(allowM, 1), fmt(Math.ceil(need))));
      }
      if (m > 0) k.part(g.id, "mattress-pullout", "Matratze Auszug", [0, 0, H], [W, ext, m], "cushion-sand", { category: "solid", modeOnly: "night" });
    }
    if (m > 0) k.part(gid, "mattress", comb ? "Matratze / Sitzpolster" : "Matratze", [0, 0, H], [W, D, m], "cushion-sand", { category: "solid" });

    // Metrics
    k.metric("area", tr("Liegefläche ausgezogen"), (W * (D + ext)) / 1e6, "m²", { digits: 2 });
    k.metric("bed", tr("Liegefläche"), 0, "", { hint: `${fmt(W)} × ${fmt(D + ext)} mm` });
    if (comb) k.metric("travel", tr("Erforderlicher Auszugsweg"), ext, "mm");
    k.metric("top", tr("Liegehöhe (Oberkante Matratze)"), H + m, "mm");
    if (ctx.clearHeight) {
      const free = ctx.clearHeight - H - m;
      k.metric("headroom", tr("Höhe über der Matratze"), free, "mm", { state: free >= 850 ? "ok" : "warn", hint: tr("Aufrecht sitzen braucht ca. 85–95 cm") });
    }
    k.metric("under", tr("Lichte Höhe unter den Querholmen"), zBeam, "mm");
    k.metric("storage", tr("Stauraum im Unterbau"), Math.max(0, ((FW - 2 * t) * (D - fb - t) * zBeam) / 1e6), "l");
    k.metric("slats", tr("Latten fest / Auszug"), 0, "", { hint: comb ? `${Math.ceil(n / 2)} / ${Math.floor(n / 2)} × ${fmt(sw)} × ${fmt(st)} mm` : `${n} × ${fmt(sw)} × ${fmt(st)} mm` });
    k.metric("beams", tr("Querholme (Auflagepunkte)"), nb, tr("Stk"), { hint: tr("Abstand {0} mm, berechnet aus Last und Lattenquerschnitt", fmt(span)) });
    if (comb) k.metric("feet", tr("Stützfüße am Auszug"), nFeet, tr("Stk"));
    k.metric("deflFixed", tr("Durchbiegung fester Teil"), dF, "mm", { digits: 1, state: dF <= span / lim ? "ok" : "warn", hint: tr("zulässig {0} mm", fmt(span / lim, 1)) });
    if (comb) {
      k.metric("deflPull", tr("Durchbiegung Auszug"), dM, "mm", { digits: 1, state: dM <= spanM / lim ? "ok" : "warn", hint: tr("Spannweite {0} mm, zulässig {1} mm", fmt(spanM), fmt(spanM / lim, 1)) });
      k.metric("overlap", tr("Auflage Auszug ausgezogen"), rest, "mm", { state: rest >= v.minOverlap! ? "ok" : "warn" });
      k.metric("needSlat", tr("Nötige Lattenstärke"), Math.ceil(requiredSlatHeight(q * 2 * pitch, spanM, E, sw, lim)), "mm");
    }

    // Dimensions
    const yMin = -ext;
    k.dim("top", [0, D], [W, D], 60, { label: tr("Breite {0}", fmt(W)) });
    k.dim("top", [W, 0], [W, D], 60, { label: tr("Tiefe {0}", fmt(D)) });
    if (comb) {
      k.dim("top", [W, yMin], [W, 0], 60, { label: tr("Auszug {0}", fmt(ext)), state: "open" });
      k.dim("top", [0, yMin], [0, D], -60, { label: tr("Liegelänge {0}", fmt(D + ext)), state: "open" });
    }
    if (n > 1) k.dim("top", [xs(0), D], [xs(1), D], -40, { label: tr("Teilung {0}", fmt(pitch, 1)) });
    k.dim("front", [0, 0], [W, 0], -60, { label: tr("Breite {0}", fmt(W)) });
    k.dim("front", [xL, 0], [xRr + t, 0], -130, { label: tr("Unterbau {0}", fmt(FW)) });
    k.dim("front", [W, 0], [W, H], 60, { label: tr("Lattenrost {0}", fmt(H)) });
    if (m > 0) k.dim("front", [W, H], [W, H + m], 60, { label: fmt(m) });
    k.dim("side", [0, 0], [D, 0], -60, { label: tr("Tiefe {0}", fmt(D)) });
    if (comb) k.dim("side", [yMin, 0], [0, 0], -60, { label: tr("Auszug {0}", fmt(ext)), state: "open" });
    k.dim("side", [D, 0], [D, zBeam], 60, { label: tr("lichte Höhe {0}", fmt(zBeam)) });
    k.dim("side", [D, 0], [D, H], 150, { label: tr("Lattenrost {0}", fmt(H)) });
    return { x: W, y: D, z: H + m };
  },
};

const wheelArchCabinet: TypeDef = {
  type: "wheelArchCabinet",
  label: tr("Radkastenschrank"),
  name: "Radkastenschrank",
  description: tr("Schrank an der Seitenwand über dem Radkasten: Seitenwände mit Ausklinkung für den Radkasten, Fach davor auf dem Boden, Klappen mit Push-Lock. Radkastenmaße lassen sich vom Fahrzeug übernehmen."),
  materialId: "poplar",
  params: [
    { key: "width", label: tr("Länge an der Wand"), group: G_SIZE, def: 900, min: 200, max: 2000 },
    { key: "depth", label: tr("Tiefe ab Wand"), group: G_SIZE, def: 380, min: 100, max: 800 },
    { key: "height", label: tr("Höhe"), group: G_SIZE, def: 700, min: 200, max: 1200 },
    { key: "archStart", label: tr("Radkasten beginnt bei"), group: tr("Radkasten"), def: 60, min: -500, max: 1500, hint: tr("Abstand von der linken Schrankkante") },
    { key: "archLength", label: tr("Radkasten Länge"), group: tr("Radkasten"), def: 780, min: 0, max: 1500 },
    { key: "archDepth", label: tr("Radkasten Tiefe ab Wand"), group: tr("Radkasten"), def: 180, min: 0, max: 600 },
    { key: "archHeight", label: tr("Radkasten Höhe"), group: tr("Radkasten"), def: 300, min: 0, max: 800 },
    { key: "archGap", label: tr("Luft zum Radkasten"), group: tr("Radkasten"), def: 10, min: 0, max: 100 },
    { key: "board", label: tr("Plattenstärke"), group: G_BUILD, def: 15, min: 6, max: 40 },
    { key: "shelves", label: tr("Fachböden oben"), group: G_BUILD, def: 1, min: 0, max: 5, unit: tr("Stk") },
    { key: "frontThickness", label: tr("Klappenstärke"), group: G_BUILD, def: 12, min: 4, max: 30 },
    { key: "flapUp", label: tr("Klappen öffnen nach oben"), group: G_BUILD, def: 0, min: 0, max: 1, kind: "toggle", hint: tr("aus = Klappen öffnen nach unten") },
  ],
  build: (k, v, p) => {
    const W = v.width!;
    const D = v.depth!;
    const H = v.height!;
    const t = v.board!;
    const ft = v.frontThickness!;
    const as = v.archStart!;
    const al = v.archLength!;
    const ad = v.archDepth!;
    const gap = v.archGap!;
    const ah = v.archHeight! > 0 && al > 0 && ad > 0 ? v.archHeight! : 0;
    const mat = p.materialId;
    const fmat = p.accentMaterialId ?? mat;
    const gid = k.gid;
    const sz = ah > 0 ? ah + gap : 0; // underside of the shelf over the arch
    const lowD = ah > 0 ? D - ad - gap : 0; // depth of the floor compartment in front of the arch
    if (ah > 0 && lowD < 1) k.issue("error", tr("Der Schrank muss tiefer sein als der Radkasten plus Luft ({0} mm).", fmt(ad + gap)));
    if (H - t - (sz + t) < 100) k.issue("error", tr("Über dem Radkasten bleiben weniger als 100 mm – Schrank höher planen."));
    const archX0 = as;
    const archX1 = as + al;
    const hitsSide = (x0: number, x1: number) => ah > 0 && archX0 < x1 && archX1 > x0;
    const notch = (): PanelCut => ({ outline: [{ u: 0, v: 0 }, { u: lowD, v: 0 }, { u: lowD, v: sz }, { u: D, v: sz }, { u: D, v: H - t }, { u: 0, v: H - t }] });
    k.part(gid, "side-left", "Seitenwand links", [0, 0, 0], [t, D, H - t], mat, { axis: "x", edges: true, ...(hitsSide(0, t) ? { cut: notch() } : {}) });
    k.part(gid, "side-right", "Seitenwand rechts", [W - t, 0, 0], [t, D, H - t], mat, { axis: "x", edges: true, ...(hitsSide(W - t, W) ? { cut: notch() } : {}) });
    k.part(gid, "top", "Deckel", [0, 0, H - t], [W, D, t], mat, { axis: "z", edges: true });
    k.part(gid, "shelf-arch", ah > 0 ? "Boden über Radkasten" : "Boden", [t, 0, sz], [W - 2 * t, D, t], mat, { axis: "z", edges: true });
    k.part(gid, "back", "Rückwand", [t, D - t, sz + t], [W - 2 * t, t, H - 2 * t - sz - t], mat, { axis: "y" });
    if (ah > 0 && lowD > 60) {
      k.part(gid, "bottom-low", "Boden Fach vor dem Radkasten", [t, 0, 0], [W - 2 * t, lowD - t, t], mat, { axis: "z" });
      k.part(gid, "arch-wall", "Wand vor dem Radkasten", [t, lowD - t, t], [W - 2 * t, t, sz - t], mat, { axis: "y" });
    }
    const upper0 = sz + t;
    const upperH = H - t - upper0;
    const ns = Math.round(v.shelves!);
    for (let i = 1; i <= ns; i++) k.part(gid, `shelf-${i}`, `Fachboden ${i}`, [t, 20, upper0 + (i * upperH) / (ns + 1) - t / 2], [W - 2 * t, D - t - 20, t], mat, { axis: "z", edges: true });
    // Flaps hinged at the bottom or top front edge, open outwards (push-lock catch at the free edge)
    const flapDir = v.flapUp ? "up" : "down";
    const flap = (role: string, name: string, z0: number, z1: number) => {
      const hinge = flapJoint({ x: W, y: ft, z: z1 - z0 }, { axis: "y", sign: -1 }, flapDir);
      const g = k.group(gid, role, name, { ...hinge, pivot: { x: 0, y: -ft, z: z0 + hinge.pivot.z } });
      k.part(g.id, "front", `Front ${name}`, [1.5, -ft, z0], [W - 3, ft, z1 - z0], fmat, { axis: "y", edges: true });
      k.part(g.id, "handle", `Push-Lock ${name}`, [W / 2 - 19, -ft - 12, flapDir === "up" ? z0 + 12 : z1 - 50], [38, 12, 38], "steel", { category: "hardware", isHandle: true, axis: "y" });
    };
    flap("flap-top", "Klappe oben", upper0 - t + 1.5, H - 1.5);
    if (ah > 0 && lowD > 60) flap("flap-low", "Klappe unten", 10, sz - 1.5);

    const vUp = ((W - 2 * t) * (D - t) * (upperH - ns * t)) / 1e6;
    const vLow = ah > 0 && lowD > 60 ? ((W - 2 * t) * (lowD - t) * (sz - t)) / 1e6 : 0;
    k.metric("vol", tr("Stauraum gesamt"), vUp + vLow, "l", { digits: 0 });
    k.metric("volUp", tr("Fach über dem Radkasten"), vUp, "l", { digits: 0 });
    if (vLow > 0) k.metric("volLow", tr("Fach vor dem Radkasten"), vLow, "l", { digits: 0 });
    k.metric("shelfZ", tr("Boden über Radkasten auf"), sz, "mm");
    k.dim("front", [0, 0], [W, 0], -60, { label: fmt(W) });
    k.dim("front", [W, 0], [W, H], 60, { label: fmt(H) });
    k.dim("top", [0, D], [W, D], 60, { label: fmt(W) });
    k.dim("top", [W, 0], [W, D], 60, { label: fmt(D) });
    if (ah > 0) {
      k.dim("top", [archX0, D], [archX1, D], 120, { label: tr("Radkasten {0}", fmt(al)) });
      k.dim("side", [lowD, sz], [D, sz], -40, { label: tr("Radkasten {0} + {1}", fmt(ad), fmt(gap)) });
      k.dim("side", [D, 0], [D, sz], 60, { label: fmt(sz) });
    }
    k.dim("side", [0, 0], [D, 0], -60, { label: fmt(D) });
    k.dim("side", [D, sz], [D, H], 60, { label: fmt(H - sz) });
    return { x: W, y: D, z: H };
  },
};

const coolerPullout: TypeDef = {
  type: "coolerPullout",
  label: tr("Kühlbox-Auszug"),
  name: "Kühlbox-Auszug",
  description: tr("Gehäuse mit Schwerlastauszug für eine Kompressor-Kühlbox. Die Box fährt so weit heraus, dass der Deckel ganz aufgeht; Luft für die Belüftung ist eingeplant."),
  materialId: "poplar",
  productId: "dometic-cff-12",
  params: [
    { key: "coolerWidth", label: tr("Kühlbox Breite"), group: tr("Kühlbox"), def: 562, min: 150, max: 1000 },
    { key: "coolerDepth", label: tr("Kühlbox Tiefe"), group: tr("Kühlbox"), def: 235, min: 150, max: 1000 },
    { key: "coolerHeight", label: tr("Kühlbox Höhe"), group: tr("Kühlbox"), def: 380, min: 100, max: 800 },
    { key: "airGap", label: tr("Lüftungsluft je Seite"), group: tr("Kühlbox"), def: 30, min: 0, max: 150, hint: tr("Kompressor-Kühlboxen brauchen seitlich bzw. am Lüfter Luft (Datenblatt)") },
    { key: "lidClearance", label: tr("Luft über der Kühlbox"), group: tr("Kühlbox"), def: 20, min: 0, max: 400 },
    { key: "topPanel", label: tr("Abdeckplatte oben"), group: G_BUILD, def: 1, min: 0, max: 1, kind: "toggle", hint: tr("aus, wenn z. B. die Bettplatte darüber liegt") },
    { key: "board", label: tr("Plattenstärke"), group: G_BUILD, def: 15, min: 6, max: 40 },
    { key: "extensionPct", label: tr("Auszug"), group: G_BUILD, def: 100, min: 30, max: 120, unit: "%", step: 5, hint: tr("100 % = Kühlbox ganz vor dem Gehäuse, Deckel frei") },
  ],
  build: (k, v, p) => {
    const cw = v.coolerWidth!;
    const cd = v.coolerDepth!;
    const ch = v.coolerHeight!;
    const air = v.airGap!;
    const t = v.board!;
    const top = !!v.topPanel;
    const slide = 15;
    const tray = 15;
    const W = cw + 2 * air + 2 * slide + 2 * t;
    const D = cd + 40 + 30; // front stop strip + rear air
    const H = t + 12 + tray + ch + v.lidClearance! + (top ? t : 0);
    const ext = Math.round((cd + 40) * (v.extensionPct! / 100));
    const mat = p.materialId;
    const gid = k.gid;
    k.part(gid, "bottom", "Boden", [0, 0, 0], [W, D, t], mat, { axis: "z" });
    k.part(gid, "side-left", "Seitenwand links", [0, 0, t], [t, D, H - t - (top ? t : 0)], mat, { axis: "x", edges: true });
    k.part(gid, "side-right", "Seitenwand rechts", [W - t, 0, t], [t, D, H - t - (top ? t : 0)], mat, { axis: "x", edges: true });
    if (top) k.part(gid, "top", "Abdeckplatte", [0, 0, H - t], [W, D, t], mat, { axis: "z", edges: true });
    k.part(gid, "slide-l", "Schwerlastauszug links (mit Verriegelung)", [t, 15, t + 12], [slide, D - 25, 70], "steel", { category: "hardware", axis: "x" });
    k.part(gid, "slide-r", "Schwerlastauszug rechts (mit Verriegelung)", [W - t - slide, 15, t + 12], [slide, D - 25, 70], "steel", { category: "hardware", axis: "x" });
    const g = k.group(gid, "tray", "Kühlbox-Schublade", { type: "prismatic", axis: { x: 0, y: -1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: ext, value: 0, label: "Auszug" });
    const tx0 = t + slide;
    const tw = W - 2 * t - 2 * slide;
    k.part(g.id, "tray", "Auszugsboden", [tx0, 0, t + 12], [tw, D - 15, tray], p.accentMaterialId ?? mat, { axis: "z" });
    k.part(g.id, "stop-front", "Anschlagleiste vorne", [tx0, 0, t + 12 + tray], [tw, 18, 60], p.accentMaterialId ?? mat, { axis: "y", edges: true });
    k.part(g.id, "stop-back", "Anschlagleiste hinten", [tx0, D - 15 - 18, t + 12 + tray], [tw, 18, 40], p.accentMaterialId ?? mat, { axis: "y" });
    const product = p.productId ? findProduct(p.productId) : undefined;
    k.part(g.id, "cooler", product ? `Kühlbox ${productName(product)}` : "Kühlbox", [tx0 + air, 22, t + 12 + tray], [cw, cd, ch], "plastic", { category: "solid", ...(p.productId ? { productId: p.productId } : {}) });
    k.part(g.id, "handle", "Griffleiste", [W / 2 - 70, -14, t + 12 + tray + 20], [140, 14, 14], "alu", { category: "hardware", isHandle: true, axis: "z" });
    k.part(g.id, "strap", "Spanngurt (Zurrösen am Auszugsboden)", [tx0 + 10, cd / 2, t + 12 + tray], [tw - 20, 25, 2], "plastic", { category: "hardware", axis: "z" });
    const lidFree = ext - (cd + 40) + 22;
    if (top && lidFree < 0) k.issue("warning", tr("Die Kühlbox steht ausgezogen noch {0} mm unter der Abdeckplatte – der Deckel geht nicht ganz auf. Auszug auf 100 % stellen.", fmt(-lidFree)));
    if (ext > D - 25 + 40) k.issue("warning", tr("Auszug {0} mm ist länger als die Schiene – Überauszug-Schienen nötig.", fmt(ext)));
    k.metric("outer", tr("Gehäuse außen"), 0, "", { hint: `${fmt(W)} × ${fmt(D)} × ${fmt(H)} mm` });
    k.metric("travel", tr("Auszugsweg"), ext, "mm");
    k.metric("lid", tr("Deckel vor der Abdeckplatte"), Math.max(0, lidFree), "mm", { state: !top || lidFree >= 0 ? "ok" : "warn" });
    k.metric("load", tr("Schienen-Traglast nötig"), Math.ceil(((product?.weightKg ?? 15) + 15) / 5) * 5, "kg", { hint: tr("Kühlbox voll + Reserve, Schwerlastauszug ≥ 100 kg empfohlen") });
    k.dim("front", [0, 0], [W, 0], -60, { label: fmt(W) });
    k.dim("front", [W, 0], [W, H], 60, { label: fmt(H) });
    k.dim("top", [0, D], [W, D], 60, { label: fmt(W) });
    k.dim("top", [W, 0], [W, D], 60, { label: fmt(D) });
    k.dim("side", [0, 0], [D, 0], -60, { label: fmt(D) });
    k.dim("side", [-ext, 0], [0, 0], -60, { label: tr("Auszug {0}", fmt(ext)), state: "open" });
    return { x: W, y: D, z: H };
  },
};

const storageBench: TypeDef = {
  type: "storageBench",
  label: tr("Stauraum-Sitzbank"),
  name: "Stauraum-Sitzbank",
  description: tr("Sitzkiste mit Klappdeckeln (hinten angeschlagen) und Fächern darunter. Sitzhöhe inklusive Polster."),
  materialId: "poplar",
  params: [
    { key: "width", label: tr("Breite"), group: G_SIZE, def: 900, min: 300, max: 2000 },
    { key: "depth", label: tr("Sitztiefe"), group: G_SIZE, def: 450, min: 250, max: 800 },
    { key: "seatHeight", label: tr("Sitzhöhe mit Polster"), group: G_SIZE, def: 460, min: 250, max: 700 },
    { key: "cushion", label: tr("Sitzpolster"), group: G_SIZE, def: 80, min: 0, max: 200 },
    { key: "lids", label: tr("Deckel / Fächer"), group: G_BUILD, def: 2, min: 1, max: 4, unit: tr("Stk") },
    { key: "hingeStrip", label: tr("Feste Leiste hinten"), group: G_BUILD, def: 60, min: 20, max: 200, hint: tr("trägt die Scharniere, Deckel öffnen nach oben") },
    { key: "board", label: tr("Plattenstärke"), group: G_BUILD, def: 15, min: 6, max: 40 },
    { key: "backrest", label: tr("Mit Rückenpolster"), group: G_BUILD, def: 1, min: 0, max: 1, kind: "toggle" },
  ],
  build: (k, v, p) => {
    const W = v.width!;
    const D = v.depth!;
    const t = v.board!;
    const cu = v.cushion!;
    const H = v.seatHeight! - cu;
    const hs = v.hingeStrip!;
    const nl = Math.round(v.lids!);
    const mat = p.materialId;
    const lmat = p.accentMaterialId ?? mat;
    const gid = k.gid;
    if (H < 150) k.issue("error", tr("Kiste unter dem Polster ist niedriger als 150 mm."));
    k.part(gid, "side-left", "Seitenwand links", [0, 0, 0], [t, D, H - t], mat, { axis: "x", edges: true });
    k.part(gid, "side-right", "Seitenwand rechts", [W - t, 0, 0], [t, D, H - t], mat, { axis: "x", edges: true });
    k.part(gid, "front", "Front", [t, 0, 0], [W - 2 * t, t, H - t], mat, { axis: "y", edges: true });
    k.part(gid, "back", "Rückwand", [t, D - t, 0], [W - 2 * t, t, H - t], mat, { axis: "y" });
    k.part(gid, "bottom", "Boden", [t, t, 0], [W - 2 * t, D - 2 * t, t], mat, { axis: "z" });
    k.part(gid, "hinge-strip", "Scharnierleiste", [0, D - hs, H - t], [W, hs, t], mat, { axis: "z" });
    const cw = (W - 2 * t - (nl - 1) * t) / nl;
    for (let i = 1; i < nl; i++) k.part(gid, `divider-${i}`, `Trennwand ${i}`, [t + i * cw + (i - 1) * t, t, t], [t, D - 2 * t, H - 2 * t], mat, { axis: "x" });
    const lw = (W - (nl - 1) * 3) / nl;
    for (let i = 0; i < nl; i++) {
      const x0 = i * (lw + 3);
      const g = k.group(gid, `lid-${i + 1}`, `Sitzdeckel ${i + 1}`, { type: "revolute", axis: { x: -1, y: 0, z: 0 }, pivot: { x: 0, y: D - hs, z: H }, min: 0, max: 95, value: 0, label: "Deckel" });
      k.part(g.id, "lid", `Deckel ${i + 1}`, [x0, 0, H - t], [lw, D - hs - 2, t], lmat, { axis: "z", edges: true });
      k.part(g.id, "grip", `Griffmulde ${i + 1}`, [x0 + lw / 2 - 40, -10, H - t - 20], [80, 10, 20], "alu", { category: "hardware", isHandle: true, axis: "y" });
    }
    if (cu > 0) k.part(gid, "cushion", "Sitzpolster", [0, 0, H], [W, D, cu], "cushion-sand", { category: "solid" });
    if (v.backrest && cu > 0) k.part(gid, "backrest", "Rückenpolster (stehend)", [0, D - 100, H + cu], [W, 100, 400], "cushion-olive", { category: "solid" });
    const vol = (nl * cw * (D - 2 * t) * (H - 2 * t)) / 1e6;
    k.metric("vol", tr("Stauraum"), vol, "l", { digits: 0 });
    k.metric("seat", tr("Sitzhöhe"), H + cu, "mm", { state: H + cu >= 400 && H + cu <= 500 ? "ok" : "warn", hint: tr("bequem 42–48 cm") });
    k.metric("lidOpen", tr("Platz über der Bank für offene Deckel"), D - hs, "mm", { hint: tr("so viel Höhe braucht ein Deckel beim Öffnen") });
    k.dim("front", [0, 0], [W, 0], -60, { label: fmt(W) });
    k.dim("front", [W, 0], [W, H], 60, { label: fmt(H) });
    if (cu > 0) k.dim("front", [W, H], [W, H + cu], 60, { label: fmt(cu) });
    k.dim("top", [0, D], [W, D], 60, { label: fmt(W) });
    k.dim("top", [W, 0], [W, D], 60, { label: fmt(D) });
    k.dim("side", [0, 0], [D, 0], -60, { label: fmt(D) });
    k.dim("side", [D, 0], [D, H + cu], 60, { label: tr("Sitzhöhe {0}", fmt(H + cu)) });
    return { x: W, y: D, z: H + cu + (v.backrest && cu > 0 ? 400 : 0) };
  },
};

const rearKitchen: TypeDef = {
  type: "rearKitchen",
  label: tr("Heckküche"),
  name: "Heckküche",
  description: tr("Küchenblock mit drei Auszugsspalten: Kochen (Induktion auf dem oberen Auszug), Spüle mit 10 l Frisch- und 5 l Grauwasser, Vorrat. Passt zwischen die Radkästen unter ein Bett oder als Block mit Arbeitsplatte."),
  materialId: "poplar",
  accentMaterialId: "poplar",
  params: [
    { key: "width", label: tr("Breite"), group: G_SIZE, def: 1180, min: 600, max: 2000 },
    { key: "depth", label: tr("Tiefe"), group: G_SIZE, def: 650, min: 350, max: 1000 },
    { key: "height", label: tr("Höhe"), group: G_SIZE, def: 380, min: 300, max: 1000, hint: tr("unter dem Bett ca. 35–40 cm, Arbeitshöhe 75–90 cm") },
    { key: "cookWidth", label: tr("Spalte Kochen"), group: tr("Aufteilung"), def: 380, min: 200, max: 800 },
    { key: "sinkWidth", label: tr("Spalte Spüle/Wasser"), group: tr("Aufteilung"), def: 360, min: 0, max: 800, hint: tr("0 = ohne Spüle") },
    { key: "pantryDrawers", label: tr("Vorratsschubladen"), group: tr("Aufteilung"), def: 2, min: 1, max: 4, unit: tr("Stk") },
    { key: "worktop", label: tr("Mit Arbeitsplatte"), group: G_BUILD, def: 0, min: 0, max: 1, kind: "toggle" },
    { key: "board", label: tr("Plattenstärke"), group: G_BUILD, def: 15, min: 6, max: 40 },
    { key: "frontThickness", label: tr("Frontstärke"), group: G_BUILD, def: 15, min: 6, max: 30 },
  ],
  build: (k, v, p) => {
    const W = v.width!;
    const D = v.depth!;
    const H = v.height!;
    const t = v.board!;
    const ft = v.frontThickness!;
    const wt = v.worktop ? 28 : 0;
    const mat = p.materialId;
    const front = { mat: p.accentMaterialId ?? mat, box: "birch", t: ft };
    const gid = k.gid;
    const hc = H - wt; // carcass height
    k.part(gid, "bottom", "Boden", [0, ft, 0], [W, D - ft, t], mat, { axis: "z" });
    k.part(gid, "side-left", "Seitenwand links", [0, ft, t], [t, D - ft, hc - t - (wt ? t : 0)], mat, { axis: "x", edges: true });
    k.part(gid, "side-right", "Seitenwand rechts", [W - t, ft, t], [t, D - ft, hc - t - (wt ? t : 0)], mat, { axis: "x", edges: true });
    k.part(gid, "back", "Rückwand", [t, D - t, t], [W - 2 * t, t, hc - t - (wt ? t : 0)], mat, { axis: "y" });
    if (wt) {
      k.part(gid, "top", "Deckel", [0, ft, hc - t], [W, D - ft, t], mat, { axis: "z" });
      k.part(gid, "worktop", "Arbeitsplatte", [0, 0, hc], [W, D, wt], "oak", { axis: "z", edges: true });
    }
    const zIn0 = t;
    const zIn1 = hc - (wt ? t : 0);
    const inner = W - 2 * t;
    const sinkW = v.sinkWidth! > 0 ? v.sinkWidth! : 0;
    const cookW = v.cookWidth!;
    const pantryW = inner - cookW - sinkW - (sinkW > 0 ? 2 : 1) * t;
    if (pantryW < 150) k.issue("error", tr("Für die Vorratsspalte bleiben nur {0} mm – Kochen- oder Spülenspalte schmaler machen.", fmt(pantryW)));
    const x1 = t + cookW;
    const x2 = sinkW > 0 ? x1 + t + sinkW : x1;
    const x3 = x2 + t;
    k.part(gid, "divider-1", "Mittelwand Kochen", [x1, ft, zIn0], [t, D - ft - t, zIn1 - zIn0], mat, { axis: "x", edges: true });
    if (sinkW > 0) k.part(gid, "divider-2", "Mittelwand Spüle", [x2, ft, zIn0], [t, D - ft - t, zIn1 - zIn0], mat, { axis: "x", edges: true });
    const depth = D - t - 8;
    const ext = depth - 40;
    const zMid = zIn0 + (zIn1 - zIn0) * 0.55;
    // Fronts between two columns share the divider: each covers half of it minus 1.5 mm joint
    const half = t / 2 - 1.5;
    k.drawer(gid, "cook-low", "Topfschublade", t, x1, zIn0, zMid, depth, ext, front, "side", [13, half]);
    const cook = k.drawer(gid, "cook-top", "Kochfeld-Auszug", t, x1, zMid + 3, zIn1, depth, ext, front, "side", [13, half]);
    if (cookW - 50 >= 290 && zIn1 - zMid - 30 >= 55) k.part(cook.id, "cooktop", "Induktionskochfeld 1 Zone (≤ 1.000 W)", [t + (cookW - 290) / 2, 40, zMid + 25], [290, 340, 55], "plastic", { productId: "induction-1zone-1000" });
    else k.issue("warning", tr("Das Induktionskochfeld (290 × 340 × 55 mm) passt nicht in den Kochfeld-Auszug."));
    if (sinkW > 0) {
      const sink = k.drawer(gid, "sink", "Spülenauszug", x1 + t, x2, zIn0, zIn1, depth, ext, front, "side", [half, half]);
      const cu = x1 + t + sinkW / 2;
      const hIn = zIn1 - zIn0 - 40;
      if (hIn >= 280 && sinkW >= 300 && depth >= 560) {
        k.part(sink.id, "canister-fresh", "Frischwasser 10 l", [cu - 95, 320, zIn0 + 20], [190, 300, 270], "plastic", { productId: "canister-10l" });
        k.part(sink.id, "canister-grey", "Grauwasser 5 l", [cu - 125, 40, zIn0 + 20], [250, 190, 150], "plastic", { productId: "canister-5l-grey" });
        k.part(sink.id, "sink-bowl", "Spüle Ø 260 mit Klapphahn", [cu - 140, 20, zIn1 - 145], [280, 280, 140], "stainless", { productId: "sink-round-260" });
      } else k.issue("warning", tr("Spülenspalte zu klein für Spüle und 10-l-Kanister (mindestens 300 mm breit, 280 mm Innenhöhe, 560 mm tief)."));
    }
    const np = Math.round(v.pantryDrawers!);
    const ph = (zIn1 - zIn0) / np;
    for (let i = 0; i < np; i++) k.drawer(gid, `pantry-${i + 1}`, `Vorratsschublade ${i + 1}`, x3, W - t, zIn0 + i * ph + (i ? 2 : 0), zIn0 + (i + 1) * ph, depth, ext, front, "side", [half, 13]);
    k.metric("cook", tr("Kochhöhe über Boden"), zMid + 25 + 55, "mm", { hint: tr("plus Bodenhöhe des Fahrzeugs; mit offener Hecktür steht man draußen") });
    k.metric("vol", tr("Schubladenvolumen"), ((inner - (sinkW > 0 ? 2 : 1) * t) * (depth - 30) * (zIn1 - zIn0 - 40)) / 1e6, "l", { digits: 0 });
    k.metric("travel", tr("Auszugsweg"), ext, "mm", { hint: tr("hinter dem Heck frei halten") });
    k.dim("front", [0, 0], [W, 0], -60, { label: fmt(W) });
    k.dim("front", [t, 0], [x1, 0], -130, { label: fmt(cookW) });
    if (sinkW > 0) k.dim("front", [x1 + t, 0], [x2, 0], -130, { label: fmt(sinkW) });
    k.dim("front", [x3, 0], [W - t, 0], -130, { label: fmt(pantryW) });
    k.dim("front", [W, 0], [W, H], 60, { label: fmt(H) });
    k.dim("top", [0, D], [W, D], 60, { label: fmt(W) });
    k.dim("top", [W, 0], [W, D], 60, { label: fmt(D) });
    k.dim("side", [0, 0], [D, 0], -60, { label: fmt(D) });
    k.dim("side", [-ext, 0], [0, 0], -60, { label: tr("Auszug {0}", fmt(ext)), state: "open" });
    return { x: W, y: D, z: H };
  },
};

const campBox: TypeDef = {
  type: "campBox",
  label: tr("Herausnehmbares Campingmodul"),
  name: "Campingmodul (herausnehmbar)",
  description: tr("Leichte Kiste mit Grifflöchern und Klappdeckel, mit Spanngurten an den Zurrösen gehalten – in Minuten aus- und eingebaut."),
  materialId: "birch",
  params: [
    { key: "width", label: tr("Breite"), group: G_SIZE, def: 600, min: 200, max: 1200 },
    { key: "depth", label: tr("Tiefe"), group: G_SIZE, def: 400, min: 150, max: 900 },
    { key: "height", label: tr("Höhe"), group: G_SIZE, def: 330, min: 100, max: 800 },
    { key: "board", label: tr("Plattenstärke"), group: G_BUILD, def: 12, min: 4, max: 30 },
    { key: "dividers", label: tr("Trennwände"), group: G_BUILD, def: 1, min: 0, max: 5, unit: tr("Stk") },
    { key: "gripWidth", label: tr("Griffloch Breite"), group: G_BUILD, def: 110, min: 0, max: 300, hint: tr("0 = ohne Grifflöcher") },
  ],
  build: (k, v, p) => {
    const W = v.width!;
    const D = v.depth!;
    const H = v.height!;
    const t = v.board!;
    const gw = v.gripWidth!;
    const mat = p.materialId;
    const gid = k.gid;
    const hb = H - t; // body height below the lid
    const grip = (len: number): PanelCut | undefined =>
      gw > 0 && gw < len - 60 && hb > 120 ? { outline: [{ u: 0, v: 0 }, { u: len, v: 0 }, { u: len, v: hb }, { u: 0, v: hb }], holes: [{ id: "grip", kind: "rect", u: len / 2, v: hb - 45, w: gw, h: 32, r: 16 }] } : undefined;
    const gL = grip(D);
    k.part(gid, "side-left", "Seite links (Griffloch)", [0, 0, 0], [t, D, hb], mat, { axis: "x", ...(gL ? { cut: gL } : {}) });
    k.part(gid, "side-right", "Seite rechts (Griffloch)", [W - t, 0, 0], [t, D, hb], mat, { axis: "x", ...(gL ? { cut: gL } : {}) });
    k.part(gid, "front", "Vorderwand", [t, 0, 0], [W - 2 * t, t, hb], mat, { axis: "y" });
    k.part(gid, "back", "Rückwand", [t, D - t, 0], [W - 2 * t, t, hb], mat, { axis: "y" });
    k.part(gid, "bottom", "Boden", [t, t, 0], [W - 2 * t, D - 2 * t, t], mat, { axis: "z" });
    const nd = Math.round(v.dividers!);
    const cw = (W - 2 * t - nd * t) / (nd + 1);
    for (let i = 1; i <= nd; i++) k.part(gid, `divider-${i}`, `Trennwand ${i}`, [t + i * cw + (i - 1) * t, t, t], [t, D - 2 * t, hb - t - 20], mat, { axis: "x" });
    const g = k.group(gid, "lid", "Deckel", { type: "revolute", axis: { x: -1, y: 0, z: 0 }, pivot: { x: 0, y: D, z: hb }, min: 0, max: 100, value: 0, label: "Deckel" });
    k.part(g.id, "lid", "Deckel", [0, 0, hb], [W, D, t], p.accentMaterialId ?? mat, { axis: "z", edges: true });
    k.part(gid, "strap", "Spanngurt 25 mm zu den Zurrösen", [W / 2 - 12.5, -2, 0], [25, 2, hb - 30], "plastic", { category: "hardware", axis: "y" });
    k.metric("vol", tr("Volumen"), ((W - 2 * t) * (D - 2 * t) * (hb - t)) / 1e6, "l", { digits: 0 });
    k.metric("cuts", tr("Grifflöcher"), gL ? 2 : 0, tr("Stk"), { hint: gL ? tr("{0} × 32 mm, R 16, Mitte 45 mm unter Oberkante", fmt(gw)) : undefined });
    k.dim("front", [0, 0], [W, 0], -60, { label: fmt(W) });
    k.dim("front", [W, 0], [W, H], 60, { label: fmt(H) });
    k.dim("top", [0, D], [W, D], 60, { label: fmt(W) });
    k.dim("top", [W, 0], [W, D], 60, { label: fmt(D) });
    k.dim("side", [0, 0], [D, 0], -60, { label: fmt(D) });
    return { x: W, y: D, z: H };
  },
};

const DEFS: Record<FurnitureType, TypeDef> = { slatBed, wheelArchCabinet, coolerPullout, storageBench, rearKitchen, campBox };

export function furnitureType(type: FurnitureType): Pick<TypeDef, "type" | "label" | "name" | "description" | "params"> {
  return DEFS[type];
}

/** Default parameters of a type. */
export function defaultFurniture(type: FurnitureType): FurnitureParams {
  const d = DEFS[type];
  return {
    kind: "furniture",
    type,
    values: Object.fromEntries(d.params.map((s) => [s.key, s.def])),
    materialId: d.materialId,
    ...(d.accentMaterialId ? { accentMaterialId: d.accentMaterialId } : {}),
    ...(d.productId ? { productId: d.productId } : {}),
  };
}

/** Values with defaults filled in and clamped to their ranges. */
export function resolvedValues(p: FurnitureParams): Values {
  const out: Values = {};
  for (const s of DEFS[p.type].params) {
    const raw = p.values[s.key];
    const v = typeof raw === "number" && Number.isFinite(raw) ? raw : s.def;
    out[s.key] = Math.min(s.max, Math.max(s.min, v));
  }
  return out;
}

/**
 * Generates the parts of a kit furniture group. Pure: the same parameters always give the same parts and ids.
 * partNo maps a stable node id to its part number (existing numbers are kept by the caller).
 */
export function generateFurniture(group: Pick<GroupNode, "id">, p: FurnitureParams, partNo: (stableId: string) => string = () => "", ctx: KitContext = {}): KitResult {
  const k = new Kit(group.id, partNo);
  const v = resolvedValues(p);
  const envelope = DEFS[p.type].build(k, v, p, ctx);
  if (ctx.materials) {
    const dens = new Map(ctx.materials.map((m) => [m.id, m.density]));
    let kg = 0;
    for (const c of k.children) if (c.type === "part" && c.category === "panel") kg += ((c.size.x * c.size.y * c.size.z) / 1e9) * (dens.get(c.materialId) ?? 600);
    k.metric("woodKg", tr("Gewicht Holz (geschätzt)"), kg, "kg", { digits: 1 });
  }
  return k.result(envelope);
}

/* ---------- Cut list of one kit furniture ---------- */

export interface KitCutRow {
  /** Length ≥ width ≥ thickness (mm) */
  length: number;
  width: number;
  thickness: number;
  materialId: string;
  count: number;
  names: string[];
  partNos: string[];
  /** Has a free contour or holes (cut-out, notch, grip hole) */
  shaped: boolean;
}

/** Wooden panels of a generated furniture grouped by identical size and material (exact to 0.1 mm). */
export function kitCutList(children: readonly SceneNode[]): KitCutRow[] {
  const rows = new Map<string, KitCutRow>();
  for (const c of children) {
    if (c.type !== "part" || c.category !== "panel") continue;
    const [l, w, th] = [c.size.x, c.size.y, c.size.z].sort((a, b) => b - a) as [number, number, number];
    const shaped = !!c.cut;
    const key = `${c.materialId}|${l}|${w}|${th}|${shaped}`;
    const row = rows.get(key) ?? { length: l, width: w, thickness: th, materialId: c.materialId, count: 0, names: [], partNos: [], shaped };
    row.count += 1;
    if (!row.names.includes(c.name)) row.names.push(c.name);
    if (c.partNo) row.partNos.push(c.partNo);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.materialId.localeCompare(b.materialId) || b.thickness - a.thickness || b.length - a.length || b.width - a.width);
}

/* ---------- Vehicle fit ---------- */

export interface ArchFit {
  /** Start of the wheel arch along the vehicle (Y, incl. lining) */
  y0: number;
  length: number;
  /** How far the arch reaches into the room from the finished wall surface */
  depth: number;
  /** Height above the finished floor */
  height: number;
}

/** Wheel arch size as seen from the finished interior (lining included), for the wheel-arch cabinet. */
export function archFromGeometry(geom: VehicleGeometry): ArchFit | null {
  const s = geom.solids.find((x) => x.id === "layer-arch-L") ?? geom.solids.find((x) => x.id === "arch-left");
  if (!s) return null;
  const e = s.matrix.elements;
  const minY = e[13]!;
  const u = geom.usable;
  return {
    y0: r1(minY),
    length: r1(s.size.y),
    depth: r1(u.clearWidthMax / 2 - u.clearWidthBetweenArches / 2),
    height: r1(e[14]! + s.size.z - u.finishedFloorZ),
  };
}

export type KitPlace = "rear" | "left" | "right" | "center" | "front";

/**
 * Suggested position for a new kit furniture. rear: back against the rear (fronts towards the rear doors, kitchen);
 * front: back against the rear, front/pull-out towards the cab (bed); left/right: back against the side wall.
 */
export function kitPlacement(place: KitPlace, env: Vec3, usable: { clearWidthMax: number; finishedFloorZ: number } | undefined, y = 66): { position: Vec3; rotationZ: number } {
  const W = usable?.clearWidthMax ?? 1570;
  const floor = usable?.finishedFloorZ ?? 28;
  const wall = W / 2 - 6;
  if (place === "front") return { position: { x: env.x / 2, y: y + env.y, z: floor }, rotationZ: 180 };
  if (place === "left") return { position: { x: -wall + env.y, y, z: floor }, rotationZ: 90 };
  if (place === "right") return { position: { x: wall - env.y, y: y + env.x, z: floor }, rotationZ: -90 };
  if (place === "center") return { position: { x: -env.x / 2, y: 900, z: floor }, rotationZ: 0 };
  return { position: { x: -env.x / 2, y: y + 15, z: floor }, rotationZ: 0 };
}

/** Default placement of each type (bed pulls towards the cab, kitchen opens to the rear doors, cabinet on the left wall). */
export const DEFAULT_PLACE: Record<FurnitureType, KitPlace> = {
  slatBed: "front",
  rearKitchen: "rear",
  wheelArchCabinet: "left",
  coolerPullout: "right",
  storageBench: "left",
  campBox: "center",
};
