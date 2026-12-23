import { flapJoint } from "../core/flapJoint";
import { newId } from "../core/ids";
import { applyMode } from "../core/modes";
import { generateModeAnimation } from "../core/modeAnimation";
import type { BuildLayer, GroupNode, Joint, LivingMode, PartCategory, PartNode, Project } from "../core/model";
import { createProject, nextPartNo } from "../core/project";
import { numberLocale, tr } from "../core/i18n";

/**
 * Complete build-out presets for the Toyota Proace City L2 (panel van).
 *
 * Vehicle coordinates (mm): X across (0 = vehicle centre, left negative), Y along (0 = rear loading edge,
 * cargo area up to 2,167 mm), Z up (0 = cargo floor). All assemblies sit in the vehicle system without an
 * offset of their own; parts are created directly in vehicle coordinates.
 *
 * Shared assumptions (from the vehicle definition):
 *  - finished floor Z = 28 (butyl 2 + battens 10 × 40 with Armaflex 10 in between + poplar 12 + felt 4)
 *  - inner wall lining X = ±787 (butyl 2 + Armaflex 19 + poplar 4 + felt 3); furniture stays 6 mm in front (±781)
 *  - wheel arches with lining: |X| ≥ 599.5, Y 350–1,230, Z up to 315 (ESTIMATED ±150 mm → warnings are intended)
 *  - ceiling: butyl + Armaflex down to Z = 1,179, wooden slats Z 1,161–1,173
 *  - wall taper: above Z 950 the walls slope inwards (to ±699 at Z 1,155)
 *  - sliding door right Y 1,489–2,130 (ESTIMATED): standing furniture stays out of the clearance zone (X > 515)
 */

export type V3 = [number, number, number];

/** Options for reusing a base layout in a storage preset. */
interface BaseOptions {
  /** the dog's day and night places are added by the storage preset (skip the base layout's dog mat). */
  mika?: boolean;
  /** Rock'n'roll: storage platform with cross drawers instead of the dog cave. */
  podium?: boolean;
}

export type PresetId =
  | "klappsofa"
  | "laengssofa"
  | "rocknroll"
  | "festbett"
  | "boxen"
  | "baenke"
  | "querstau"
  | "laengsstau"
  | "baenkestau"
  | "rollrost"
  | "boxenstau"
  | "dinette"
  | "hochbett"
  | "tuerkueche"
  | "dachzelt"
  | "transportbox"
  | "draussen"
  | "sofaklapp";

export interface PresetInfo {
  id: PresetId;
  label: string;
  short: string;
}

export const PRESETS: PresetInfo[] = [
  { id: "klappsofa", label: tr("Sofa quer + Kamm-Bettauszug"), short: tr("Sofa in Fahrtrichtung, Bett zieht nachts nach vorne, Hund tagsüber vorne frei, nachts darunter") },
  { id: "laengssofa", label: tr("Längssofa links + Querauszug"), short: tr("Sofa an der linken Wand, Bett zieht nachts zur Seite, Hund rechts vorne an der Schiebetür") },
  { id: "rocknroll", label: tr("Rückbank mit Hundehöhle"), short: tr("Bank mit Klapplehne und Tisch, Hund hat eine feste Höhle vorne, Bett entsteht durch Umklappen") },
  { id: "festbett", label: tr("Sommer-Festbett für zwei"), short: tr("Bett 1,80 m bleibt immer gebaut, Sofa zur offenen Schiebetür, Heckküche und Garage für Stühle, Hund schläft im Fahrerhaus") },
  { id: "boxen", label: tr("Modulboxen ohne Löcher im Blech"), short: tr("Zwei Boxen und ein Klappbett, alles in 15 Minuten heraus, kein Fenster/Dach-Ausschnitt – günstigster Grundriss") },
  { id: "baenke", label: tr("Zwei Längsbänke + Hundegasse"), short: tr("Vier Sitzplätze gegenüber, Tischplatte wird nachts Einlegeplatte, Hund schläft im Gang unter dem Bett") },
  { id: "querstau", label: tr("Stauraum: Quersofa + Dachkantenschränke"), short: tr("„Sofa quer + Kamm-Bettauszug“ mit Schränken im Dacheinzug, Dachstaufach vorne, Wandtaschen; Hund tagsüber vorne frei, nachts auf der Brücke im Fahrerhaus") },
  { id: "laengsstau", label: tr("Stauraum: Längssofa + Apothekerauszug"), short: tr("Hochschrank hinter dem Fahrersitz mit Auszug über die volle Höhe, Dachkantenschränke; Hund tagsüber im Gang, nachts im Fahrerhaus") },
  { id: "baenkestau", label: tr("Stauraum: Zwei Bänke + Dachstaufach"), short: tr("Vier Sitzplätze, Schränke über dem Heckbett, Dachstaufach und Gepäcknetz; Hund tagsüber vorne zwischen den Bänken, nachts im Fahrerhaus") },
  { id: "rollrost", label: tr("Lange Bank + Rollrost"), short: tr("Bank für drei an der linken Wand, Rollrost wird nachts über den Gang gerollt; der Hund hat tagsüber den Gang, nachts das Fahrerhaus") },
  { id: "boxenstau", label: tr("Modulboxen + Stauraum ohne Löcher"), short: tr("„Modulboxen ohne Löcher im Blech“ ohne Blechausschnitt, dazu Faltkisten hinter den Radkästen, Kletttaschen, Gepäcknetz; Hundebrücke im Fahrerhaus") },
  { id: "dinette", label: tr("Dinette mit Stauraum-Podest"), short: tr("Rückbank mit Klapplehne, vorne ein Podest mit zwei Querschubladen zur Schiebetür; der Hund liegt tagsüber unter dem Tisch, nachts im Fahrerhaus") },
  { id: "hochbett", label: tr("Hochbett mit Garage + Hundehöhle"), short: tr("Bett auf 56 cm bleibt gebaut, darunter Küche, Kühlbox und Powerstation auf Auszügen; abends nur das Fußteil einlegen, der Hund schläft in der Höhle darunter") },
  { id: "tuerkueche", label: tr("Türküche + Hochklapp-Fußteil"), short: tr("Küche fährt aus der Schiebetür, gekocht wird draußen; das Fußteil klappt tagsüber hoch und ist die Lehne, hinten Kleiderschubladen") },
  { id: "dachzelt", label: tr("Dachzelt + Laderaum als Lager"), short: tr("Ihr schlaft im Hartschalen-Dachzelt (1 Minute auf), innen Küche, Regal, Sitzkiste und nachts der ganze Boden für den Hund – über 4.000 €") },
  { id: "transportbox", label: tr("Hunde-Transportbox + Kisten"), short: tr("Der Hund fährt tagsüber in einer Alu-Klappbox, nachts liegt sie flach unter dem Fußteil; Euroboxen und Powerstation im Alu-Gestell unter dem Bett") },
  { id: "draussen", label: tr("Draußen wohnen: Küchenkiste + Markise"), short: tr("Küchenkiste steht tagsüber draußen unter der Markise, nachts unter dem Fußteil; Außendusche, Kleiderschubladen im Heck") },
  { id: "sofaklapp", label: tr("Klappsofa zur Schiebetür + Hundegasse"), short: tr("Die linke Betthälfte klappt tagsüber hoch und wird zur Sofalehne mit Blick aus der Schiebetür; an der linken Wand bleibt eine Gasse für den Hund") },
];

/** Presets without any cut-out in the body (no roof vent, no windows). */
export const NO_BODY_HOLES: readonly PresetId[] = ["boxen", "boxenstau"];

/** Presets without a roof vent (no body holes, or the roof carries a tent). */
export const NO_ROOF_VENT: readonly PresetId[] = [...NO_BODY_HOLES, "dachzelt"];

/** Presets where the bed is not at the usual 50 cm: raised bed (13) and roof tent (15). */
export const BED_TOP_MAX: Partial<Record<PresetId, number>> = { hochbett: 700, dachzelt: 1500 };

/** Storage presets that plan the dog's day and night places explicitly. */
export const STORAGE_PRESETS: readonly PresetId[] = ["querstau", "laengsstau", "baenkestau", "rollrost", "boxenstau", "dinette"];

/** Summer presets 13–18: storage first, the simplest possible conversion, the dog's places by day and night. */
export const SUMMER_PRESETS: readonly PresetId[] = ["hochbett", "tuerkueche", "dachzelt", "transportbox", "draussen", "sofaklapp"];

export const FF = 28; // finished floor
export const XW = 781; // half usable width for furniture (6 mm in front of the wall lining)
const XM = 594; // half width of the rear module (between the wheel arches)
export const Y0 = 66; // furniture starts here at the rear (rear pillars 60 mm + air)
const BED_Z = 382; // underside of slats/bed board
const BED_TOP = 400; // top of bed board
const T = 15; // carcass board thickness (poplar)
export const TABLE_Z = 700; // underside of table top in day mode (seat approx. 47–50 cm → table 72 cm)

/** Creates groups and parts directly in vehicle coordinates (shared with the layout composer). */
export class Builder {
  constructor(readonly p: Project) {}

  group(name: string, parentId: string | null, joint?: Joint, extra: Partial<GroupNode> = {}): GroupNode {
    const g: GroupNode = {
      id: newId("g"),
      type: "group",
      name,
      parentId,
      transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } },
      visible: true,
      locked: false,
      ...(joint ? { joint } : {}),
      ...extra,
    };
    this.p.nodes.push(g);
    return g;
  }

  part(
    parentId: string,
    name: string,
    min: V3,
    size: V3,
    materialId: string,
    o: { category?: PartCategory; productId?: string; isHandle?: boolean; modeOnly?: LivingMode; edges?: boolean } = {},
  ): PartNode {
    const [sx, sy, sz] = size;
    const axis = sz <= sx && sz <= sy ? "z" : sx <= sy ? "x" : "y";
    const n: PartNode = {
      id: newId("p"),
      type: "part",
      name,
      parentId,
      partNo: nextPartNo(this.p),
      category: o.category ?? (o.productId ? "solid" : "panel"),
      transform: { position: { x: min[0], y: min[1], z: min[2] }, rotation: { x: 0, y: 0, z: 0 } },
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
    };
    this.p.nodes.push(n);
    return n;
  }
}

/* ---------- Drawers in any direction ---------- */

/** Reference frame of a drawer: front plane f, opening direction dir. u = width, v = depth into the carcass, w = height (Z). */
interface Frame {
  dir: "-Y" | "+Y" | "+X" | "-X";
  f: number;
}

function box(fr: Frame, u0: number, v0: number, w0: number, su: number, sv: number, sw: number): { min: V3; size: V3 } {
  switch (fr.dir) {
    case "-Y":
      return { min: [u0, fr.f + v0, w0], size: [su, sv, sw] };
    case "+Y":
      return { min: [u0, fr.f - v0 - sv, w0], size: [su, sv, sw] };
    case "+X":
      return { min: [fr.f - v0 - sv, u0, w0], size: [sv, su, sw] };
    case "-X":
      return { min: [fr.f + v0, u0, w0], size: [sv, su, sw] };
  }
}

function axisOf(fr: Frame) {
  return fr.dir === "-Y" ? { x: 0, y: -1, z: 0 } : fr.dir === "+Y" ? { x: 0, y: 1, z: 0 } : fr.dir === "-X" ? { x: -1, y: 0, z: 0 } : { x: 1, y: 0, z: 0 };
}

type Adder = (name: string, u0: number, v0: number, w0: number, su: number, sv: number, sw: number, mat: string, o?: { productId?: string; category?: PartCategory }) => void;

/**
 * Drawer on full-extension slides between u0..u1 (clear opening) and w0..w1 (height of the opening).
 * kind "box": drawer box with sides; "tray": pull-out base with a low front (e.g. for the power station).
 * contents: content in the box's system (u as the opening, v from the inside of the front, w from the top of the box floor).
 */
function drawer(
  b: Builder,
  parentId: string,
  name: string,
  fr: Frame,
  u0: number,
  u1: number,
  w0: number,
  w1: number,
  depth: number,
  ext: number,
  o: { kind?: "box" | "tray"; boxH?: number; contents?: (add: Adder, inner: { u0: number; u1: number; v0: number; v1: number; w: number }) => void } = {},
): GroupNode {
  const kind = o.kind ?? "box";
  const put = (pid: string, n: string, u: number, v: number, w: number, su: number, sv: number, sw: number, mat: string, extra: Parameters<Builder["part"]>[5] = {}) => {
    const r = box(fr, u, v, w, su, sv, sw);
    return b.part(pid, n, r.min, r.size, mat, extra);
  };
  // Slides (fixed to the carcass)
  put(parentId, `Vollauszug links – ${name}`, u0, 20, w0 + 18, 12.5, depth - 10, 45, "steel", { category: "hardware" });
  put(parentId, `Vollauszug rechts – ${name}`, u1 - 12.5, 20, w0 + 18, 12.5, depth - 10, 45, "steel", { category: "hardware" });
  const g = b.group(name, parentId, { type: "prismatic", axis: axisOf(fr), pivot: { x: 0, y: 0, z: 0 }, min: 0, max: ext, value: 0, label: "Auszug" });
  const fw0 = w0 + 2;
  const fh = w1 - w0 - 4;
  const frontH = kind === "tray" ? Math.min(110, fh) : fh;
  put(g.id, `Front ${name}`, u0 + 2, 0, fw0, u1 - u0 - 4, 15, frontH, "poplar", { edges: true });
  const bu0 = u0 + 13;
  const bu1 = u1 - 13;
  const bd = depth - 15;
  const bh = Math.min(o.boxH ?? fh - 30, fh - 10);
  let floorTop: number;
  if (kind === "box") {
    put(g.id, `Zarge links ${name}`, bu0, 15, w0 + 12, 12, bd, bh, "birch");
    put(g.id, `Zarge rechts ${name}`, bu1 - 12, 15, w0 + 12, 12, bd, bh, "birch");
    put(g.id, `Hinterstück ${name}`, bu0 + 12, 15 + bd - 12, w0 + 12, bu1 - bu0 - 24, 12, bh, "birch");
    put(g.id, `Boden ${name}`, bu0 + 12, 15, w0 + 12, bu1 - bu0 - 24, bd - 12, 9, "birch");
    floorTop = w0 + 21;
    o.contents?.(
      (n, u, v, w, su, sv, sw, mat, ex = {}) => void put(g.id, n, u, 15 + v, floorTop + w, su, sv, sw, mat, ex),
      { u0: bu0 + 12, u1: bu1 - 12, v0: 0, v1: bd - 12, w: bh - 9 },
    );
  } else {
    put(g.id, `Auszugsboden ${name}`, bu0, 15, w0 + 12, bu1 - bu0, bd, 15, "birch");
    put(g.id, `Anschlagleiste ${name}`, bu0, 15 + bd - 15, w0 + 27, bu1 - bu0, 15, 40, "birch");
    floorTop = w0 + 27;
    o.contents?.(
      (n, u, v, w, su, sv, sw, mat, ex = {}) => void put(g.id, n, u, 15 + v, floorTop + w, su, sv, sw, mat, ex),
      { u0: bu0, u1: bu1, v0: 0, v1: bd - 15, w: fh },
    );
  }
  const gw = Math.min(140, (u1 - u0) * 0.4);
  put(g.id, `Griff ${name}`, (u0 + u1) / 2 - gw / 2, -12, fw0 + frontH - 40, gw, 12, 14, "alu", { category: "hardware", isHandle: true });
  return g;
}

/* ---------- Shared build-out modules ---------- */

export function presetLayers(): BuildLayer[] {
  return [
    { id: "butyl-floor", label: tr("Alubutyl Boden (Teilflächen)"), zone: "floor", thickness: 2, materialId: "alubutyl", enabled: true, visible: true },
    { id: "ins-floor", label: tr("Unterkonstruktion: Latten 10 × 40 mm + Armaflex AF 10 mm dazwischen"), zone: "floor", thickness: 10, materialId: "armaflex", battens: { width: 40, spacing: 400, materialId: "spruce" }, enabled: true, visible: true },
    { id: "floorboard", label: tr("Bodenplatte Pappel 12 mm"), zone: "floor", thickness: 12, materialId: "poplar", enabled: true, visible: true },
    { id: "felt-floor", label: tr("Bodenfilz hell 4 mm"), zone: "floor", thickness: 4, materialId: "felt-light", enabled: true, visible: true },
    { id: "butyl-wall", label: tr("Alubutyl Wand (Teilflächen)"), zone: "wall", thickness: 2, materialId: "alubutyl", enabled: true, visible: true },
    { id: "ins-wall", label: tr("Armaflex AF 19 mm Wand"), zone: "wall", thickness: 19, materialId: "armaflex", enabled: true, visible: true },
    { id: "lining-wall", label: tr("Wandverkleidung Pappel 4 mm"), zone: "wall", thickness: 4, materialId: "poplar", enabled: true, visible: true },
    { id: "felt-wall", label: tr("Wandfilz hell 3 mm"), zone: "wall", thickness: 3, materialId: "felt-light", enabled: true, visible: true },
    { id: "butyl-roof", label: tr("Alubutyl Dach (Teilflächen)"), zone: "ceiling", thickness: 2, materialId: "alubutyl", enabled: true, visible: true, curved: false },
    { id: "ins-roof", label: tr("Armaflex AF 19 mm Dach"), zone: "ceiling", thickness: 19, materialId: "armaflex", enabled: true, visible: true, curved: false },
    { id: "arch-lining", label: tr("Radkasten: Alubutyl + Armaflex 10 + Filz"), zone: "wheelarch", thickness: 15, materialId: "felt-light", enabled: true, visible: true },
  ];
}

/** Wooden slat ceiling with a cut-out for the roof vent, LED strips, roof vent inside and outside. */
export function ceilingAndHatch(b: Builder, withHatch = true) {
  const g = b.group(withHatch ? "Decke: Holzlamellen + Dachhaube" : "Decke: Holzlamellen (ohne Dachausschnitt)", null);
  const hatch = withHatch ? { x0: -240, x1: 240, y0: 1280, y1: 1760 } : { x0: 0, x1: 0, y0: 0, y1: 0 };
  for (let i = -6; i <= 6; i++) {
    const c = i * 100;
    const x0 = c - 45;
    const cut = withHatch && x0 + 90 > hatch.x0 && x0 < hatch.x1;
    const spans: [number, number][] = cut ? [[Y0, hatch.y0 - 6], [hatch.y1 + 6, 2150]] : [[Y0, 2150]];
    for (const [ya, yb] of spans) b.part(g.id, `Deckenlamelle Eiche ${i + 7}`, [x0, ya, 1161], [90, yb - ya, 12], "oak");
  }
  for (const x of [-253, 247]) b.part(g.id, "LED-Band warmweiß (in Lamellenfuge)", [x, 120, 1166], [6, 2000, 4], "plastic", { category: "hardware" });
  if (!withHatch) return;
  // Inner frame of the roof vent (blind + fly screen); the vent itself sits outside on the roof
  const hg = b.group("Dachhaube Berger Plus Fan 40 × 40", g.id);
  b.part(hg.id, "Innenrahmen Dachhaube hinten", [hatch.x0, hatch.y0, 1145], [hatch.x1 - hatch.x0, 40, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Innenrahmen Dachhaube vorne", [hatch.x0, hatch.y1 - 40, 1145], [hatch.x1 - hatch.x0, 40, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Innenrahmen Dachhaube links", [hatch.x0, hatch.y0 + 40, 1145], [40, hatch.y1 - hatch.y0 - 80, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Innenrahmen Dachhaube rechts", [hatch.x1 - 40, hatch.y0 + 40, 1145], [40, hatch.y1 - hatch.y0 - 80, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Fliegengitter/Verdunkelungsrollo", [hatch.x0 + 40, hatch.y0 + 40, 1166], [hatch.x1 - hatch.x0 - 80, hatch.y1 - hatch.y0 - 80, 4], "felt-light", { category: "hardware" });
  // Outer part (hood, 593 × 450, 127 mm above the roof) between the roof rail cross bars
  b.part(hg.id, "Dachhaube Berger Plus Fan (außen)", [-225, 1520 - 296.5, 1253], [450, 593, 127], "plastic", { productId: "berger-plus-fan-40" });
}

/** Hinged windows left and right (above the sleeping area, wall section behind the sliding door). */
export function windows(b: Builder, o: { zRight?: number } = {}) {
  const g = b.group("Aufstellfenster links + rechts", null);
  const y0 = 420;
  const y1 = y0 + 527;
  for (const side of [-1, 1] as const) {
    const z0 = side > 0 && o.zRight ? o.zRight : 560;
    const z1 = z0 + 327;
    const xi = side < 0 ? -XW : XW - 10; // inner frame 10 mm thick
    const lbl = side < 0 ? "links" : "rechts";
    b.part(g.id, `Fensterrahmen oben ${lbl}`, [xi, y0, z1 - 30], [10, y1 - y0, 30], "plastic", { category: "hardware" });
    b.part(g.id, `Fensterrahmen unten ${lbl}`, [xi, y0, z0], [10, y1 - y0, 30], "plastic", { category: "hardware" });
    b.part(g.id, `Fensterrahmen hinten ${lbl}`, [xi, y0, z0 + 30], [10, 30, z1 - z0 - 60], "plastic", { category: "hardware" });
    b.part(g.id, `Fensterrahmen vorne ${lbl}`, [xi, y1 - 30, z0 + 30], [10, 30, z1 - z0 - 60], "plastic", { category: "hardware" });
    b.part(g.id, `Ausstellfenster ${lbl} (Scheibe)`, [side < 0 ? -XW : XW - 4, y0 + 30, z0 + 30], [4, y1 - y0 - 60, z1 - z0 - 60], "glass", { productId: "reimo-rw-style-500x300" });
  }
}

/**
 * Rear module between the wheel arches (Y0 … yEnd) with rear kitchen:
 *  - left: double drawer for cooking (induction on top, pots below)
 *  - centre: sink drawer (sink, 10 l fresh water, 5 l grey water, pump)
 *  - right: two pantry drawers on top of each other
 * backY is the Y position of the back wall of the rear drawers.
 */
function rearKitchen(b: Builder, g: GroupNode, yEnd: number, backY: number) {
  const id = g.id;
  const { fr, zIn0, zIn1, cols, depth, zMid } = rearCarcass(b, id, yEnd, backY);
  drawer(b, id, "Topfschublade", fr, cols.k[0], cols.k[1], zIn0, zMid, depth, depth - 40);
  drawer(b, id, "Kochfeld-Auszug (Doppelauszug oben)", fr, cols.k[0], cols.k[1], zMid + 4, zIn1, depth, depth - 40, {
    boxH: 70,
    contents: (add, inn) => add("Induktionskochfeld 1 Zone (≤ 1.000 W)", (inn.u0 + inn.u1) / 2 - 145, 30, 0, 290, 340, 55, "plastic", { productId: "induction-1zone-1000" }),
  });
  drawer(b, id, "Spülenauszug", fr, cols.s[0], cols.s[1], zIn0, zIn1, depth, depth - 40, {
    contents: (add, inn) => {
      const cu = (inn.u0 + inn.u1) / 2;
      add("Spüle Ø 260 mit Klapphahn", cu - 140, 20, inn.w - 140, 280, 280, 140, "stainless", { productId: "sink-round-260" });
      add("Grauwasser 5 l", cu - 125, 40, 0, 250, 190, 150, "plastic", { productId: "canister-5l-grey" });
      add("Frischwasser 10 l", cu - 95, 320, 0, 190, 300, 270, "plastic", { productId: "canister-10l" });
      add("12-V-Tauchpumpe + Schlauch", cu + 100, 330, 0, 40, 60, 120, "plastic", { category: "hardware" });
    },
  });
  drawer(b, id, "Vorratsschublade unten", fr, cols.d[0], cols.d[1], zIn0, zMid, depth, depth - 40);
  drawer(b, id, "Vorratsschublade oben", fr, cols.d[0], cols.d[1], zMid + 4, zIn1, depth, depth - 40);
  rearSideCompartments(b, id, yEnd);
}

/** Carcass of the rear module between the wheel arches (three columns, drawers towards the rear doors). */
function rearCarcass(b: Builder, id: string, yEnd: number, backY: number) {
  const fr: Frame = { dir: "-Y", f: Y0 };
  b.part(id, "Boden Heckmodul", [-XM, Y0, FF], [2 * XM, yEnd - Y0, T], "poplar");
  b.part(id, "Seite links Heckmodul", [-XM, Y0, FF + T], [T, yEnd - Y0, BED_Z - FF - T], "poplar", { edges: true });
  b.part(id, "Seite rechts Heckmodul", [XM - T, Y0, FF + T], [T, yEnd - Y0, BED_Z - FF - T], "poplar", { edges: true });
  const zIn0 = FF + T;
  const zIn1 = BED_Z;
  const cols = { k: [-XM + T, -214] as const, s: [-199, 176] as const, d: [191, XM - T] as const };
  b.part(id, "Mittelwand Küche/Spüle", [-214, Y0, zIn0], [T, backY - Y0, zIn1 - zIn0], "poplar", { edges: true });
  b.part(id, "Mittelwand Spüle/Vorrat", [176, Y0, zIn0], [T, backY - Y0, zIn1 - zIn0], "poplar", { edges: true });
  b.part(id, "Rückwand Heckauszüge", [-XM + T, backY, zIn0], [2 * XM - 2 * T, T, zIn1 - zIn0], "poplar");
  return { fr, zIn0, zIn1, cols, depth: backY - Y0 - 8, zMid: 245 };
}

/** Compartments behind the wheel arches (under the sleeping area) and the wall ledges carrying the bed above the arches. */
function rearSideCompartments(b: Builder, id: string, yEnd: number) {
  for (const side of [-1, 1] as const) {
    const x0 = side < 0 ? -XW : 600;
    const lbl = side < 0 ? "links" : "rechts";
    b.part(id, `Staufach hinter Radkasten ${lbl} – Boden`, [x0, Y0, FF], [XW - 600, 330 - Y0, T], "poplar");
    b.part(id, `Staufach hinter Radkasten ${lbl} – Front`, [x0, 330, FF + T], [XW - 600, T, 250], "poplar", { edges: true });
  }
  for (const side of [-1, 1] as const) b.part(id, `Auflageleiste Wand ${side < 0 ? "links" : "rechts"}`, [side < 0 ? -XW : XW - 40, Y0, BED_Z - 40], [40, yEnd - Y0, 40], "poplar");
}

/** X position of bed slat k (slats run lengthwise, pitch 71 mm). */
function slatX(k: number): number {
  return -XW + 71 * k;
}

export function tableOnWallRail(b: Builder, name: string, side: -1 | 1, y0: number, y1: number, depth: number) {
  const g = b.group(name, null);
  const xr = side < 0 ? -XW : XW - 6;
  b.part(g.id, "Tischschiene hinten", [xr, y0 - 20, 600], [6, 20, 340], "alu", { category: "hardware" });
  b.part(g.id, "Tischschiene vorne", [xr, y1, 600], [6, 20, 340], "alu", { category: "hardware" });
  const t = b.group("Tisch (Tag: Esshöhe, Nacht: oben eingehängt)", g.id, { type: "prismatic", axis: { x: 0, y: 0, z: 1 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: 200, value: 0, label: "Höhe", modes: { day: 0, night: 200 } });
  const x0 = side < 0 ? -XW + 6 : XW - 6 - depth;
  b.part(t.id, "Tischplatte Eiche", [x0, y0, TABLE_Z], [depth, y1 - y0, 18], "oak", { edges: true });
  b.part(t.id, "Tischhalter hinten", [side < 0 ? -XW + 6 : XW - 46, y0, TABLE_Z - 42], [40, 20, 42], "alu", { category: "hardware" });
  b.part(t.id, "Tischhalter vorne", [side < 0 ? -XW + 6 : XW - 46, y1 - 20, TABLE_Z - 42], [40, 20, 42], "alu", { category: "hardware" });
}

/* ---------- Preset 1: cross sofa + comb bed pull-out ---------- */

function buildKlappsofa(b: Builder, o: BaseOptions = {}) {
  const yEnd = 1060;
  const g = b.group("Heckmodul mit Küche, Powerstation und Bettauszug", null);
  rearKitchen(b, g, yEnd, 740);
  const id = g.id;
  // Front part of the module (access from the front / sliding door)
  b.part(id, "Trennwand Heckauszüge/Frontfächer", [-XM + T, 740 + T, FF + T], [2 * XM - 2 * T, T, BED_Z - FF - T], "poplar");
  b.part(id, "Seitenwand Powerstation-Fach", [-550, 770, FF + T], [T, yEnd - 770, 338 - FF - T], "poplar", { edges: true });
  b.part(id, "Trennwand Frontfächer", [-150, 770, FF + T], [T, yEnd - 770, 338 - FF - T], "poplar", { edges: true });
  b.part(id, "Seitenwand Hundeschublade", [535, 770, FF + T], [T, yEnd - 770, 338 - FF - T], "poplar", { edges: true });
  b.part(id, "Querriegel oben Frontfächer", [-XM + T, yEnd - 40, 340], [2 * XM - 2 * T, 40, BED_Z - 340], "poplar");
  const ff: Frame = { dir: "+Y", f: yEnd };
  drawer(b, id, "Powerstation-Auszug", ff, -535, -150, FF + T, 338, 280, 300, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 25, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler", [-420, 771, FF + T + 60], [140, 5, 90], "plastic", { category: "hardware" });
  drawer(b, id, "Hundeschublade (Futter, Leine, Napf)", ff, -135, 535, FF + T, 338, 270, 250);
  b.part(id, "USB-C-Ladebuchsen (2×) + Schalter", [300, yEnd - 4, 345], [120, 4, 30], "plastic", { category: "hardware" });
  // fixed slats (even positions) and comb pull-out (odd positions)
  for (let k = 0; k < 22; k += 2) b.part(id, `Bettlamelle fest ${k / 2 + 1}`, [slatX(k), Y0, BED_Z], [69, yEnd - Y0, BED_TOP - BED_Z], "birch");
  const ext = b.group("Bettauszug (Kamm, nachts 800 mm nach vorne)", id, { type: "prismatic", axis: { x: 0, y: 1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: 800, value: 0, label: "Bettauszug", modes: { day: 0, night: 800 } });
  for (let k = 1; k < 22; k += 2) b.part(ext.id, `Bettlamelle Auszug ${(k + 1) / 2}`, [slatX(k), 280, BED_Z], [69, 800, BED_TOP - BED_Z], "birch");
  b.part(ext.id, "Auszug-Querholm vorne", [-775, yEnd + 2, 342], [1550, 18, 40], "birch", { edges: true });
  for (const x of [-590, 550]) b.part(ext.id, "Auszug-Stützfuß (Filzgleiter)", [x, yEnd + 2, FF + 2], [40, 18, 342 - FF - 2], "birch");
  // Cushions: day = seat + two back cushions, night = mattress in 3 parts (each left/right)
  for (const [x0, w] of [[-XW, 780], [-XW + 782, 780]] as const) {
    b.part(id, "Sitzpolster", [x0, 475, BED_TOP], [w, 605, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  }
  for (const [x0, w] of [[-735, 734], [1, 734]] as const) {
    b.part(id, "Rückenpolster vorne (stehend)", [x0, 375, BED_TOP], [w, 100, 605], "cushion-olive", { category: "solid", modeOnly: "day" });
    b.part(id, "Rückenpolster hinten (stehend)", [x0, 270, BED_TOP], [w, 100, 605], "cushion-olive", { category: "solid", modeOnly: "day" });
  }
  // Part 3 lies on the pull-out (moves with it; at night it may reach into the sliding door area, the door is closed then)
  const segs: [number, number, string][] = [[Y0, 671, id], [671, 1276, id], [1276 - 800, 1880 - 800, ext.id]];
  for (const [ya, yb, pid] of segs)
    for (const [x0, w] of [[-XW, 780], [-XW + 782, 780]] as const) b.part(pid, "Matratze Kaltschaum 10 cm", [x0, ya, BED_TOP], [w, yb - ya - 1, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  // Dog place in front during the day (storage presets plan the dog's places separately)
  if (!o.mika) {
    const dog = b.group("Hundeplatz vorne (Boden frei)", null);
    b.part(dog.id, "Hundematte 100 × 28 cm (Platz geht bis zur Sitzreihe)", [-500, 1884, FF], [1000, 280, 20], "felt-light", { category: "solid" });
  }
  tableOnWallRail(b, "Tisch an Wandschiene links", -1, 1150, 1650, 480);
}

/* ---------- Preset 2: longitudinal sofa left + cross pull-out ---------- */

function buildLaengssofa(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });

  // Sofa along the left wall
  const s = b.group("Längssofa links mit Querauszug", null);
  const sy0 = 766;
  const sy1 = 1866;
  const sx1 = -205;
  // Above the wheel arch (up to Y 1,236) the sofa is narrower at the bottom: carcass starts at X −594
  const ya = 1236;
  b.part(s.id, "Boden Sofa über Radkasten", [-XM, sy0, FF], [sx1 + XM, ya - sy0, T], "poplar");
  b.part(s.id, "Boden Sofa", [-XW, ya, FF], [sx1 + XW, sy1 - ya, T], "poplar");
  b.part(s.id, "Radkastenseite Sofa", [-XM, sy0, FF + T], [T, ya - sy0, BED_Z - FF - T], "poplar");
  b.part(s.id, "Wandseite Sofa", [-XW, ya, FF + T], [T, sy1 - ya, BED_Z - FF - T], "poplar");
  b.part(s.id, "Stirnseite hinten Sofa", [-XM + T, sy0, FF + T], [sx1 + XM - T, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Stirnseite vorne Sofa", [-XW + T, sy1 - T, FF + T], [sx1 + XW - T, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Mittelwand Sofa", [-XW + T, 1308, FF + T], [sx1 + XW - T, T, BED_Z - FF - T], "poplar");
  b.part(s.id, "Frontriegel oben Sofa", [sx1 - T, sy0 + T, 340], [T, sy1 - sy0 - 2 * T, BED_Z - 340], "poplar", { edges: true });
  const fr: Frame = { dir: "+X", f: sx1 };
  // Trims in front of the pull-out's support feet
  b.part(s.id, "Blende hinten Sofa", [sx1 - T, sy0 + T, FF + T], [T, 45, 340 - FF - T], "poplar", { edges: true });
  b.part(s.id, "Blende vorne Sofa", [sx1 - T, sy1 - T - 45, FF + T], [T, 45, 340 - FF - T], "poplar", { edges: true });
  drawer(b, s.id, "Sofaschublade hinten", fr, sy0 + T + 45, 1308, FF + T, 336, 370, 330);
  drawer(b, s.id, "Powerstation-Auszug (Sofa vorne, zur Schiebetür)", fr, 1323, sy1 - T - 45, FF + T, 336, 500, 420, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(s.id, "Landstrom-FI/LS + 12-V-Sicherungsverteiler", [-XW + T, 1360, FF + T + 30], [40, 260, 200], "plastic", { category: "hardware" });
  b.part(s.id, "XT60-/12-V-Schnellkupplung", [-XW + T, 1680, FF + T + 60], [10, 140, 90], "plastic", { category: "hardware" });
  const n = 15;
  const pitch = (sy1 - sy0) / n;
  for (let i = 0; i < n; i += 2) b.part(s.id, `Sofalamelle fest ${i / 2 + 1}`, [-XW, sy0 + i * pitch, BED_Z], [XW - 181, pitch - 2, BED_TOP - BED_Z], "birch");
  const ext = b.group("Querauszug (nachts 600 mm zur Fahrzeugmitte)", s.id, { type: "prismatic", axis: { x: 1, y: 0, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: 600, value: 0, label: "Bettauszug", modes: { day: 0, night: 600 } });
  for (let i = 1; i < n; i += 2) b.part(ext.id, `Sofalamelle Auszug ${(i + 1) / 2}`, [-775, sy0 + i * pitch, BED_Z], [594, pitch - 2, BED_TOP - BED_Z], "birch");
  b.part(ext.id, "Auszug-Längsholm", [-199, sy0 + 4, 342], [18, sy1 - sy0 - 8, 40], "birch", { edges: true });
  for (const y of [sy0 + 4, sy1 - 44]) b.part(ext.id, "Auszug-Stützfuß (Filzgleiter)", [-199, y, FF + 2], [18, 40, 342 - FF - 2], "birch");
  // Cushions
  b.part(s.id, "Sitzpolster Sofa", [-663, sy0 + 6, BED_TOP], [482, sy1 - sy0 - 12, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  b.part(s.id, "Rückenpolster Sofa (an der Wand)", [-765, sy0 + 6, BED_TOP], [100, sy1 - sy0 - 12, 580], "cushion-olive", { category: "solid", modeOnly: "day" });
  b.part(s.id, "Matratze Sofa Kaltschaum 10 cm", [-XW, sy0, BED_TOP], [600, sy1 - sy0, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  b.part(s.id, "Matratze Auszug Kaltschaum 10 cm", [-175, sy0, BED_TOP], [594, sy1 - sy0, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  // Right side box: sleeping surface over the wheel arch, open shoe shelf towards the sliding door
  sideBoxRight(b);

  tableOnWallRail(b, "Tisch an Wandschiene rechts", 1, 1080, 1440, 544);
}

/* ---------- Preset 3: rear-facing bench with folding backrest + dog cave ---------- */

function buildRocknroll(b: Builder, o: BaseOptions = {}) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });

  // Bench (facing rearwards), the backrest folds forward onto the dog cave at night
  const bx0 = -XW;
  const bx1 = 509;
  const by0 = 1236; // behind the wheel arch
  const by1 = 1716;
  const s = b.group("Sitzbank mit Klapplehne und Powerstation", null);
  b.part(s.id, "Boden Bank", [bx0, by0, FF], [bx1 - bx0, by1 - by0, T], "poplar");
  b.part(s.id, "Wandseite Bank", [bx0, by0, FF + T], [T, by1 - by0, BED_Z - FF - T], "poplar");
  b.part(s.id, "Vorderwand Bank (zur Hundehöhle)", [bx0 + T, by1 - T, FF + T], [bx1 - bx0 - T, T, BED_Z - FF - T], "poplar");
  b.part(s.id, "Trennwand Schubladen", [-270, by0, FF + T], [T, by1 - by0 - T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Trennwand Powerstation", [225, by0, FF + T], [T, by1 - by0 - T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Sitzplatte", [bx0, by0, BED_Z], [bx1 - bx0, by1 - by0, BED_TOP - BED_Z], "birch", { edges: true });
  const fr: Frame = { dir: "-Y", f: by0 };
  b.part(s.id, "Blende links Bank (Radkasten)", [-XM, by0, FF + T], [T, by1 - by0 - T, BED_Z - FF - T], "poplar", { edges: true });
  drawer(b, s.id, "Bankschublade links", fr, -XM + T, -270, FF + T, 336, 440, 380);
  drawer(b, s.id, "Bankschublade Mitte", fr, -255, 225, FF + T, 336, 440, 380);
  drawer(b, s.id, "Powerstation-Auszug (zur Schiebetür)", { dir: "+X", f: bx1 }, by0 + 15, by1 - T, FF + T, BED_Z - 2, 260, 250, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 10, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(s.id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler", [241, by0 + 40, FF + T + 100], [5, 160, 90], "plastic", { category: "hardware" });
  b.part(s.id, "Sitzpolster", [bx0, by0, BED_TOP], [bx1 - bx0, 382, 100], "cushion-sand", { category: "solid" });
  b.part(s.id, "Füllpolster (nachts zwischen Sitz und Lehne)", [bx0, by0 + 383, BED_TOP], [bx1 - bx0, by1 - by0 - 383, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  const pivotZ = BED_TOP + 1;
  const back = b.group("Klapplehne (nachts nach vorne)", s.id, { type: "revolute", axis: { x: -1, y: 0, z: 0 }, pivot: { x: 0, y: by1, z: pivotZ }, min: 0, max: 90, value: 0, label: "Lehne", modes: { day: 0, night: 90 } });
  b.part(back.id, "Lehnenplatte", [bx0 + 6, by1 - 18, pivotZ], [bx1 - bx0 - 12, 18, 420], "birch", { edges: true });
  b.part(back.id, "Rückenpolster (nachts Matratze)", [bx0 + 6, by1 - 98, pivotZ], [bx1 - bx0 - 12, 80, 420], "cushion-olive", { category: "solid" });

  // Dog cave: shelf by day, support for the folded backrest at night.
  // The storage variant turns it into a platform with two cross drawers towards the sliding door.
  const hy0 = by1 + 6;
  const hy1 = by1 + 426; // ends 5 mm in front of the left B-pillar
  if (o.podium) storagePodium(b, bx0 + 6, bx1, hy0, hy1);
  else {
    const h = b.group("Hundehöhle (Ablage / Bettauflage)", null);
    b.part(h.id, "Deckplatte Hundehöhle", [bx0 + 6, hy0, BED_Z], [bx1 - bx0 - 6, hy1 - hy0, BED_TOP - BED_Z], "birch", { edges: true });
    for (const x of [bx0 + 6, bx1 - 40]) for (const y of [hy0, hy1 - 40]) b.part(h.id, "Stützfuß Hundehöhle", [x, y, FF], [40, 40, BED_Z - FF], "birch");
    b.part(h.id, "Hundematte 110 × 55 cm", [-700, hy0 + 48, FF], [1100, 500, 20], "felt-light", { category: "solid" });
  }

  // Table between kitchen and bench: table by day, bed board at night
  const t = b.group("Tisch / Bettplatte zwischen Küche und Bank", null);
  // At night the board rests on ledges at the rear module and bench, by day on two plug-in legs
  b.part(t.id, "Auflageleiste Heckmodul", [-560, 760, BED_Z - 30], [1120, 12, 30], "birch");
  b.part(t.id, "Auflageleiste Bank", [-560, by0 - 12, BED_Z - 30], [1120, 12, 30], "birch");
  // Plug-in legs line up with the bench dividers so the drawers open freely
  // Storage variant: left leg in line with the arch trim, so the dog gets the floor under the table
  const legs: (readonly [number, number])[] = o.podium ? [[-594, 15], [228, 30]] : [[-270, 15], [228, 30]];
  for (const [x, w] of legs) b.part(t.id, "Steckbein Tisch (nachts in der Bank verstaut)", [x, 943, FF], [w, 40, TABLE_Z - FF], "alu", { category: "hardware", modeOnly: "day" });
  const drop = TABLE_Z - BED_Z;
  const tj = b.group("Tisch (Tag oben, Nacht auf Betthöhe)", t.id, { type: "prismatic", axis: { x: 0, y: 0, z: -1 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: drop, value: 0, label: "Absenken", modes: { day: 0, night: drop } });
  b.part(tj.id, "Tischplatte Eiche", [-765, 774, TABLE_Z], [1530, by0 - 12 - 2 - 774, 18], "oak", { edges: true });
  b.part(t.id, "Polster Tischfeld (nachts)", [-XW, 774, BED_TOP], [2 * XW, by0 - 774 - 14, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
}

/** Part that sits in a different place per living mode (e.g. table top up by day, bed board at night). */
export function movePerMode(n: PartNode, day: V3, night: V3) {
  const t = (v: V3) => ({ position: { x: v[0], y: v[1], z: v[2] }, rotation: { x: 0, y: 0, z: 0 } });
  n.modeTransforms = { day: t(day), night: t(night) };
  n.transform = t(day);
}

/* ---------- Preset 4: fixed summer bed for two (no conversion) ---------- */

function buildFestbett(b: Builder) {
  // Rear kitchen as in preset 1, the fixed bed starts above it
  const g = b.group("Heckmodul mit Küche (unter dem Festbett)", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");

  const xr = 509; // right bed edge in front of the sliding door (clearance zone starts at X 515)
  const yF = 1866; // foot end
  const u = b.group("Bettunterbau vorne (Garage + Auszüge nach vorne)", null);
  b.part(u.id, "Boden Garage zwischen den Radkästen", [-XM, 766, FF], [2 * XM, 1236 - 766, T], "poplar");
  b.part(u.id, "Boden Bettunterbau vorne", [-XW, 1236, FF], [xr + XW, yF - 1236, T], "poplar");
  b.part(u.id, "Radkastenseite links", [-XM, 766, FF + T], [T, 1236 - 766, BED_Z - FF - T], "poplar");
  b.part(u.id, "Radkastenseite rechts", [XM - T, 766, FF + T], [T, 1236 - 766, BED_Z - FF - T], "poplar");
  b.part(u.id, "Wandseite links vorne", [-XW, 1251, FF + T], [T, yF - 1251, BED_Z - FF - T], "poplar");
  b.part(u.id, "Rückwand Auszüge / Garage", [-XW, 1236, FF + T], [xr + XW, T, BED_Z - FF - T], "poplar");
  b.part(u.id, "Stirnseite Fußende", [-XW + T, yF - T, FF + T], [xr - (-XW + T), T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(u.id, "Frontriegel oben zur Schiebetür", [xr - T, 1251, 340], [T, yF - T - 1251, BED_Z - 340], "poplar", { edges: true });
  b.part(u.id, "Rückwand Seitenauszüge (dahinter Stauraum unter der Bettklappe)", [-106, 1251, FF + T], [T, yF - T - 1251, BED_Z - FF - T], "poplar");
  b.part(u.id, "Trennwand Seitenauszüge", [-91, 1475, FF + T], [xr - T + 91, T, BED_Z - FF - T], "poplar");
  for (const side of [-1, 1] as const) b.part(u.id, `Auflageleiste Wand ${side < 0 ? "links" : "rechts"} (über Radkasten)`, [side < 0 ? -XW : XW - 40, 766, BED_Z - 40], [40, 1236 - 766, 40], "poplar");
  const sf: Frame = { dir: "+X", f: xr };
  drawer(b, u.id, "Schuh- und Kleinkramauszug (hinter dem Türrahmen, 25 cm Auszug)", sf, 1251, 1475, FF + T, 336, 590, 250);
  drawer(b, u.id, "Powerstation-Auszug (in den Einstieg)", sf, 1490, yF - T, FF + T, 336, 500, 420, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(u.id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [-90, 1600, FF + T + 60], [10, 220, 110], "plastic", { category: "hardware" });
  b.part(u.id, "Bettplatte Mitte = Klappe zur Garage (Gasdruckfedern)", [-XW, 766, BED_Z], [2 * XW, 1236 - 766, BED_TOP - BED_Z], "birch", { edges: true });
  b.part(u.id, "Bettplatte vorne", [-XW, 1237, BED_Z], [xr + XW, yF - 1237, BED_TOP - BED_Z], "birch", { edges: true });
  b.part(u.id, "USB-C-Ladebuchsen (2×) + 2 Leselampen", [xr - 4 - T, 1500, 345], [4, 120, 30], "plastic", { category: "hardware" });
  // Mattress stays in place: 1.56 m wide up to the sliding door, 1.29 m at the foot end
  b.part(u.id, "Matratze Kaltschaum 12 cm (Kopfteil 1,56 m breit)", [-XW, Y0, BED_TOP], [2 * XW, 1236 - Y0, 100], "cushion-sand", { category: "solid" });
  b.part(u.id, "Matratze Kaltschaum 12 cm (Fußteil 1,29 m breit)", [-XW, 1237, BED_TOP], [xr + XW, yF - 1237, 100], "cushion-sand", { category: "solid" });
  b.part(u.id, "Rückenrolle (Tag: Sofa zur offenen Schiebetür)", [130, 1490, BED_TOP + 100], [140, 370, 300], "cushion-olive", { category: "solid", modeOnly: "day" });
  b.part(u.id, "Kopfkissen (Nacht)", [-740, Y0 + 30, BED_TOP + 100], [1480, 380, 80], "felt-light", { category: "solid", modeOnly: "night" });

  tableOnWallRail(b, "Klapptisch an der Wandschiene rechts", 1, 1160, 1460, 400);

  const f = b.group("Kühlbox hinter dem Fahrersitz", null);
  b.part(f.id, "Kühlbox Dometic CFF 12 (Kompressor, 13 l)", [-XW, 1892, FF], [562, 235, 380], "plastic", { productId: "dometic-cff-12" });
  b.part(f.id, "Halteleiste Kühlbox (Spanngurt an den Zurrösen)", [-XW + 570, 1892, FF], [20, 235, 60], "birch");

  const dog = b.group("Hund: Napfplatz vorne (geschlafen wird im Fahrerhaus)", null);
  b.part(dog.id, "Gummimatte abwaschbar mit Wasser- und Futternapf", [-150, 1890, FF], [640, 250, 10], "vinyl", { category: "solid" });
}

/* ---------- Preset 5: modular boxes without holes in the body ---------- */

function buildBoxen(b: Builder, o: BaseOptions = {}) {
  // Kitchen box: free-standing between the wheel arches, strapped to the lashing eyes
  const kx = 420;
  const ky1 = 716;
  const backY = ky1 - T;
  const k = b.group("Küchenbox (herausnehmbar, Heckauszüge)", null);
  b.part(k.id, "Boden Küchenbox", [-kx, Y0, FF], [2 * kx, ky1 - Y0, T], "poplar");
  b.part(k.id, "Seite links Küchenbox", [-kx, Y0, FF + T], [T, ky1 - Y0, BED_Z - FF - T], "poplar", { edges: true });
  b.part(k.id, "Seite rechts Küchenbox", [kx - T, Y0, FF + T], [T, ky1 - Y0, BED_Z - FF - T], "poplar", { edges: true });
  b.part(k.id, "Vorderwand Küchenbox", [-kx + T, backY, FF + T], [2 * kx - 2 * T, T, BED_Z - FF - T], "poplar");
  b.part(k.id, "Mittelwand Küchenbox", [-30, Y0, FF + T], [T, backY - Y0, BED_Z - FF - T], "poplar", { edges: true });
  b.part(k.id, "Zwischenboden Kochen/Vorrat", [-15, Y0 + 20, 211], [kx - T + 15, backY - Y0 - 20, T], "poplar");
  for (const x of [-kx + 6, kx - 46]) b.part(k.id, "Zurrgurt-Öse (an vorhandener Zurröse)", [x, ky1, FF], [40, 20, 40], "steel", { category: "hardware" });
  const fr: Frame = { dir: "-Y", f: Y0 };
  const depth = backY - Y0 - 8;
  drawer(b, k.id, "Spülenauszug", fr, -kx + T, -30, FF + T, BED_Z, depth, depth - 40, {
    contents: (add, inn) => {
      const cu = (inn.u0 + inn.u1) / 2;
      add("Spüle Ø 260 mit Klapphahn", cu - 140, 20, inn.w - 140, 280, 280, 140, "stainless", { productId: "sink-round-260" });
      add("Grauwasser 5 l", cu - 125, 40, 0, 250, 190, 150, "plastic", { productId: "canister-5l-grey" });
      add("Frischwasser 10 l", cu - 95, 290, 0, 190, 300, 270, "plastic", { productId: "canister-10l" });
      add("12-V-Tauchpumpe + Schlauch", cu + 100, 300, 0, 40, 60, 120, "plastic", { category: "hardware" });
    },
  });
  drawer(b, k.id, "Vorratsschublade", fr, -15, kx - T, FF + T, 211, depth, depth - 40);
  drawer(b, k.id, "Kochauszug", fr, -15, kx - T, 230, BED_Z, depth, depth - 40, {
    boxH: 70,
    contents: (add, inn) => add("Induktionskochfeld 1 Zone (≤ 1.000 W)", (inn.u0 + inn.u1) / 2 - 145, 30, 0, 290, 340, 55, "plastic", { productId: "induction-1zone-1000" }),
  });

  // Rear bed board rests on the kitchen box and on trestles above the wheel arches
  const bed = b.group("Liegefläche (Klappbett-System)", null);
  for (const side of [-1, 1] as const) {
    const lbl = side < 0 ? "links" : "rechts";
    const xa = side < 0 ? -770 : 610;
    b.part(bed.id, `Auflagebock auf Radkasten ${lbl} (Filzfüße)`, [xa, 400, 330], [160, 830, BED_Z - 330], "birch");
    b.part(bed.id, `Stützfuß hinten ${lbl}`, [side < 0 ? -740 : 700, 120, FF], [40, 40, BED_Z - FF], "birch");
  }
  b.part(bed.id, "Bettplatte hinten Birke 18 mm (liegt lose auf)", [-XW, Y0, BED_Z], [2 * XW, ky1 - Y0, BED_TOP - BED_Z], "birch", { edges: true });
  const p1 = b.part(bed.id, "Klappteil 1 (über den Radkästen)", [-XW, ky1 + 1, BED_Z], [2 * XW, 1236 - ky1 - 1, 18], "birch", { edges: true });
  movePerMode(p1, [-XW, Y0 + 10, BED_TOP], [-XW, ky1 + 1, BED_Z]);
  const p2 = b.part(bed.id, "Klappteil 2 (vorne, mit Klappbeinen)", [-220, 1237, BED_Z], [729, 629, 18], "birch", { edges: true });
  movePerMode(p2, [-380, Y0 + 10, BED_TOP + 18], [-220, 1237, BED_Z]);
  for (const [x, y] of [[470, 1240], [470, 1826], [-200, 1237], [-200, 1846]] as const)
    b.part(bed.id, "Klappbein Alu (nachts ausgeklappt)", [x, y, FF], [30, y === 1237 ? 16 : 20, BED_Z - FF], "alu", { category: "hardware", modeOnly: "night" });
  // Cushions: folded into a sofa at the rear by day, laid out at night
  b.part(bed.id, "Rückenpolster (gefaltete Klappmatratze)", [-XW, Y0, BED_TOP + 36], [2 * XW, 290, 400], "cushion-olive", { category: "solid", modeOnly: "day" });
  b.part(bed.id, "Sitzpolster hinten", [-XW, 360, BED_TOP + 36], [2 * XW, ky1 - 360, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  for (const [x0, y0, w, l, n] of [
    [-XW, Y0, 2 * XW, ky1 - Y0, "hinten"],
    [-XW, ky1 + 1, 2 * XW, 1236 - ky1 - 1, "Mitte"],
    [-XW, 1237, 560, 629, "vorne links"],
    [-220, 1237, 729, 629, "vorne rechts"],
  ] as const)
    b.part(bed.id, `Matratze Klappmatratze 10 cm (${n})`, [x0, y0, BED_TOP], [w, l, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  // Seat box front left with power station pull-out towards the aisle
  const sx1 = -221;
  const s = b.group("Sitzbox mit Powerstation (herausnehmbar)", null);
  const sy0 = 1240;
  const sy1 = 1840;
  b.part(s.id, "Boden Sitzbox", [-XW, sy0, FF], [sx1 + XW, sy1 - sy0, T], "poplar");
  b.part(s.id, "Rückwand Sitzbox", [-XW, sy0, FF + T], [sx1 + XW, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Vorderwand Sitzbox", [-XW, sy1 - T, FF + T], [sx1 + XW, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Wandseite Sitzbox", [-XW, sy0 + T, FF + T], [T, sy1 - sy0 - 2 * T, BED_Z - FF - T], "poplar");
  b.part(s.id, "Deckel Sitzbox (Sitz / Bettauflage)", [-XW, sy0, BED_Z], [sx1 + XW, sy1 - sy0, 18], "birch", { edges: true });
  drawer(b, s.id, "Powerstation-Auszug", { dir: "+X", f: sx1 }, sy0 + T, sy1 - T, FF + T, BED_Z - 4, 520, 420, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(s.id, "XT60-Schnellkupplung + Sicherungsverteiler", [-XW + T + 2, 1500, FF + T + 60], [10, 200, 100], "plastic", { category: "hardware" });
  b.part(s.id, "Sitzpolster Sitzbox", [-XW, sy0, BED_TOP], [sx1 + XW, sy1 - sy0, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  b.part(s.id, "Rückenpolster Sitzbox (an der Wand)", [-765, sy0 + 10, BED_TOP + 100], [100, sy1 - sy0 - 20, 380], "cushion-olive", { category: "solid", modeOnly: "day" });

  // Free-standing camping table (also usable outside)
  const t = b.group("Campingtisch frei stehend (Tag, auch draußen)", null, undefined, { modeOnly: "day" });
  b.part(t.id, "Tischplatte Campingtisch Alu/Bambus", [-250, 780, TABLE_Z], [600, 400, 18], "oak", { edges: true });
  for (const x of [-240, 310]) for (const y of [790, 1140]) b.part(t.id, "Tischbein Campingtisch", [x, y, FF], [30, 30, TABLE_Z - FF], "alu", { category: "hardware" });

  if (!o.mika) {
    const dog = b.group("Hundeplatz (tagsüber Gang, nachts unter dem Klappteil)", null);
    b.part(dog.id, "Hundematte 60 × 90 cm", [-150, 1260, FF], [600, 860, 15], "felt-light", { category: "solid" });
  }
}

/* ---------- Preset 6: two longitudinal benches + dog aisle ---------- */

function buildBaenke(b: Builder, o: BaseOptions = {}) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });

  const by0 = 766;
  const ia = 221; // half aisle width
  // Left bench (up to Y 1,866; above the wheel arch the inner face starts at X −594)
  benchLeft(b, ia);
  // Right bench (ends in front of the sliding door)
  {
    const s = b.group("Längsbank rechts (2 Sitzplätze, Hundeschublade)", null);
    const y1 = 1480;
    b.part(s.id, "Boden Bank rechts über Radkasten", [ia, by0, FF], [XM - ia, 1236 - by0, T], "poplar");
    b.part(s.id, "Boden Bank rechts", [ia, 1236, FF], [XW - ia, y1 - 1236, T], "poplar");
    b.part(s.id, "Radkastenseite Bank rechts", [XM - T, by0, FF + T], [T, 1236 - by0, BED_Z - FF - T], "poplar");
    b.part(s.id, "Wandseite Bank rechts", [XW - T, 1251, FF + T], [T, y1 - T - 1251, BED_Z - FF - T], "poplar");
    b.part(s.id, "Stirnseite hinten Bank rechts", [ia + T, by0, FF + T], [XM - T - ia - T, T, BED_Z - FF - T], "poplar", { edges: true });
    b.part(s.id, "Stirnseite vorne Bank rechts (zur Schiebetür)", [ia + T, y1 - T, FF + T], [XW - ia - T, T, BED_Z - FF - T], "poplar", { edges: true });
    b.part(s.id, "Trennwand Bank rechts (Ende Radkasten)", [ia + T, 1236, FF + T], [XW - ia - T, T, BED_Z - FF - T], "poplar");
    b.part(s.id, "Frontriegel oben Bank rechts", [ia, by0 + T, 340], [T, y1 - by0 - 2 * T, BED_Z - 340], "poplar", { edges: true });
    b.part(s.id, "Auflageleiste Wand rechts", [XW - 40, by0, BED_Z - 40], [40, 1236 - by0, 40], "poplar");
    b.part(s.id, "Sitz-/Liegeplatte rechts", [ia, by0, BED_Z], [XW - ia, y1 - by0, BED_TOP - BED_Z], "birch", { edges: true });
    const fr: Frame = { dir: "-X", f: ia };
    drawer(b, s.id, "Hundeschublade (Futter, Leine, Napf)", fr, by0 + T, 1236, FF + T, 336, 340, 300);
    drawer(b, s.id, "Schuhauszug (zur Schiebetür)", fr, 1251, y1 - T, FF + T, 336, 500, 300);
    b.part(s.id, "USB-C-Ladebuchsen (2×) + Leselampe", [ia - 4, 900, 345], [4, 120, 30], "plastic", { category: "hardware" });
    b.part(s.id, "Matratze/Sitzpolster Bank rechts 10 cm", [261, by0, BED_TOP], [XW - 261, y1 - by0, 100], "cushion-sand", { category: "solid" });
    b.part(s.id, "Rückenpolster rechts (Tag)", [665, by0 + 20, BED_TOP + 100], [100, y1 - by0 - 40, 380], "cushion-olive", { category: "solid", modeOnly: "day" });
  }
  // Table = infill board, foot part on the right (night only, stays out of the door zone)
  const m = b.group("Tisch / Einlegeplatten (nachts Bett über dem Gang)", null);
  const tp = b.part(m.id, "Tischplatte Eiche = Einlegeplatte 1", [-261, 880, TABLE_Z], [522, 550, 18], "oak", { edges: true });
  movePerMode(tp, [-261, 880, TABLE_Z], [-261, by0, BED_TOP]);
  b.part(m.id, "Tischbein (Steckbein in Bodenhülse)", [-130, 1300, FF], [30, 15, TABLE_Z - FF], "alu", { category: "hardware", modeOnly: "day" });
  b.part(m.id, "Einlegeplatte 2 (tagsüber hinter der Rückenlehne)", [-261, by0 + 551, BED_TOP], [522, 1866 - by0 - 551, 18], "birch", { edges: true, modeOnly: "night" });
  b.part(m.id, "Fußteil rechts (Steckplatte)", [ia + 1, 1481, BED_Z], [509 - ia - 1, 1866 - 1481, BED_TOP - BED_Z], "birch", { edges: true, modeOnly: "night" });
  b.part(m.id, "Klappbein Fußteil", [470, 1830, FF], [30, 30, BED_Z - FF], "alu", { category: "hardware", modeOnly: "night" });
  b.part(m.id, "Füllpolster Mitte 8 cm", [-260, by0, BED_TOP + 18], [520, 1866 - by0, 82], "cushion-sand", { category: "solid", modeOnly: "night" });
  b.part(m.id, "Matratze Fußteil rechts 10 cm", [261, 1481, BED_TOP], [509 - 261, 1866 - 1481, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  if (!o.mika) {
    const dog = b.group("Hundegasse (tagsüber Gang, nachts Höhle unter den Einlegeplatten)", null);
    b.part(dog.id, "Hundematte 30 × 80 cm im Gang + Liegeplatz vorne", [-95, 1330, FF], [300, 810, 15], "felt-light", { category: "solid" });
  }
}

/* ---------- Storage presets: shared modules ---------- */

/**
 * Slim locker in the roof taper along one wall (x 520–682, z 950–1,155). The wall slopes inwards above Z 950, so this
 * wedge is otherwise lost. Only placed above lying areas or tables, never above seated heads.
 */
function taperLocker(b: Builder, side: -1 | 1, y0: number, y1: number) {
  const lbl = side < 0 ? "links" : "rechts";
  // Span [a, a + w] on the right side, mirrored to the left
  const X = (a: number, w: number) => (side < 0 ? -a - w : a);
  const g = b.group(`Dachkantenschrank ${lbl} (im Dacheinzug, ${Math.round((y1 - y0) / 10)} cm)`, null);
  const xi = 520;
  const xo = 682;
  const z0 = 950;
  const z1 = 1155;
  b.part(g.id, `Boden Dachkantenschrank ${lbl}`, [X(xi, xo - xi), y0, z0], [xo - xi, y1 - y0, 12], "poplar");
  b.part(g.id, `Deckel Dachkantenschrank ${lbl}`, [X(xi + 12, xo - xi - 12), y0, z1 - 12], [xo - xi - 12, y1 - y0, 12], "poplar");
  const bays = Math.max(1, Math.round((y1 - y0) / 500));
  const bw = (y1 - y0) / bays;
  for (let i = 0; i <= bays; i++) {
    const y = Math.min(y1 - 12, y0 + i * bw - (i === 0 ? 0 : 6));
    b.part(g.id, i === 0 || i === bays ? `Stirnseite Dachkantenschrank ${lbl}` : `Trennwand Dachkantenschrank ${lbl}`, [X(xi + 12, xo - xi - 12), y, z0 + 12], [xo - xi - 12, 12, z1 - z0 - 24], "poplar");
  }
  for (let i = 0; i < bays; i++) {
    const ya = y0 + i * bw + 2;
    // Opens upwards: the contents stay in reach and nothing hangs into the lying area
    const name = `Klappe Dachkantenschrank ${lbl} ${i + 1}`;
    const h = z1 - z0 - 24;
    const hinge = flapJoint({ x: 12, y: bw - 4, z: h }, { axis: "x", sign: side < 0 ? 1 : -1 }, "up");
    const f = b.group(name, g.id, { ...hinge, pivot: { x: X(xi, 12) + hinge.pivot.x, y: 0, z: z0 + 12 + hinge.pivot.z } });
    b.part(f.id, name, [X(xi, 12), ya, z0 + 12], [12, bw - 4, h], "poplar", { edges: true });
    b.part(f.id, `Push-Lock Klappe ${lbl} ${i + 1}`, [X(xi - 10, 10), ya + bw / 2 - 20, z0 + 30], [10, 40, 20], "alu", { category: "hardware", isHandle: true });
  }
}

/** Shelf across the front of the cargo area under the roof, above the passage to the cab (x0…x1 stays clear of the door). */
function frontRoofShelf(b: Builder, x0: number, x1: number) {
  const g = b.group("Dachstaufach vorne (über dem Durchgang zum Fahrerhaus)", null);
  const y0 = 1950;
  const y1 = 2140;
  b.part(g.id, "Boden Dachstaufach", [x0, y0, 985], [x1 - x0, y1 - y0, 15], "poplar");
  b.part(g.id, "Vorderkante Dachstaufach (Gurtband-Halter)", [x0, y0, 1000], [x1 - x0, 15, 80], "poplar", { edges: true });
  for (const x of [x0, x1 - 15]) b.part(g.id, "Seitenwange Dachstaufach", [x, y0 + 15, 1000], [15, y1 - y0 - 15, 140], "poplar");
  b.part(g.id, "Stoffboxen im Dachstaufach (Mütze, Handschuhe, Ladekabel)", [x0 + 30, y0 + 25, 1000], [Math.min(800, x1 - x0 - 60), y1 - y0 - 35, 140], "felt-light", { category: "solid" });
}

/** Luggage net under the cab headliner above the front seats (jackets, sleeping bags). */
function cabNet(b: Builder) {
  const g = b.group("Gepäcknetz im Fahrerhaus (unter dem Dachhimmel)", null);
  b.part(g.id, "Gepäcknetz Fahrerhaus mit 4 Haken an den Haltegriffen", [-650, 2950, 1100], [1300, 450, 25], "felt-light", { category: "hardware" });
}

/** Felt pockets on the wall lining between the ribs (Velcro), 20 mm deep. */
function wallPockets(b: Builder, side: -1 | 1, y0: number, y1: number, z0: number, z1: number) {
  const lbl = side < 0 ? "links" : "rechts";
  const g = b.group(`Filz-Wandtaschen ${lbl} (zwischen den Spanten)`, null);
  const n = Math.max(1, Math.round((y1 - y0) / 380));
  const w = (y1 - y0) / n;
  for (let i = 0; i < n; i++) b.part(g.id, `Filz-Wandtasche ${lbl} ${i + 1}`, [side < 0 ? -XW : XW - 20, y0 + i * w + 5, z0], [20, w - 10, z1 - z0], "felt-light", { category: "solid" });
}

/** the dog's day place: washable mat on the free floor (at least 0.6 m of headroom above it). */
export function mikaDay(b: Builder, where: string, x0: number, x1: number, y0: number, y1: number) {
  const g = b.group(`Hund: Tagesplatz ${where}`, null);
  b.part(g.id, `Hundeplatz Tag: Liegematte ${Math.round((x1 - x0) / 10)} × ${Math.round((y1 - y0) / 10)} cm (abwaschbar)`, [x0, y0, FF], [x1 - x0, y1 - y0, 12], "felt-light", { category: "solid", modeOnly: "day" });
}

/**
 * the dog's night place in the cab: a board bridges the passenger footwell in front of the double bench, with a dog bed on
 * top. Together with the bench seat behind it, this gives about 0.78 × 0.98 m with full headroom, cooler than under the
 * bed, and the long hair stays out of the bed. By day the board travels flat in the storage area.
 */
export function mikaNightBridge(b: Builder) {
  const g = b.group("Hund: Nachtplatz im Fahrerhaus (Brücke über den Beifahrer-Fußraum)", null, undefined, { modeOnly: "night" });
  b.part(g.id, "Hundebrücke Birke 18 mm (liegt hinten auf der Sitzbank auf)", [-10, 2950, 430], [770, 470, 18], "birch", { edges: true });
  for (const x of [-10, 720]) b.part(g.id, "Klappbein Hundebrücke", [x, 3380, 0], [40, 40, 430], "alu", { category: "hardware" });
  b.part(g.id, "Hundeplatz Nacht: Hundebett auf der Brücke (Bezug waschbar)", [-5, 2955, 448], [760, 460, 80], "cushion-olive", { category: "solid" });
}

/** Storage platform in front of the rock'n'roll bench: two cross drawers into the sliding door, deep box behind them. */
function storagePodium(b: Builder, x0: number, x1: number, y0: number, y1: number) {
  const g = b.group("Stauraum-Podest vorne (Querschubladen zur Schiebetür)", null);
  const id = g.id;
  const xb = -200; // back wall of the drawers, deep box behind it (opens through a lid in the deck)
  const h = BED_Z - FF - T;
  b.part(id, "Boden Podest", [x0, y0, FF], [x1 - x0, y1 - y0, T], "poplar");
  b.part(id, "Seite hinten Podest", [x0, y0, FF + T], [x1 - x0, T, h], "poplar", { edges: true });
  b.part(id, "Seite vorne Podest", [x0, y1 - T, FF + T], [x1 - x0, T, h], "poplar", { edges: true });
  b.part(id, "Wandseite Podest", [x0, y0 + T, FF + T], [T, y1 - y0 - 2 * T, h], "poplar");
  b.part(id, "Rückwand Querschubladen", [xb, y0 + T, FF + T], [T, y1 - y0 - 2 * T, h], "poplar");
  b.part(id, "Deckplatte Podest (Lehnenauflage, Deckel zur Tiefbox)", [x0, y0, BED_Z], [x1 - x0, y1 - y0, BED_TOP - BED_Z], "birch", { edges: true });
  b.part(id, "Hundefuttertonne 15 l (Tiefbox)", [x0 + 30, y0 + 40, FF + T], [250, 330, 300], "plastic", { category: "solid" });
  b.part(id, "Reserve-Kanister 10 l zum Nachfüllen (Tiefbox)", [x0 + 300, y0 + 50, FF + T], [190, 300, 270], "plastic", { category: "solid" });
  const fr: Frame = { dir: "+X", f: x1 };
  const depth = x1 - (xb + T) - 8;
  drawer(b, id, "Querschublade unten (Schuhe, Werkzeug)", fr, y0 + T, y1 - T, FF + T, 210, depth, 450);
  drawer(b, id, "Querschublade oben (Kleidung)", fr, y0 + T, y1 - T, 214, BED_Z, depth, 450);
}

/** Left longitudinal bench with drawers towards the aisle (half aisle width ia). Shared by presets 6, 9 and 10. */
function benchLeft(b: Builder, ia: number, name = "Längsbank links (2 Sitzplätze, Powerstation)") {
  const by0 = 766;
  const s = b.group(name, null);
  const y1 = 1866;
  b.part(s.id, "Boden Bank links über Radkasten", [-XM, by0, FF], [XM - ia, 1236 - by0, T], "poplar");
  b.part(s.id, "Boden Bank links", [-XW, 1236, FF], [XW - ia, y1 - 1236, T], "poplar");
  b.part(s.id, "Radkastenseite Bank links", [-XM, by0, FF + T], [T, 1236 - by0, BED_Z - FF - T], "poplar");
  b.part(s.id, "Wandseite Bank links", [-XW, 1236, FF + T], [T, y1 - 1236, BED_Z - FF - T], "poplar");
  b.part(s.id, "Stirnseite hinten Bank links", [-XM + T, by0, FF + T], [XM - T - ia, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Stirnseite vorne Bank links", [-XW + T, y1 - T, FF + T], [XW - T - ia, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(s.id, "Mittelwand Bank links", [-XW + T, 1300, FF + T], [XW - T - ia - T, T, BED_Z - FF - T], "poplar");
  b.part(s.id, "Frontriegel oben Bank links", [-ia - T, by0 + T, 340], [T, y1 - by0 - 2 * T, BED_Z - 340], "poplar", { edges: true });
  b.part(s.id, "Auflageleiste Wand links", [-XW, by0, BED_Z - 40], [40, 1236 - by0, 40], "poplar");
  b.part(s.id, "Sitz-/Liegeplatte links", [-XW, by0, BED_Z], [XW - ia, y1 - by0, BED_TOP - BED_Z], "birch", { edges: true });
  const fr: Frame = { dir: "+X", f: -ia };
  drawer(b, s.id, "Bankschublade links hinten", fr, by0 + T, 1300, FF + T, 336, 340, 300);
  drawer(b, s.id, "Powerstation-Auszug (Bank links vorne)", fr, 1315, y1 - T, FF + T, 336, 500, 420, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(s.id, "XT60-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [-XW + T + 2, 1400, FF + T + 40], [10, 300, 150], "plastic", { category: "hardware" });
  b.part(s.id, "Matratze/Sitzpolster Bank links 10 cm", [-XW, by0, BED_TOP], [XW - 261, y1 - by0, 100], "cushion-sand", { category: "solid" });
  b.part(s.id, "Rückenpolster links (Tag)", [-765, by0 + 20, BED_TOP + 100], [100, y1 - by0 - 40, 380], "cushion-olive", { category: "solid", modeOnly: "day" });
}

/** Box over the right wheel arch: bed support, open shoe shelf towards the sliding door. Shared by presets 2, 8 and 10. */
function sideBoxRight(b: Builder) {
  const r = b.group("Seitenkasten rechts (Bettauflage, Schuhfach)", null);
  const rx0 = 431;
  const ry0 = 766;
  const ry1 = 1480;
  b.part(r.id, "Innenseite Seitenkasten", [rx0, ry0, FF], [T, ry1 - ry0, BED_Z - FF], "poplar", { edges: true });
  b.part(r.id, "Rückwand Seitenkasten", [rx0 + T, ry0, FF], [XM - rx0 - T, T, BED_Z - FF], "poplar");
  b.part(r.id, "Boden Schuhfach", [rx0 + T, 1236, FF], [XW - rx0 - T, ry1 - 1236, T], "poplar");
  b.part(r.id, "Wandseite Schuhfach", [XW - T, 1236, FF + T], [T, ry1 - 1236, BED_Z - FF - T], "poplar");
  b.part(r.id, "Auflageleiste Wand rechts", [XW - 40, ry0, BED_Z - 40], [40, 1236 - ry0, 40], "poplar");
  b.part(r.id, "Deckel/Liegefläche Seitenkasten", [rx0, ry0, BED_Z], [XW - rx0, ry1 - ry0, BED_TOP - BED_Z], "birch", { edges: true });
  b.part(r.id, "Matratze rechts Kaltschaum 10 cm", [rx0 - 6, ry0, BED_TOP], [XW - rx0 + 6, ry1 - ry0, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  b.part(r.id, "USB-C-Ladebuchsen (2×)", [rx0 - 4, 1300, 300], [4, 120, 30], "plastic", { category: "hardware" });
}

/* ---------- Preset 7: cross sofa, storage version ---------- */

function buildQuerStau(b: Builder) {
  buildKlappsofa(b, { mika: true });
  taperLocker(b, -1, 485, 1860);
  taperLocker(b, 1, 485, 1475);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  wallPockets(b, 1, 960, 1470, 520, 900);
  mikaDay(b, "vorne (Boden frei bis zur Sitzreihe)", -350, 350, 1100, 2150);
  mikaNightBridge(b);
}

/* ---------- Preset 8: longitudinal sofa with pharmacy pull-out ---------- */

function buildLaengsStau(b: Builder) {
  buildLaengssofa(b);
  // Slim tall cabinet behind the driver's seat: full-height pull-out towards the aisle, flap compartment in the taper above
  const w = b.group("Hochschrank hinter dem Fahrersitz (Apothekerauszug + Oberfach)", null);
  const x0 = -XW;
  const x1 = -300;
  const y0 = 1872;
  const y1 = 2140;
  const zTop = 932; // lower carcass ends below the start of the taper (Z 950)
  b.part(w.id, "Boden Hochschrank", [x0, y0, FF], [x1 - x0, y1 - y0, T], "poplar");
  b.part(w.id, "Seite hinten Hochschrank", [x0, y0, FF + T], [x1 - x0, T, zTop - FF - T], "poplar", { edges: true });
  b.part(w.id, "Seite vorne Hochschrank", [x0, y1 - T, FF + T], [x1 - x0, T, zTop - FF - T], "poplar", { edges: true });
  b.part(w.id, "Zwischenboden Hochschrank", [x0, y0, zTop], [x1 - x0, y1 - y0, T], "poplar");
  const xu = -684; // the wall slopes inwards above Z 950
  for (const y of [y0, y1 - T]) b.part(w.id, "Seite Oberfach", [xu, y, zTop + T], [x1 - xu, T, 1150 - zTop - T], "poplar");
  b.part(w.id, "Deckel Oberfach", [xu, y0, 1150 - T], [x1 - xu, y1 - y0, T], "poplar");
  b.part(w.id, "Klappe Oberfach (Mütze, Sonnenbrillen, Papiere)", [x1 - T, y0 + T, zTop + T + 2], [T, y1 - y0 - 2 * T, 1150 - zTop - 2 * T - 4], "poplar", { edges: true });
  drawer(b, w.id, "Apothekerauszug (Kleidung, Jacken)", { dir: "+X", f: x1 }, y0 + T, y1 - T, FF + T, zTop - 4, x1 - x0 - 30, 400, {
    contents: (add, inn) => {
      for (const [i, h] of [220, 440, 660].entries()) add(`Fachboden Apothekerauszug ${i + 1}`, inn.u0, inn.v0, h, inn.u1 - inn.u0, inn.v1 - inn.v0, 9, "birch");
    },
  });
  taperLocker(b, -1, 66, 755);
  taperLocker(b, 1, 66, 1475);
  frontRoofShelf(b, -290, 500);
  cabNet(b);
  // The cross pull-out's front rail sits at X −181 by day
  mikaDay(b, "im Gang vor der Schiebetür", -175, 415, 1250, 2140);
  mikaNightBridge(b);
}

/* ---------- Preset 9: two benches, storage version ---------- */

function buildBaenkeStau(b: Builder) {
  buildBaenke(b, { mika: true });
  taperLocker(b, -1, 66, 760);
  taperLocker(b, 1, 66, 760);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  mikaDay(b, "vorne zwischen den Bänken", -205, 505, 1485, 2150);
  mikaNightBridge(b);
}

/* ---------- Preset 10: bench left + roll-up slatted base ---------- */

function buildRollrost(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });
  const ia = 221;
  benchLeft(b, ia, "Längsbank links (3 Sitzplätze, Powerstation)");
  sideBoxRight(b);
  tableOnWallRail(b, "Tisch an Wandschiene rechts", 1, 1080, 1440, 544);

  // Roll-up slatted base: by day rolled up on the side box, at night rolled out over the aisle on two ledges
  const r = b.group("Rollrost (nachts über den Gang, tagsüber aufgerollt)", null);
  const xl = -ia + 2;
  b.part(r.id, "Auflageleiste Rollrost an der Bank", [xl, 781, BED_Z - 30], [20, 1070, 30], "birch");
  b.part(r.id, "Auflageleiste Rollrost am Seitenkasten", [410, 781, BED_Z - 30], [20, 684, 30], "birch");
  b.part(r.id, "Rollrost 1 (Latten auf Gurtband, über dem Gang)", [xl, 781, BED_Z], [424 - xl, 694, BED_TOP - BED_Z], "birch", { modeOnly: "night" });
  b.part(r.id, "Rollrost 2 (Fußteil bis vor die Schiebetür)", [xl, 1481, BED_Z], [509 - xl, 385, BED_TOP - BED_Z], "birch", { modeOnly: "night" });
  b.part(r.id, "Klappbein Fußteil", [470, 1826, FF], [30, 30, BED_Z - FF], "alu", { category: "hardware", modeOnly: "night" });
  b.part(r.id, "Rollrost aufgerollt (2 Rollen, Tag)", [450, 1100, BED_TOP], [320, 370, 180], "birch", { modeOnly: "day" });
  b.part(r.id, "Matratze Gang Kaltschaum 10 cm (tagsüber Rückenkissen im Heck)", [-260, 766, BED_TOP], [684, 714, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  b.part(r.id, "Matratze Fußteil Kaltschaum 10 cm", [-260, 1481, BED_TOP], [769, 385, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  taperLocker(b, -1, 66, 760);
  taperLocker(b, 1, 66, 1475);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  // Between the roll-base ledges (X −219…−199 and 410…430)
  mikaDay(b, "im Gang (Bank links, Seitenkasten rechts)", -195, 405, 1250, 2150);
  mikaNightBridge(b);
}

/* ---------- Preset 11: modular boxes, storage version (still no holes in the body) ---------- */

function buildBoxenStau(b: Builder) {
  buildBoxen(b, { mika: true });
  // Soft crates behind the wheel arches, under the rear bed board
  for (const side of [-1, 1] as const) {
    const g = b.group(`Stauraum hinter Radkasten ${side < 0 ? "links" : "rechts"} (Faltkiste)`, null);
    b.part(g.id, "Faltkiste 26 × 26 × 30 cm (Schuhe, Grill, Leine)", [side < 0 ? -690 : 430, 70, FF], [260, 265, 300], "plastic", { category: "solid" });
  }
  wallPockets(b, -1, 720, 1230, 520, 900);
  wallPockets(b, 1, 720, 1230, 520, 900);
  cabNet(b);
  mikaDay(b, "im Gang und vorne", -200, 505, 1250, 2150);
  mikaNightBridge(b);
}

/* ---------- Preset 12: rock'n'roll dinette with storage platform ---------- */

function buildDinettePodest(b: Builder) {
  buildRocknroll(b, { podium: true });
  taperLocker(b, -1, 66, 560);
  taperLocker(b, 1, 66, 560);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  mikaDay(b, "unter dem Tisch", -570, 220, 772, 1222);
  mikaNightBridge(b);
}

/* ---------- Summer presets 13–18: shared modules ---------- */

/** Rear module with three wardrobe drawers towards the rear doors (no rear kitchen); the right one carries the power station. */
function rearWardrobe(b: Builder, g: GroupNode, yEnd: number, backY: number) {
  const id = g.id;
  const { fr, zIn0, zIn1, cols, depth } = rearCarcass(b, id, yEnd, backY);
  drawer(b, id, "Kleiderschublade links (Packwürfel)", fr, cols.k[0], cols.k[1], zIn0, zIn1, depth, depth - 40);
  drawer(b, id, "Kleiderschublade Mitte (Packwürfel)", fr, cols.s[0], cols.s[1], zIn0, zIn1, depth, depth - 40);
  drawer(b, id, "Powerstation-Auszug (Heck)", fr, cols.d[0], cols.d[1], zIn0, zIn1, depth, depth - 40, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [176 + T + 2, backY - 12, zIn0 + 80], [200, 10, 110], "plastic", { category: "hardware" });
  rearSideCompartments(b, id, yEnd);
}

/** Fixed slatted base and mattress of the rear bed part (Y0 … y1, full width). */
function rearBed(b: Builder, parentId: string, y1: number) {
  for (let k = 0; k < 22; k++) b.part(parentId, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, y1 - Y0, BED_TOP - BED_Z], "birch");
  b.part(parentId, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, y1 - Y0, 100], "cushion-sand", { category: "solid" });
}

/**
 * Bed box between the wheel arches in front of the rear module (Y 766 … y1): wall ledges over the arches, a shoe drawer
 * on the right that opens to the front, an open compartment on the left for the spare water canister.
 */
function midBedBox(b: Builder, y1: number) {
  const g = b.group("Bettkasten Mitte (Schuhschublade, Reservekanister)", null);
  const y0 = 766;
  b.part(g.id, "Boden Bettkasten", [-XM, y0, FF], [2 * XM, y1 - y0, T], "poplar");
  b.part(g.id, "Seite links Bettkasten", [-XM, y0, FF + T], [T, y1 - y0, BED_Z - FF - T], "poplar");
  b.part(g.id, "Seite rechts Bettkasten", [XM - T, y0, FF + T], [T, y1 - y0, BED_Z - FF - T], "poplar");
  b.part(g.id, "Trennwand Bettkasten", [-165, y0, FF + T], [T, y1 - y0, BED_Z - FF - T], "poplar", { edges: true });
  b.part(g.id, "Querriegel vorne Bettkasten", [-XM + T, y1 - 40, 340], [2 * XM - 2 * T, 40, BED_Z - 340], "poplar", { edges: true });
  for (const side of [-1, 1] as const) b.part(g.id, `Auflageleiste Wand ${side < 0 ? "links" : "rechts"} (über Radkasten)`, [side < 0 ? -XW : XW - 40, y0, BED_Z - 40], [40, y1 - y0, 40], "poplar");
  drawer(b, g.id, "Schuh- und Kleinkramschublade (nach vorne)", { dir: "+Y", f: y1 }, -150, XM - T, FF + T, 336, y1 - y0 - 30, 220);
  b.part(g.id, "Reservekanister 10 l (Nachfüllen)", [-540, y0 + 60, FF + T], [190, 300, 270], "plastic", { category: "solid" });
}

/**
 * Foot part of the bed (Y y0 … 1,866, X −781 … 509 so the sliding door stays clear): two boards and a mattress part.
 * By day they lie stacked on the rear bed, at night they rest on the bed box and two folding legs.
 */
function footBoards(b: Builder, y0: number, z = BED_Z, dayZ = BED_TOP + 100) {
  const g = b.group("Fußteil (tagsüber auf dem Heckbett, nachts vorne eingelegt)", null);
  const yF = 1866;
  const xr = 509;
  const xm = -136;
  const len = yF - y0;
  const p1 = b.part(g.id, "Fußteil-Platte links Birke 18 mm", [-XW, y0, z], [xm + XW, len, 18], "birch", { edges: true });
  movePerMode(p1, [-700, Y0 + 40, dayZ], [-XW, y0, z]);
  const p2 = b.part(g.id, "Fußteil-Platte rechts Birke 18 mm", [xm + 1, y0, z], [xr - xm - 1, len, 18], "birch", { edges: true });
  movePerMode(p2, [-700, Y0 + 40, dayZ + 18], [xm + 1, y0, z]);
  const m = b.part(g.id, "Matratze Fußteil Kaltschaum 10 cm", [-XW, y0, z + 18], [xr + XW, len, 100], "cushion-sand", { category: "solid" });
  movePerMode(m, [-700, Y0 + 40, dayZ + 36], [-XW, y0, z + 18]);
  for (const x of [-XW, xr - 40]) b.part(g.id, "Klappbein Fußteil Alu", [x, yF - 40, FF], [40, 40, z - FF], "alu", { category: "hardware", modeOnly: "night" });
  return g;
}

/**
 * Compressor cooler box (Dometic CFF 12) standing in front of the foot end, behind the seats: nothing lies above it in
 * either mode, so the lid opens by day and at night. Strapped to the lashing eyes.
 */
function coolerFront(b: Builder, x0: number) {
  const g = b.group("Kühlbox vorne vor dem Fußende (Tag und Nacht erreichbar)", null);
  b.part(g.id, "Kühlbox Dometic CFF 12 (Kompressor, 13 l)", [x0, 1880, FF], [562, 235, 380], "plastic", { productId: "dometic-cff-12" });
  b.part(g.id, "Halteleiste Kühlbox (Spanngurt an den Zurrösen)", [x0 + 570, 1880, FF], [20, 235, 60], "birch");
}

/** Euro stacking box (PP, 3 mm walls) as a hollow shell, so weight and look stay realistic. */
function euroBox(b: Builder, parentId: string, name: string, min: V3, size: V3) {
  const [x, y, z] = min;
  const [sx, sy, sz] = size;
  const w = 3;
  b.part(parentId, `${name} – Boden`, [x, y, z], [sx, sy, w], "plastic", { category: "solid" });
  for (const xx of [x, x + sx - w]) b.part(parentId, `${name} – Seitenwand`, [xx, y, z + w], [w, sy, sz - w], "plastic", { category: "solid" });
  for (const yy of [y, y + sy - w]) b.part(parentId, `${name} – Stirnwand`, [x + w, yy, z + w], [sx - 2 * w, w, sz - w], "plastic", { category: "solid" });
}

/** Table top on one plug-in leg (floor socket) in front of the rear bed, day only; xLeg = X of the leg. */
export function plugTable(b: Builder, y0: number, y1: number, xLeg: number) {
  const t = b.group("Stecktisch vor dem Heckbett (Tag, nachts im Bettkasten)", null, undefined, { modeOnly: "day" });
  b.part(t.id, "Tischplatte Eiche (Stecktisch)", [-125, y0, TABLE_Z], [500, y1 - y0, 18], "oak", { edges: true });
  b.part(t.id, "Steckbein Tisch (Bodenhülse)", [xLeg, y1 - 40, FF], [30, 30, TABLE_Z - FF], "alu", { category: "hardware" });
}

/* ---------- Preset 13: raised bed with garage ---------- */

const HB_Z = 560; // underside of the raised bed board
const HB_Y = 1366; // end of the fixed raised part (garage front)

function buildHochbett(b: Builder) {
  const g = b.group("Heckmodul mit Küche (unter dem Hochbett)", null);
  rearKitchen(b, g, 760, 745);
  const xb = 770; // bed edge, clear of the window frames (X ±771)
  const u = b.group("Hochbett-Unterbau: Garage mit Kühlbox- und Powerstation-Auszug", null);
  b.part(u.id, "Zwischenboden über der Küche (Flachfach für Stühle, Tisch, Markise)", [-XW, Y0, BED_Z], [2 * XW, 760 - Y0, T], "poplar");
  for (const side of [-1, 1] as const) {
    const lbl = side < 0 ? "links" : "rechts";
    b.part(u.id, `Hochbett-Wandleiste ${lbl}`, [side < 0 ? -xb : xb - 40, Y0, HB_Z - 40], [40, HB_Y - Y0, 40], "poplar");
    b.part(u.id, `Hochbett-Pfosten hinten ${lbl}`, [side < 0 ? -xb : xb - 40, Y0, BED_Z + T], [40, 40, HB_Z - 40 - BED_Z - T], "poplar");
  }
  const y0 = 766;
  b.part(u.id, "Boden Garage", [-590, y0, FF], [1180, HB_Y - y0, T], "poplar");
  b.part(u.id, "Seitenwand Garage links", [-590, y0, FF + T], [T, HB_Y - y0, HB_Z - FF - T], "poplar", { edges: true });
  b.part(u.id, "Seitenwand Garage rechts", [575, y0, FF + T], [T, HB_Y - y0, HB_Z - FF - T], "poplar", { edges: true });
  b.part(u.id, "Trennwand Kühlbox/Powerstation", [62, y0, FF + T], [T, HB_Y - y0, HB_Z - FF - T], "poplar", { edges: true });
  b.part(u.id, "Trennwand Garage/Hundehöhle", [-265, y0, FF + T], [T, HB_Y - y0, HB_Z - FF - T], "poplar", { edges: true });
  b.part(u.id, "Querriegel vorne Garage", [-575, HB_Y - 40, HB_Z - 40], [1150, 40, 40], "poplar", { edges: true });
  const ff: Frame = { dir: "+Y", f: HB_Y };
  drawer(b, u.id, "Kühlbox-Auszug (Schwerlast, Deckel öffnet vor der Bettkante)", ff, -250, 62, FF + T, 470, 595, 560, {
    kind: "tray",
    contents: (add, inn) => add("Kühlbox Dometic CFF 12 (Kompressor, 13 l)", (inn.u0 + inn.u1) / 2 - 117.5, 2, 0, 235, 562, 380, "plastic", { productId: "dometic-cff-12" }),
  });
  drawer(b, u.id, "Powerstation-Auszug (Garage)", ff, 77, 575, FF + T, 400, 480, 400, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(u.id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [78, y0 + 20, FF + T + 60], [200, 10, 110], "plastic", { category: "hardware" });
  b.part(u.id, "Campingstühle + Falttisch (Flachfach)", [-600, 120, BED_Z + T], [1200, 600, 120], "felt-light", { category: "solid" });
  // Raised bed: fixed part over kitchen and garage, mattress stays
  const bed = b.group("Hochbett (Unterkante 56 cm, bleibt gebaut)", null);
  b.part(bed.id, "Hochbett-Platte Birke 18 mm", [-xb, Y0, HB_Z], [2 * xb, HB_Y - Y0, 18], "birch", { edges: true });
  b.part(bed.id, "Matratze Hochbett Kaltschaum 10 cm", [-xb, Y0, HB_Z + 18], [2 * xb, HB_Y - Y0, 100], "cushion-sand", { category: "solid" });
  // Foot part: one board + mattress, by day on top of the raised bed
  // Foot part in two pieces: the left one lies on the bed by day, the right one is the day bench (seat 50 cm)
  const f = b.group("Fußteil Hochbett (links tagsüber auf dem Bett, rechts tagsüber Sitzbank)", null);
  const len = 1866 - HB_Y - 1;
  const xs = 77; // split line, clear of the cooler pull-out (X −250 … 62)
  const fl = b.part(f.id, "Fußteil-Platte links Birke 18 mm", [-xb, HB_Y + 1, HB_Z], [xs - 1 + xb, len, 18], "birch", { edges: true });
  movePerMode(fl, [-640, Y0 + 40, HB_Z + 118], [-xb, HB_Y + 1, HB_Z]);
  const ml = b.part(f.id, "Matratze Fußteil links Kaltschaum 10 cm", [-xb, HB_Y + 1, HB_Z + 18], [xs - 1 + xb, len, 100], "cushion-sand", { category: "solid" });
  movePerMode(ml, [-640, Y0 + 40, HB_Z + 136], [-xb, HB_Y + 1, HB_Z + 18]);
  const fr = b.part(f.id, "Fußteil-Platte rechts Birke 18 mm (tagsüber Sitzbank)", [xs, HB_Y + 1, BED_Z], [509 - xs, len, 18], "birch", { edges: true });
  movePerMode(fr, [xs, HB_Y + 1, BED_Z], [xs, HB_Y + 1, HB_Z]);
  const mr = b.part(f.id, "Matratze Fußteil rechts 10 cm (tagsüber Sitzpolster)", [xs, HB_Y + 1, BED_Z + 18], [509 - xs, len, 100], "cushion-sand", { category: "solid" });
  movePerMode(mr, [xs, HB_Y + 1, BED_Z + 18], [xs, HB_Y + 1, HB_Z + 18]);
  b.part(f.id, "Wandleiste Fußteil links", [-xb, HB_Y, HB_Z - 40], [40, 1866 - HB_Y, 40], "poplar", { modeOnly: "night" });
  for (const x of [-xb, 469]) b.part(f.id, "Klappbein Fußteil Alu", [x, 1826, FF], [40, 40, HB_Z - FF], "alu", { category: "hardware", modeOnly: "night" });
  const bench = b.group("Sitzbank-Unterbau (Tag)", null, undefined, { modeOnly: "day" });
  b.part(bench.id, "Auflageleiste Sitzbank an der Garagenfront", [xs, HB_Y, BED_Z - 20], [509 - xs, 15, 20], "poplar");
  for (const x of [xs, 469]) b.part(bench.id, "Steckbein Sitzbank Alu", [x, 1826, FF], [40, 40, BED_Z - FF], "alu", { category: "hardware" });
  const tg = b.group("Einhängetisch an Wandschiene links (vor der Sitzbank)", null);
  for (const y of [1500, 1860]) b.part(tg.id, "Tischschiene", [-XW, y, 600], [6, 20, 340], "alu", { category: "hardware" });
  const tt = b.group("Tisch eingehängt (Tag, nachts hinter dem Fahrersitz)", tg.id, undefined, { modeOnly: "day" });
  b.part(tt.id, "Tischplatte Eiche", [-775, 1520, TABLE_Z], [480, 340, 18], "oak", { edges: true });
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  mikaDay(b, "vorne links (Boden frei bis zur Sitzreihe)", -760, -265, HB_Y + 14, 2140);
  const m = b.group("Hund: Nachtplatz in der Höhle unter dem Fußteil", null, undefined, { modeOnly: "night" });
  b.part(m.id, "Hundeplatz Nacht: Hundebett 46 × 48 cm in der Höhle (45 cm hoch, vorne offen)", [-725, HB_Y + 10, FF], [455, 480, 80], "cushion-olive", { category: "solid" });
}

/* ---------- Preset 14: kitchen at the sliding door + flip-up foot part ---------- */

const FLIP_Y = 1236; // hinge line of the flip-up foot part

function buildTuerkueche(b: Builder) {
  const g = b.group("Heckmodul: Kleiderschubladen + Powerstation", null);
  rearWardrobe(b, g, 760, 745);
  rearBed(b, g.id, FLIP_Y - 1);
  midBedBox(b, FLIP_Y - 1);
  // Foot part flips up 90° by day and becomes the backrest of the rear bed
  const pz = BED_TOP + 100;
  const flip = b.group("Fußteil klappt hoch (tagsüber Rückenlehne)", null, { type: "revolute", axis: { x: 1, y: 0, z: 0 }, pivot: { x: 0, y: FLIP_Y, z: pz }, min: 0, max: 90, value: 90, label: "Fußteil", modes: { day: 90, night: 0 } });
  b.part(flip.id, "Klappteil Birke 18 mm (Klavierband am Bettkasten)", [-690, FLIP_Y + 1, BED_Z], [690 + 509, 1866 - FLIP_Y - 1, 18], "birch", { edges: true });
  b.part(flip.id, "Matratze Klappteil Kaltschaum 10 cm (festgeklettet)", [-690, FLIP_Y + 1, BED_TOP], [690 + 509, 1866 - FLIP_Y - 1, 100], "cushion-sand", { category: "solid" });
  const legs = b.group("Klappbeine Klappteil (nachts)", null, undefined, { modeOnly: "night" });
  for (const y of [FLIP_Y + 10, 1826]) b.part(legs.id, "Klappbein Alu", [-690, y, FF], [40, 40, BED_Z - FF], "alu", { category: "hardware" });
  // Kitchen block at the sliding door: one pull-out runs 45 cm out of the door opening
  const k = b.group("Türküche (Auszug in die Schiebetür, Kochen draußen)", null);
  const kx0 = -200;
  const ky0 = 1489;
  const ky1 = 1866;
  b.part(k.id, "Boden Türküche", [kx0, ky0, FF], [509 - kx0, ky1 - ky0, T], "poplar");
  b.part(k.id, "Seite hinten Türküche", [kx0, ky0, FF + T], [509 - kx0, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(k.id, "Seite vorne Türküche", [kx0, ky1 - T, FF + T], [509 - kx0, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(k.id, "Rückwand Türküche", [kx0, ky0 + T, FF + T], [T, ky1 - ky0 - 2 * T, BED_Z - FF - T], "poplar");
  drawer(b, k.id, "Küchenauszug (Induktion außen, Spüle innen)", { dir: "+X", f: 509 }, ky0 + T, ky1 - T, FF + T, BED_Z - 2, 509 - kx0 - T - 8, 450, {
    contents: (add, inn) => {
      const cu = (inn.u0 + inn.u1) / 2;
      add("Induktionskochfeld 1 Zone (≤ 1.000 W)", cu - 145, 10, inn.w - 55, 290, 340, 55, "plastic", { productId: "induction-1zone-1000" });
      add("Frischwasser 10 l (liegend, mit Hahn)", cu - 135, 20, 0, 270, 300, 190, "plastic", { productId: "canister-10l" });
      add("Spüle Ø 260 mit Klapphahn", cu - 140, 370, inn.w - 140, 280, 280, 140, "stainless", { productId: "sink-round-260" });
      add("Grauwasser 5 l", cu - 125, 380, 0, 250, 190, 150, "plastic", { productId: "canister-5l-grey" });
      add("12-V-Tauchpumpe + Schlauch", cu - 20, 590, 0, 40, 50, 120, "plastic", { category: "hardware" });
    },
  });
  taperLocker(b, -1, 66, 1180);
  taperLocker(b, 1, 66, 1180);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  const bt = b.group("Betttisch (Tag, Füße stehen auf der Matratze)", null, undefined, { modeOnly: "day" });
  b.part(bt.id, "Tischplatte Eiche (Betttisch)", [-300, 700, TABLE_Z], [600, 380, 18], "oak", { edges: true });
  for (const x of [-290, 260]) b.part(bt.id, "Klappfuß Betttisch", [x, 720, BED_TOP + 100], [30, 340, TABLE_Z - BED_TOP - 100], "alu", { category: "hardware" });
  coolerFront(b, -150);
  mikaDay(b, "vorne links (neben der Türküche)", -765, -215, 1490, 2140);
  mikaNightBridge(b);
}

/* ---------- Preset 15: roof tent, the cargo area becomes storage and the dog's room ---------- */

function buildDachzelt(b: Builder) {
  const g = b.group("Heckmodul mit Küche + Ablage", null);
  rearKitchen(b, g, 760, 745);
  b.part(g.id, "Ablage über der Küche Birke 18 mm", [-XW, Y0, BED_Z], [2 * XW, 760 - Y0, 18], "birch", { edges: true });
  euroBox(b, g.id, "Eurobox 60 × 40 × 32 (Kleidung)", [-700, 120, BED_Z + 18], [600, 400, 320]);
  b.part(g.id, "Kühlbox Dometic CFF 12 (Kompressor, 13 l, auf der Ablage, von Hecktür und innen erreichbar)", [-60, 120, BED_Z + 18], [562, 235, 380], "plastic", { productId: "dometic-cff-12" });
  // Shelf behind the driver's seat with the power station on a pull-out at the bottom
  const r = b.group("Regal links hinter dem Fahrersitz (Powerstation unten)", null);
  const rx1 = -381;
  const ry0 = 1236;
  const ry1 = 2140;
  for (const y of [ry0, ry1 - T]) b.part(r.id, "Seite Regal", [-XW, y, FF], [rx1 + XW, T, 932 - FF], "poplar", { edges: true });
  b.part(r.id, "Boden Regal", [-XW, ry0 + T, FF], [rx1 + XW, ry1 - ry0 - 2 * T, T], "poplar");
  for (const z of [340, 640, 917]) b.part(r.id, "Fachboden Regal", [-XW, ry0 + T, z], [rx1 + XW, ry1 - ry0 - 2 * T, T], "poplar", { edges: true });
  for (const [z, n] of [[355, "Eurobox 40 × 60 × 22 (Schuhe, Werkzeug)"], [655, "Eurobox 40 × 60 × 22 (Hund: Futter, Handtücher)"]] as const)
    euroBox(b, r.id, n, [-770, ry0 + 40, z], [380, 600, 220]);
  drawer(b, r.id, "Powerstation-Auszug (Regal unten)", { dir: "+X", f: rx1 }, ry0 + T, ry1 - T, FF + T, 336, 380, 300, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(r.id, "XT60-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [-XW + 2, 1500, FF + T + 60], [10, 220, 110], "plastic", { category: "hardware" });
  // Seat box over the right wheel arch (two seats facing the sliding door side)
  const s = b.group("Sitzkiste rechts über dem Radkasten (Schuhfach zur Schiebetür)", null);
  const sx0 = 300;
  const sy0 = 766;
  const sy1 = 1480;
  b.part(s.id, "Innenseite Sitzkiste", [sx0, sy0, FF], [T, sy1 - sy0, BED_Z - FF], "poplar", { edges: true });
  b.part(s.id, "Rückwand Sitzkiste", [sx0 + T, sy0, FF], [XM - sx0 - T, T, BED_Z - FF], "poplar");
  b.part(s.id, "Boden Schuhfach", [sx0 + T, 1236, FF], [XW - sx0 - T, sy1 - 1236, T], "poplar");
  b.part(s.id, "Wandseite Schuhfach", [XW - T, 1236, FF + T], [T, sy1 - 1236, BED_Z - FF - T], "poplar");
  b.part(s.id, "Auflageleiste Wand rechts", [XW - 40, sy0, BED_Z - 40], [40, 1236 - sy0, 40], "poplar");
  b.part(s.id, "Deckel Sitzkiste", [sx0, sy0, BED_Z], [XW - sx0, sy1 - sy0, 18], "birch", { edges: true });
  b.part(s.id, "Sitzkissen Sitzkiste", [sx0, sy0, BED_Z + 18], [XW - sx0 - 100, sy1 - sy0, 80], "cushion-sand", { category: "solid" });
  b.part(s.id, "Rückenkissen Sitzkiste (an der Wand)", [665, sy0 + 20, BED_Z + 98], [100, sy1 - sy0 - 40, 380], "cushion-olive", { category: "solid" });
  b.part(s.id, "Klapptisch Eiche an der Sitzkiste (Tag)", [0, 900, TABLE_Z], [300, 400, 18], "oak", { edges: true, modeOnly: "day" });
  b.part(s.id, "Klapptisch Eiche (nachts abgeklappt)", [281, 900, 100], [18, 400, 300], "oak", { edges: true, modeOnly: "night" });
  // Roof tent on two cross bars (outside, above the cargo roof)
  const t = b.group("Dachzelt Hartschale 2 Personen (auf zwei Dachträgern)", null);
  for (const y of [380, 1700]) b.part(t.id, "Dachträger-Querstrebe Alu", [-700, y, 1270], [1400, 40, 20], "alu", { category: "hardware" });
  b.part(t.id, "Dachzelt Bodenschale (GFK 5 mm)", [-700, 40, 1335], [1400, 2120, 5], "plastic", { category: "hardware" });
  b.part(t.id, "Matratze Dachzelt 6 cm (bleibt im Zelt)", [-680, 60, 1340], [1360, 2080, 60], "cushion-sand", { category: "solid" });
  const closed = b.group("Dachzelt zugeklappt (Fahrt/Tag)", t.id, undefined, { modeOnly: "day" });
  b.part(closed.id, "Dachzelt Deckelschale zu (GFK 5 mm)", [-700, 40, 1435], [1400, 2120, 5], "plastic", { category: "hardware" });
  for (const x of [-700, 695]) b.part(closed.id, "Dachzelt Schalenrand längs", [x, 40, 1340], [5, 2120, 95], "plastic", { category: "hardware" });
  for (const y of [40, 2155]) b.part(closed.id, "Dachzelt Schalenrand quer", [-695, y, 1340], [1390, 5, 95], "plastic", { category: "hardware" });
  const open = b.group("Dachzelt aufgestellt (Nacht)", t.id, undefined, { modeOnly: "night" });
  b.part(open.id, "Dachzelt Deckelschale oben (Gasdruckfedern)", [-700, 40, 2300], [1400, 2120, 5], "plastic", { category: "hardware" });
  for (const x of [-700, 695]) b.part(open.id, "Zeltwand längs mit Fenster + Moskitonetz", [x, 40, 1340], [5, 2120, 960], "felt-light", { category: "hardware" });
  for (const y of [40, 2155]) b.part(open.id, "Zeltwand quer mit Eingang", [-695, y, 1340], [1390, 5, 960], "felt-light", { category: "hardware" });
  b.part(open.id, "Teleskopleiter (nachts am Heck, Hecktüren bleiben zu)", [-200, -620, -480], [400, 5, 1780], "alu", { category: "hardware" });
  frontRoofShelf(b, -370, 500);
  cabNet(b);
  mikaDay(b, "zwischen Radkasten und Sitzkiste", -580, 285, 780, 1230);
  const m = b.group("Hund: Nachtplatz im Laderaum (ganzer Boden vorne)", null, undefined, { modeOnly: "night" });
  b.part(m.id, "Hundeplatz Nacht: Hundebett 56 × 60 cm auf dem Boden (Fenster + Dachzelt-Luke offen)", [-60, 1500, FF], [560, 600, 80], "cushion-olive", { category: "solid" });
}

/* ---------- Preset 16: the dog's folding transport box + crates ---------- */

function buildTransportbox(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  rearBed(b, g.id, 1235);
  // Aluminium profile frame between the wheel arches, with crates and the power station pull-out
  const a = b.group("Alu-Profilgestell 40 × 40 unter dem Bett (Kisten + Powerstation)", null);
  const y0 = 766;
  const y1 = 1235;
  for (const x of [-594, 554]) {
    b.part(a.id, "Alu-Profil längs 40 × 40", [x, y0, BED_Z - 40], [40, y1 - y0, 40], "alu", { category: "hardware" });
    b.part(a.id, "Alu-Profil Pfosten 40 × 40", [x, y1 - 40, FF], [40, 40, BED_Z - 40 - FF], "alu", { category: "hardware" });
  }
  b.part(a.id, "Alu-Profil quer 40 × 40 (vorne)", [-554, y1 - 40, BED_Z - 40], [1108, 40, 40], "alu", { category: "hardware" });
  for (const side of [-1, 1] as const) b.part(a.id, `Auflageleiste Wand ${side < 0 ? "links" : "rechts"} (über Radkasten)`, [side < 0 ? -XW : XW - 40, y0, BED_Z - 40], [40, y1 - y0, 40], "poplar");
  b.part(a.id, "Bodenplatte Gestell (Gleitboden für Kisten)", [-554, y0, FF], [1108, y1 - 40 - y0, 9], "birch");
  euroBox(b, a.id, "Eurobox 60 × 40 × 27 (Kleidung, rutscht nach vorne raus)", [-550, 780, FF + 9], [600, 400, 270]);
  drawer(b, a.id, "Powerstation-Auszug (unter dem Bett nach vorne)", { dir: "+Y", f: y1 }, 70, 554, FF + 9, 330, 440, 400, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(a.id, "XT60-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [100, y0 + 4, FF + 60], [220, 10, 110], "plastic", { category: "hardware" });
  footBoards(b, 1237);
  // the dog's folding aluminium box: stands front left by day (strapped to the lashing eyes), folded flat at night
  const box = b.group("Hunde-Transportbox Alu klappbar 90 × 63 × 70 cm (tagsüber, an den Zurrösen)", null, undefined, { modeOnly: "day" });
  const bx0 = -770;
  const bx1 = -140;
  const by0 = 1255;
  const by1 = 2140;
  const bz1 = 728;
  const wt = 2; // aluminium sheet
  for (const x of [bx0, bx1 - wt]) b.part(box.id, "Seitenwand Transportbox (Lüftungsschlitze)", [x, by0, FF], [wt, by1 - by0, bz1 - FF], "alu", { category: "hardware" });
  b.part(box.id, "Rückwand Transportbox", [bx0 + wt, by0, FF], [bx1 - bx0 - 2 * wt, wt, bz1 - FF], "alu", { category: "hardware" });
  b.part(box.id, "Gittertür Transportbox (zum Gang)", [bx0 + wt, by1 - wt, FF], [bx1 - bx0 - 2 * wt, wt, bz1 - FF], "alu", { category: "hardware" });
  b.part(box.id, "Dach Transportbox", [bx0, by0, bz1 - wt], [bx1 - bx0, by1 - by0, wt], "alu", { category: "hardware" });
  coolerFront(b, -100);
  b.part(b.group("Hunde-Transportbox zusammengeklappt (nachts unter dem Fußteil)", null, undefined, { modeOnly: "night" }).id, "Hunde-Transportbox zusammengeklappt (5 Bleche à 2 mm)", [bx0, by0, FF], [bx1 - bx0, 1800 - by0, 10], "alu", { category: "hardware" });
  plugTable(b, 1250, 1650, -120);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  const g2 = b.group("Hund: Tagesplatz in der Transportbox", null);
  b.part(g2.id, "Hundeplatz Tag: Liegematte 62 × 88 cm in der Transportbox (abwaschbar)", [bx0 + 5, by0 + 5, FF], [bx1 - bx0 - 10, by1 - by0 - 10, 12], "felt-light", { category: "solid", modeOnly: "day" });
  mikaNightBridge(b);
}

/* ---------- Preset 17: living outside – kitchen box, awning, outdoor shower ---------- */

function buildDraussen(b: Builder) {
  const g = b.group("Heckmodul: Kleiderschubladen + Powerstation", null);
  rearWardrobe(b, g, 760, 745);
  rearBed(b, g.id, 1235);
  midBedBox(b, 1235);
  footBoards(b, 1237);
  // Kitchen box: outside on the camping table by day, under the foot part at night
  const k = b.group("Küchenkiste (tagsüber draußen unter der Markise, nachts unter dem Fußteil)", null);
  const kx = -140;
  const ky = 1475;
  const kz = FF;
  b.part(k.id, "Boden Küchenkiste", [kx, ky, kz], [600, 400, 12], "poplar");
  for (const x of [kx, kx + 588]) b.part(k.id, "Seite Küchenkiste (Griffloch)", [x, ky, kz + 12], [12, 400, 318], "poplar", { edges: true });
  for (const y of [ky, ky + 388]) b.part(k.id, "Längswand Küchenkiste", [kx + 12, y, kz + 12], [576, 12, 318], "poplar");
  b.part(k.id, "Induktionskochfeld 1 Zone (≤ 1.000 W)", [kx + 20, ky + 30, kz + 12], [290, 340, 55], "plastic", { productId: "induction-1zone-1000" });
  b.part(k.id, "Spüle Ø 260 (Einsatz, mit Klapphahn)", [kx + 310, ky + 60, kz + 190], [280, 280, 140], "stainless", { productId: "sink-round-260" });
  b.part(k.id, "Frischwasser 10 l", [kx + 330, ky + 50, kz + 12], [190, 300, 170], "plastic", { productId: "canister-10l" });
  b.part(k.id, "Grauwasser 5 l (faltbar)", [kx + 20, ky + 30, kz + 80], [250, 190, 100], "plastic", { productId: "canister-5l-grey" });
  b.part(k.id, "12-V-Pumpe + Schlauch", [kx + 530, ky + 40, kz + 12], [40, 60, 120], "plastic", { category: "hardware" });
  const outside = { position: { x: 1500, y: 0, z: 172 }, rotation: { x: 0, y: 0, z: 0 } };
  const inside = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } };
  k.modeTransforms = { day: outside, night: inside };
  k.transform = structuredClone(outside);
  const t = b.group("Campingtisch draußen (Tag)", null, undefined, { modeOnly: "day" });
  b.part(t.id, "Tischplatte Campingtisch Alu", [1300, 1350, 182], [1000, 600, 18], "alu", { category: "hardware" });
  for (const x of [1310, 2260]) for (const y of [1360, 1920]) b.part(t.id, "Tischbein Campingtisch", [x, y, -480], [30, 20, 662], "alu", { category: "hardware" });
  // Awning on the right roof edge
  const a = b.group("Markise 2,6 m an der rechten Dachkante", null);
  b.part(a.id, "Markisenkasten (Halter an der Dachreling)", [880, 150, 1100], [80, 2000, 80], "plastic", { category: "hardware" });
  const ad = b.group("Markise ausgefahren (Tag)", a.id, undefined, { modeOnly: "day" });
  b.part(ad.id, "Markisentuch 2,0 × 2,6 m", [960, 150, 1150], [2150, 2000, 10], "felt-light", { category: "hardware" });
  for (const y of [170, 2110]) b.part(ad.id, "Markisenstütze", [3070, y, -480], [30, 30, 1630], "alu", { category: "hardware" });
  b.part(g.id, "Zweitkanister 10 l für die Außendusche (12-V-Duschpumpe)", [-760, 70, FF + T], [150, 250, 250], "plastic", { category: "solid" });
  taperLocker(b, -1, 66, 1180);
  taperLocker(b, 1, 66, 1180);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  plugTable(b, 1250, 1650, 350);
  coolerFront(b, -90);
  mikaDay(b, "vorne links (Boden frei bis zur Sitzreihe)", -700, -110, 1480, 2140);
  mikaNightBridge(b);
}

/* ---------- Preset 18: bed half flips up into a sofa backrest, the dog's lane along the left wall ---------- */

function buildSofaKlapp(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  const xp = -311; // hinge line: flap X −781 … −311, daybed X −311 … 509
  const yF = 1866;
  // Daybed (fixed) with drawers towards the dog's lane and the power station towards the sliding door
  const d = b.group("Tagesbett (fest) mit Schubladen und Powerstation", null);
  b.part(d.id, "Liegeplatte Tagesbett Birke 18 mm", [xp, Y0, BED_Z], [509 - xp, yF - Y0, 18], "birch", { edges: true });
  b.part(d.id, "Liegeplatte rechts hinten (über dem Radkasten)", [510, Y0, BED_Z], [XW - 510, 1475 - Y0, 18], "birch", { edges: true });
  b.part(d.id, "Auflageleiste Wand rechts (über Radkasten)", [XW - 40, 766, BED_Z - 40], [40, 1475 - 766, 40], "poplar");
  const y0 = 766;
  b.part(d.id, "Boden Tagesbett-Unterbau", [xp, y0, FF], [509 - xp, yF - y0, T], "poplar");
  b.part(d.id, "Rückwand Tagesbett-Unterbau", [xp, y0, FF + T], [509 - xp, T, BED_Z - FF - T], "poplar");
  b.part(d.id, "Stirnseite vorne Tagesbett", [xp, yF - T, FF + T], [509 - xp, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(d.id, "Seite rechts Tagesbett (hinter der Schiebetür)", [494, y0 + T, FF + T], [T, 1474 - y0 - T, BED_Z - FF - T], "poplar");
  b.part(d.id, "Trennwand Schubladen/Powerstation", [xp + T, 1474, FF + T], [494 - xp - T, T, BED_Z - FF - T], "poplar");
  b.part(d.id, "Mittelwand Schubladen", [xp + T, 1120, FF + T], [400, T, BED_Z - FF - T], "poplar");
  b.part(d.id, "Rückwand Schubladen", [xp + 415, y0 + T, FF + T], [T, 1474 - y0 - T, BED_Z - FF - T], "poplar");
  b.part(d.id, "Frontriegel oben zur Hundegasse", [xp, y0 + T, 340], [T, yF - y0 - 2 * T, BED_Z - 340], "poplar", { edges: true });
  const lane: Frame = { dir: "-X", f: xp };
  drawer(b, d.id, "Gassenschublade hinten (Kleidung)", lane, y0 + T, 1120, FF + T, 336, 390, 255);
  drawer(b, d.id, "Gassenschublade vorne (Hund: Futter, Leine, Handtücher)", lane, 1135, 1474, FF + T, 336, 390, 255);
  drawer(b, d.id, "Powerstation-Auszug (in die Schiebetür)", { dir: "+X", f: 509 }, 1489, yF - T, FF + T, 336, 500, 420, {
    kind: "tray",
    contents: (add, inn) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }),
  });
  b.part(d.id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler + Landstrom-FI", [0, 1490, FF + T + 60], [220, 10, 110], "plastic", { category: "hardware" });
  b.part(d.id, "Matratze Tagesbett Kaltschaum 10 cm (Sitzfläche zur Schiebetür)", [-210, Y0, BED_TOP], [509 + 210, yF - Y0, 100], "cushion-sand", { category: "solid" });
  b.part(d.id, "Matratze rechts hinten Kaltschaum 10 cm", [510, Y0, BED_TOP], [XW - 510, 1475 - Y0, 100], "cushion-sand", { category: "solid" });
  b.part(d.id, "Füllpolster Mitte (nachts, tagsüber im Gassenfach)", [xp, Y0, BED_TOP], [-210 - xp, yF - Y0, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  // Left bed half: flips up around the hinge line and stands as the sofa backrest by day
  const flip = b.group("Linke Betthälfte (tagsüber hochgeklappt = Sofalehne)", null, { type: "revolute", axis: { x: 0, y: 1, z: 0 }, pivot: { x: xp, y: 0, z: BED_TOP }, min: 0, max: 90, value: 90, label: "Betthälfte", modes: { day: 90, night: 0 } });
  b.part(flip.id, "Klappteil links Birke 18 mm (Klavierband 1,8 m)", [-XW, Y0, BED_Z], [XW + xp, yF - Y0, 18], "birch", { edges: true });
  b.part(flip.id, "Matratze links Kaltschaum 10 cm (festgeklettet, tagsüber Lehne)", [-XW, Y0, BED_TOP], [XW + xp, yF - Y0, 100], "cushion-olive", { category: "solid" });
  const legs = b.group("Klappbeine linke Betthälfte (nachts)", null, undefined, { modeOnly: "night" });
  for (const y of [1240, 1826]) b.part(legs.id, "Klappbein Alu", [-XW, y, FF], [40, 40, BED_Z - FF], "alu", { category: "hardware" });
  taperLocker(b, -1, 66, 1860);
  taperLocker(b, 1, 66, 1475);
  frontRoofShelf(b, -680, 500);
  cabNet(b);
  tableOnWallRail(b, "Tisch an Wandschiene rechts (vor dem Tagesbett)", 1, 1000, 1400, 395);
  coolerFront(b, -150);
  mikaDay(b, "in der Gasse an der linken Wand", -XW, xp - 19, 1240, 2140);
  mikaNightBridge(b);
}

/* ---------- Costs ---------- */

export interface CostItem {
  label: string;
  eur: number;
  note?: string;
}

/** Roof-mounted items; preset 15 drops them because the tent takes the roof. */
export const ROOF_SOLAR: CostItem = { label: tr("Solarmodul 200 W (semiflexibel) + Halter, Dachdurchführung, Kabel"), eur: 260 };
export const ROOF_VENT: CostItem = { label: tr("Dachhaube Berger Plus Fan 40 × 40 (Lüfter, LED, Rollo)"), eur: 219, note: tr("Fritz Berger") };

export const COMMON_COSTS: CostItem[] = [
  { label: tr("Powerstation Berger BEPS 1200 (1.024 Wh, 1.200 W)"), eur: 469, note: tr("Fritz Berger") },
  ROOF_SOLAR,
  { label: tr("Landstrom: CEE-Einspeisung, FI/LS, Kabel"), eur: 140 },
  { label: tr("12-V-Verteilung: Sicherungsblock, Hauptschalter, XT60-Schnellkupplung, Kabel"), eur: 120 },
  { label: tr("Licht: 2 LED-Bänder in den Deckenfugen, Dimmer, 2 Leselampen"), eur: 110 },
  { label: tr("USB-C-PD-Ladebuchsen (2×)"), eur: 50 },
  ROOF_VENT,
  { label: tr("2 × Aufstellfenster Reimo RW Style 500 × 300"), eur: 338, note: tr("Reimo, je 169 €") },
  { label: tr("2 × Innenrahmen mit Plissee + Fliegengitter, Holzrahmen"), eur: 210 },
  { label: tr("Induktion 1 Zone (auf ≤ 1.000 W begrenzbar)"), eur: 120 },
  { label: tr("Spüle Ø 260 + Klapphahn + 12-V-Pumpe"), eur: 110 },
  { label: tr("Kanister 10 l Frisch- + 5 l Grauwasser"), eur: 30 },
  { label: tr("Alubutyl 2 mm (ca. 3 m², Teilflächen)"), eur: 70 },
  { label: tr("Armaflex AF 19 mm Wand/Dach + 10 mm Boden (ca. 10 m²)"), eur: 290 },
  { label: tr("Filz hell Boden + Wände (ca. 10 m²) + Kontaktkleber"), eur: 220 },
  { label: tr("Deckenlamellen Eiche 90 × 12 + Lattung"), eur: 190 },
  { label: tr("Boden: Pappel 12 mm + Unterbau"), eur: 90 },
  { label: tr("Kleinteile: Schrauben, Winkel, Kanten, Griffe, Push-Locks"), eur: 160 },
];

const BASE_COSTS = {
  klappsofa: [
    { label: tr("Möbelholz Pappel/Birke 15 mm (ca. 3 Platten)"), eur: 270 },
    { label: tr("7 Paar Vollauszüge (Küche, Vorrat, Powerstation, Hundeschublade)"), eur: 230 },
    { label: tr("Schwerlast-Auszugsschienen 800 mm für den Bettauszug (2 Paar)"), eur: 140 },
    { label: tr("Matratze Kaltschaum 10 cm, 6 Teile, Bezug"), eur: 420 },
    { label: tr("Tischschiene + Eichenplatte"), eur: 90 },
  ],
  laengssofa: [
    { label: tr("Möbelholz Pappel/Birke 15 mm (ca. 3,5 Platten)"), eur: 310 },
    { label: tr("8 Paar Vollauszüge (Küche, Vorrat, Sofa, Powerstation)"), eur: 260 },
    { label: tr("Schwerlast-Auszugsschienen 600 mm für den Querauszug (2 Paar)"), eur: 110 },
    { label: tr("Matratze/Polster Kaltschaum 10 cm, Bezug"), eur: 440 },
    { label: tr("Tischschiene + Eichenplatte"), eur: 90 },
  ],
  rocknroll: [
    { label: tr("Möbelholz Pappel/Birke 15 mm (ca. 3,5 Platten)"), eur: 310 },
    { label: tr("8 Paar Vollauszüge (Küche, Vorrat, Bank, Powerstation)"), eur: 260 },
    { label: tr("Klappbeschläge Lehne (2 Stück) + 4 Tischschienen"), eur: 120 },
    { label: tr("Polster Kaltschaum 10 cm, Bezug"), eur: 420 },
    { label: tr("Eichenplatte Tisch/Bettfeld"), eur: 70 },
  ],
  festbett: [
    { label: tr("Möbelholz Pappel/Birke 15 mm (ca. 2,8 Platten)"), eur: 250 },
    { label: tr("8 Paar Vollauszüge (Küche 5, vorne 3), 2 Gasdruckfedern Bettklappe"), eur: 260 },
    { label: tr("Matratze Kaltschaum 12 cm, 2 Teile, Bezug abnehmbar/waschbar"), eur: 380 },
    { label: tr("Klapptisch an Wandschiene"), eur: 60 },
    { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
  ],
  boxen: [],
  baenke: [
    { label: tr("Möbelholz Pappel/Birke 15 mm (ca. 3,5 Platten)"), eur: 310 },
    { label: tr("9 Paar Vollauszüge (Küche 5, Bänke 4)"), eur: 290 },
    { label: tr("Einlegeplatten, Fußteil, Steckbein mit Bodenhülse, Klappbein"), eur: 80 },
    { label: tr("Polster: 2 Bankmatratzen, Füllpolster, Fußteil, 2 Rückenkissen, Bezug"), eur: 460 },
  ],
} satisfies Record<string, CostItem[]>;

/** Extras shared by the storage presets 7–10 and 12 (built mostly from offcuts of the furniture sheets). */
const STORAGE_COSTS: CostItem[] = [
  { label: tr("Dachkantenschränke: Pappel 12 mm (ca. ½ Platte), Klavierband, Push-Locks"), eur: 90 },
  { label: tr("Dachstaufach vorne + Stoffboxen"), eur: 35 },
  { label: tr("Gepäcknetz Fahrerhaus-Dachhimmel"), eur: 20 },
  { label: tr("Tür-Organizer: 2 × Hecktür, 1 × Schiebetür (Stofftaschen an den Türverkleidungen)"), eur: 40 },
];

/** the dog's places: bridge in the cab with dog bed, washable day mat. */
export const MIKA_COSTS: CostItem[] = [
  { label: tr("Hundebrücke: Birke 18 mm, 2 Klappbeine, waschbares Hundebett 76 × 46 cm"), eur: 85 },
  { label: tr("Hunde-Tagesmatte abwaschbar"), eur: 25 },
];

const PRESET_COSTS: Record<PresetId, CostItem[]> = {
  ...BASE_COSTS,
  querstau: [...BASE_COSTS.klappsofa, ...STORAGE_COSTS, { label: tr("Filz-Wandtaschen mit Klettband"), eur: 15 }, ...MIKA_COSTS],
  laengsstau: [...BASE_COSTS.laengssofa, ...STORAGE_COSTS, { label: tr("Hochschrank: Schwerlast-Auszug 450 mm (1 Paar), Pappel ½ Platte, Fachböden"), eur: 120 }, ...MIKA_COSTS],
  baenkestau: [...BASE_COSTS.baenke, ...STORAGE_COSTS, ...MIKA_COSTS],
  rollrost: [
    { label: tr("Möbelholz Pappel/Birke 15 mm (ca. 3 Platten)"), eur: 270 },
    { label: tr("7 Paar Vollauszüge (Küche 5, Bank 2)"), eur: 230 },
    { label: tr("Rollrost 2 Stück (Latten auf Gurtband) + Auflageleisten, Klappbein"), eur: 90 },
    { label: tr("Polster: Bankmatratze, Rückenkissen, Gang- und Fußteilmatratze, Bezug"), eur: 400 },
    { label: tr("Tischschiene + Eichenplatte"), eur: 90 },
    ...STORAGE_COSTS,
    ...MIKA_COSTS,
  ],
  boxenstau: [],
  dinette: [...BASE_COSTS.rocknroll, ...STORAGE_COSTS, { label: tr("Podest: 2 Paar Schwerlast-Vollauszüge 450 mm, Pappel ½ Platte"), eur: 110 }, ...MIKA_COSTS],
  hochbett: [
    { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 3 Platten)"), eur: 270 },
    { label: tr("5 Paar Vollauszüge Küche + 2 Paar Schwerlast-Vollauszüge (Kühlbox, Powerstation)"), eur: 250 },
    { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
    { label: tr("Matratze Kaltschaum 10 cm, 2 Teile, Bezug waschbar"), eur: 360 },
    { label: tr("Fußteil: 2 Klappbeine, Wandleiste"), eur: 40 },
    { label: tr("Dachstaufach vorne + Gepäcknetz Fahrerhaus"), eur: 55 },
    { label: tr("Hund: Hundebett für die Höhle (Bezug waschbar) + Tagesmatte"), eur: 70 },
  ],
  tuerkueche: [
    { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
    { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 3 Platten)"), eur: 270 },
    { label: tr("4 Paar Vollauszüge (Heck 3, Schuhschublade) + 1 Paar Schwerlast 700 mm (Türküche)"), eur: 190 },
    { label: tr("Klappteil: Klavierband 1,3 m, 2 Klappbeine, Haltegurt"), eur: 60 },
    { label: tr("Matratze Kaltschaum 10 cm, 2 Teile, Bezug waschbar"), eur: 360 },
    ...STORAGE_COSTS,
    ...MIKA_COSTS,
  ],
  dachzelt: [],
  transportbox: [
    { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
    { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 2,5 Platten)"), eur: 230 },
    { label: tr("6 Paar Vollauszüge (Küche 5, Powerstation 1)"), eur: 200 },
    { label: tr("Alu-Profilgestell 40 × 40 mit Verbindern, Gleitboden"), eur: 160 },
    { label: tr("Euroboxen mit Deckel"), eur: 30 },
    { label: tr("Hunde-Transportbox Alu klappbar (ca. 90 × 63 × 70 cm)"), eur: 320 },
    { label: tr("Fußteil: 2 Platten, 2 Klappbeine; Matratze Kaltschaum 10 cm, 2 Teile, Bezug"), eur: 400 },
    { label: tr("Dachstaufach vorne + Gepäcknetz Fahrerhaus"), eur: 55 },
    { label: tr("Hundebrücke: Birke 18 mm, 2 Klappbeine, waschbares Hundebett 76 × 46 cm"), eur: 85 },
  ],
  draussen: [
    { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
    { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 2,5 Platten)"), eur: 230 },
    { label: tr("4 Paar Vollauszüge (Heck 3, Schuhschublade)"), eur: 130 },
    { label: tr("Küchenkiste Pappel mit Griffen + Campingtisch"), eur: 110 },
    { label: tr("Markise 2,6 m mit Adaptern für die Dachreling"), eur: 650, note: tr("Richtpreis") },
    { label: tr("Außendusche: 12-V-Duschpumpe, Brause, Zweitkanister 10 l"), eur: 70 },
    { label: tr("Fußteil: 2 Platten, 2 Klappbeine; Matratze Kaltschaum 10 cm, 2 Teile, Bezug"), eur: 400 },
    { label: tr("Dachkantenschränke + Dachstaufach + Gepäcknetz"), eur: 145 },
    ...MIKA_COSTS,
  ],
  sofaklapp: [
    { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
    { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 3 Platten)"), eur: 270 },
    { label: tr("8 Paar Vollauszüge (Küche 5, Gasse 2, Powerstation 1)"), eur: 260 },
    { label: tr("Klappbeschlag: Klavierband 1,8 m, 2 Klappbeine, Haltegurt"), eur: 60 },
    { label: tr("Polster: Tagesbett, Klappmatratze, rechts hinten, Füllpolster, Bezug waschbar"), eur: 420 },
    ...STORAGE_COSTS,
    ...MIKA_COSTS,
  ],
};

/** Preset 15: no roof vent and no roof solar (the tent takes the roof), plus the tent and roof bars. */
const DACHZELT_COSTS: CostItem[] = [
  ...COMMON_COSTS.filter((c) => c !== ROOF_SOLAR && c !== ROOF_VENT),
  { label: tr("Solarkoffer 200 W faltbar (das Dach trägt das Zelt)"), eur: 260 },
  { label: tr("Kompressor-Kühlbox Dometic CFF 12 (13 l)"), eur: 349, note: tr("Dometic") },
  { label: tr("Hartschalen-Dachzelt 2 Personen (ca. 60–70 kg, Liegefläche ca. 2,1 × 1,35 m)"), eur: 2300, note: tr("Richtpreis") },
  { label: tr("Dachträger (2 Querstreben, für Dachlast ≥ 100 kg)"), eur: 250 },
  { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 2 Platten)"), eur: 180 },
  { label: tr("6 Paar Vollauszüge (Küche 5, Powerstation 1)"), eur: 200 },
  { label: tr("Euroboxen + Sitzkissen/Rückenkissen Sitzkiste"), eur: 160 },
  { label: tr("Dachstaufach vorne + Gepäcknetz Fahrerhaus"), eur: 55 },
  { label: tr("Hund: Hundebett für den Laderaum + Tagesmatte"), eur: 70 },
];

/** Infrastructure without cut-outs in the body or fixed shore power (preset 5 and the composer's mobile package). */
export const MOBILE_INFRA_COSTS: CostItem[] = [
  { label: tr("Powerstation Berger BEPS 1200 (1.024 Wh, 1.200 W)"), eur: 469, note: tr("Fritz Berger") },
  { label: tr("Solarkoffer 200 W faltbar (direkt an die Powerstation)"), eur: 260 },
  { label: tr("Landstrom-Ladekabel (Schuko, durch den Türspalt)"), eur: 40 },
  { label: tr("12-V-Verteilung: XT60-Schnellkupplung, Sicherungsverteiler, Kabel"), eur: 60 },
  { label: tr("Licht: 2 LED-Bänder in den Deckenfugen, Dimmer, Leselampe"), eur: 80 },
  { label: tr("Lüftung: 2 Fensterlüftungsgitter Fahrerhaus + 12-V-Lüfter"), eur: 70 },
  { label: tr("Moskitonetze für Schiebetür und Hecktüren (magnetisch)"), eur: 70 },
  { label: tr("Induktion 1 Zone (auf ≤ 1.000 W begrenzbar)"), eur: 120 },
  { label: tr("Spüle Ø 260 + Klapphahn + 12-V-Pumpe"), eur: 110 },
  { label: tr("Kanister 10 l Frisch- + 5 l Grauwasser"), eur: 30 },
  { label: tr("Alubutyl 2 mm (ca. 3 m², Teilflächen)"), eur: 70 },
  { label: tr("Armaflex AF 19 mm Wand/Dach + 10 mm Boden (geklebt, ca. 10 m²)"), eur: 290 },
  { label: tr("Filz hell Boden + Wände (ca. 10 m²) + Kontaktkleber"), eur: 220 },
  { label: tr("Deckenlamellen Eiche 90 × 12 + Lattung (geklebt/geklemmt)"), eur: 190 },
  { label: tr("Boden: Pappel 12 mm (lose verlegt, an den Zurrösen gehalten)"), eur: 90 },
];

/** Preset 5 has its own complete list (no cut-out in the body, no fixed shore power, solar case). */
const BOXEN_COSTS: CostItem[] = [
  ...MOBILE_INFRA_COSTS,
  { label: tr("Möbelholz Pappel/Birke 15/18 mm (ca. 3 Platten)"), eur: 270 },
  { label: tr("4 Paar Vollauszüge (Küche 3, Powerstation 1)"), eur: 130 },
  { label: tr("Klappbeine, Klavierband, Spanngurte mit Zurrösen-Adaptern"), eur: 90 },
  { label: tr("Klappmatratze Kaltschaum 10 cm, 4 Teile, Bezug"), eur: 380 },
  { label: tr("Campingtisch (drinnen und draußen)"), eur: 60 },
  { label: tr("Kleinteile: Schrauben, Winkel, Kanten, Griffe, Push-Locks"), eur: 120 },
];

/** Preset 11 = preset 5 plus storage extras that need no holes in the body. */
const BOXENSTAU_COSTS: CostItem[] = [
  ...BOXEN_COSTS,
  { label: tr("2 Faltkisten hinter den Radkästen"), eur: 30 },
  { label: tr("Filz-Wandtaschen mit Klettband (auf den Filz geklettet)"), eur: 20 },
  { label: tr("Gepäcknetz Fahrerhaus (an den Haltegriffen)"), eur: 20 },
  { label: tr("Tür-Organizer: 2 × Hecktür, 1 × Schiebetür"), eur: 40 },
  ...MIKA_COSTS,
];

export function presetCosts(id: PresetId): { items: CostItem[]; total: number } {
  const items = id === "boxen" ? BOXEN_COSTS : id === "boxenstau" ? BOXENSTAU_COSTS : id === "dachzelt" ? DACHZELT_COSTS : [...COMMON_COSTS, ...PRESET_COSTS[id]];
  return { items, total: items.reduce((s, i) => s + i.eur, 0) };
}

const STAU_TEXT = tr("Stauraum oben: schmale Dachkantenschränke im Dacheinzug (17 cm tief, 19 cm hoch, ca. 30 l je Meter, Klappen mit Push-Lock) – dort, wo die Wand ab 95 cm nach innen läuft, ist sonst nur Luft. Vorne über dem Durchgang zum Fahrerhaus ein Dachstaufach (1,2 m breit, 19 cm tief) mit Stoffboxen, im Fahrerhaus ein Gepäcknetz unter dem Dachhimmel (Jacken, Schlafsäcke). An den Hecktüren und der Schiebetür Stoff-Organizer an der Türverkleidung (nicht im 3D-Modell).");

const COOLER_TEXT = tr("Kühlbox: Kompressor Dometic CFF 12 (13 l) steht vorne hinter den Sitzen vor dem Fußende, mit Spanngurt an den Zurrösen. Über ihr liegt weder tags noch nachts etwas – der Deckel geht immer auf, auch wenn das Bett gebaut ist.");

export const MIKA_BRIDGE_TEXT = tr("Hund nachts: im Fahrerhaus auf der Hundebrücke – eine Birkenplatte liegt hinten auf der Beifahrer-Doppelbank auf und steht vorne auf zwei Klappbeinen über dem Fußraum. Mit der Sitzfläche dahinter sind das ca. 0,78 × 0,98 m mit voller Kopfhöhe, kühler als unter dem Bett, und die Langhaare bleiben aus dem Bett. Tagsüber fährt die Platte flach im Stauraum mit; während der Fahrt gehört der Hund gesichert in den Laderaum (Geschirr an der Zurröse) oder in eine Box.");

const MIKA_BRIDGE_BOX_TEXT = tr("Hund nachts: im Fahrerhaus auf der Hundebrücke – eine Birkenplatte liegt hinten auf der Beifahrer-Doppelbank auf und steht vorne auf zwei Klappbeinen über dem Fußraum. Mit der Sitzfläche dahinter sind das ca. 0,78 × 0,98 m mit voller Kopfhöhe, kühler als unter dem Bett, und die Langhaare bleiben aus dem Bett. Tagsüber fährt die Platte flach im Stauraum mit; während der Fahrt sitzt der Hund in seiner Transportbox.");

const DESCRIPTIONS: Record<PresetId, string> = {
  klappsofa: tr("KONZEPT\nTag: Sofa quer in Fahrtrichtung (Sitzhöhe ca. 50 cm), Boden vorne komplett frei für den Hund (ca. 1,1 × 1,56 m bis zur Sitzreihe).\nNacht: Kamm-Bettauszug fährt 800 mm nach vorne (die Lamellen laufen zwischen den festen Lamellen), Polster umlegen → Bett 1,81 × 1,56 m über die ganze Breite. Der Hund liegt nachts unter dem Auszug (lichte Höhe ca. 35 cm, Seiten offen) oder vorne im Fußraum.\nHeck (Hecktüren auf): Küche mit Doppelauszug links (oben Induktion, unten Töpfe), Spülenauszug Mitte (Spüle, 10 l Frisch-, 5 l Grauwasser, Pumpe), zwei Vorratsschubladen rechts. Kochfeld ca. 88 cm über der Straße.\nPowerstation: vorne im Heckmodul auf einem Vollauszug, Zugang vom Wohnraum bzw. durch die Schiebetür; mit XT60-Schnellkupplung abstecken und am Griff herausheben.\nTisch: an einer Wandschiene links, nachts nach oben eingehängt."),
  laengssofa: tr("KONZEPT\nTag: Längssofa an der linken Wand (Sitztiefe ca. 50 cm), Tisch an der Wandschiene rechts. Hund liegt rechts vorne an der Schiebetür (Boden frei ca. 0,7 × 1,4 m plus Einstieg).\nNacht: Querauszug fährt 600 mm aus dem Sofa zur Fahrzeugmitte, dazu Liegefläche auf dem Technikschrank rechts → Bett 1,80 m lang, hinten volle Breite 1,56 m; am Fußende rechts 36 cm schmaler, weil der Einstieg an der Schiebetür frei bleibt. Hund schläft unter dem Auszug (ca. 35 cm) oder im Einstieg.\nHeck: Heckküche (Doppelauszug Kochen, Spülenauszug, Vorratsschubladen), darüber eine feste Liegefläche.\nPowerstation: im Technikschrank rechts auf einem Auszug, der direkt in die Schiebetüröffnung fährt – am leichtesten erreichbar von außen; Landstrom-FI und Sicherungen dahinter.\nSofa: zwei große Schubladen zur Fahrzeugmitte."),
  rocknroll: tr("KONZEPT\nTag: Sitzbank mit Blick nach hinten (Sitzhöhe ca. 50 cm) und breiter Tisch zwischen Bank und Heckküche – eine echte Sitzgruppe. Der Hund hat vorne eine eigene Hundehöhle (ca. 1,28 × 0,45 m überdacht, lichte Höhe ca. 35 cm, davor bis zur Sitzreihe weitere ca. 18 cm frei).\nNacht: Tisch auf Betthöhe absenken, Lehne nach vorne auf die Hundehöhle klappen, Füllpolster einlegen → Bett über die Hundehöhle, ca. 2,0 m lang; hinten und am Tisch volle Breite 1,56 m, ab der Bank 1,29 m (Einstieg an der Schiebetür bleibt frei). Der Hund bleibt nachts an seinem Platz.\nHeck: Heckküche.\nPowerstation: in der Bank auf einem Auszug zur Schiebetür hin."),
  festbett: tr("KONZEPT – Bett bleibt immer gebaut, gelebt wird draußen\nFür zwei, die im Sommer unterwegs sind: abends kein Umbau, keine Polster schieben. Das Bett ist fest: 1,80 m lang, vom Kopfende bis zur Schiebetür 1,56 m breit, am Fußende 1,29 m (die Schiebetür bleibt frei).\nTag: Rückenrolle an die Bettkante, Schiebetür auf → Sofa mit Blick nach draußen, Füße im Einstieg. Klapptisch an der Wandschiene rechts. Bei schönem Wetter sitzt ihr draußen: zwei Campingstühle und ein Tisch liegen in der Garage unter der Bettklappe (Gasdruckfedern).\nHeck: Küche (Doppelauszug mit Induktion, Spülenauszug mit 10 l frisch / 5 l grau, Vorrat) – gekocht wird unter der offenen Hecktür.\nUnter dem Bett an der Schiebetür: die Powerstation auf einem Auszug direkt in den Einstieg (auch von draußen erreichbar, mit XT60 abstecken und herausheben), daneben ein Schuh-/Kleinkramauszug. Kleidung in Packwürfeln unter der großen Bettklappe – dort ist Platz für zwei Taschen plus Campingstühle und Tisch.\nKühlbox: Kompressor Dometic CFF 12 hinter dem Fahrersitz, Deckel nach oben frei.\nHund: schläft im Fahrerhaus auf der Beifahrer-Doppelsitzbank (Schondecke, ca. 0,9 × 0,5 m) oder im Fußraum davor – kühler und luftiger als unter einem Bett, und die Langhaare bleiben aus dem Bett. Vorne vor dem Bett steht der Napfplatz auf einer abwaschbaren Gummimatte. Tagsüber ist er mit euch draußen.\nGrenze: Bei Dauerregen gibt es drinnen nur das Bett als Sitzplatz."),
  boxen: tr("KONZEPT – reversibel, keine Löcher im Blech, günstigster Grundriss\nZwei frei stehende Boxen, mit Spanngurten an den vorhandenen Zurrösen gehalten (für die Wohnmobil-Zulassung zusätzlich mit je 4 Schrauben in die Zurrösen-Gewinde – kein Bohren). In ca. 15 Minuten ist alles draußen und der Wagen wieder ein Transporter.\nKüchenbox hinten (84 × 65 cm): Spülenauszug mit 10 l frisch, 5 l grau, Pumpe; daneben Kochauszug mit Induktion und darunter Vorrat. Kochen unter der offenen Hecktür.\nSitzbox vorne links (56 × 60 cm): Sitz mit Rückenkissen, darunter Powerstation auf Auszug zum Gang.\nKlappbett: Die hintere Bettplatte liegt lose auf der Küchenbox und zwei Böcken auf den Radkästen. Tagsüber liegen die beiden Klappteile gestapelt darauf, die gefaltete Klappmatratze ist die Rückenlehne → Sofa hinten mit Blick nach vorne, dazu ein frei stehender Campingtisch (den man auch draußen nutzt). Nachts: Klappteil 1 über die Radkästen, Klappteil 2 mit vier Klappbeinen nach vorne, Matratze auslegen → 1,80 m lang, hinten 1,56 m breit, vorne 1,29 m (Schiebetür bleibt frei).\nHund: tagsüber der ganze Gang und Boden vorne. Nachts schläft er im Fahrerhaus auf der Beifahrerbank (Schondecke) oder unter Klappteil 2 (35 cm hoch, vorne offen – zum Liegen reicht es, aufsetzen kann er sich dort nicht).\nOhne Blechausschnitt: keine Dachhaube, keine Aufstellfenster. Im Sommer schlaft ihr mit offener Schiebetür bzw. angelehnten Hecktüren hinter magnetischen Moskitonetzen, dazu Lüftungsgitter in den Fahrerhaus-Seitenscheiben und ein 12-V-Lüfter. Strom über einen 200-W-Solarkoffer, der im Schatten des Autos nicht mitbrät. Nachteil: Bei Regen oder auf unsicheren Stellplätzen bleiben die Türen zu, dann wird es zu dritt schnell warm und stickig – das ist die ehrliche Schwäche dieses Grundrisses."),
  baenke: tr("KONZEPT – vier Sitzplätze, der Hund schläft unter dem Bett\nTag: zwei Längsbänke gegenüber (Sitzhöhe ca. 50 cm), links 1,10 m lang, rechts 0,71 m (endet vor der Schiebetür). Dazwischen ein 44 cm Gang mit Tisch 52 × 55 cm auf einem Steckbein. Mit Besuch sitzt man zu viert, versetzt gegenüber.\nNacht: Tischplatte auf Betthöhe legen (sie ist Einlegeplatte 1), Einlegeplatte 2 und Fußteil rechts einstecken, Füllpolster rein → Bett 1,80 m lang, hinten und in der Mitte 1,56 m breit, am Fußende 1,29 m (Schiebetür bleibt frei).\nHund: tagsüber liegt er im Gang und vorne vor den Sitzen. Nachts wird der Gang zur Höhle unter den Einlegeplatten (44 cm breit, 35 cm hoch, nach vorne offen). Für einen großen Hund ist das eng – wenn es ihm dort zu warm oder zu knapp ist, schläft er im Fahrerhaus auf der Beifahrerbank.\nHeck: Heckküche (Doppelauszug Kochen, Spülenauszug mit 10 l, Vorrat), darüber feste Liegefläche.\nPowerstation: in der linken Bank vorne auf einem Vollauszug zum Gang, dahinter Sicherungen, XT60 und Landstrom-FI. Rechte Bank: Hundeschublade und Schuhauszug zur Schiebetür."),
  querstau: tr("KONZEPT – „Sofa quer + Kamm-Bettauszug“, aber jeder Winkel wird Stauraum\nWohnen und Schlafen wie „Sofa quer + Kamm-Bettauszug“: Sofa quer in Fahrtrichtung, nachts fährt der Kamm-Bettauszug 800 mm nach vorne → Bett 1,81 × 1,56 m.\n{0}\nDachkantenschränke: links 1,38 m (bis zum Dachstaufach), rechts 0,99 m (endet vor der Schiebetür). Über der Sofalehne bleibt der Dacheinzug frei, damit beim Sitzen niemand den Kopf anstößt.\nFilz-Wandtaschen: rechts über der Matratze zwischen Fenster und Schiebetür (Handy, Brille, Buch).\n{1}\nMika tagsüber: der ganze Boden vorne bis zur Sitzreihe ist frei, Liegematte 70 × 105 cm, darüber über 1 m Luft.", STAU_TEXT, MIKA_BRIDGE_TEXT),
  laengsstau: tr("KONZEPT – „Längssofa links + Querauszug“ mit Hochschrank hinter dem Fahrersitz\nWohnen und Schlafen wie „Längssofa links + Querauszug“: Längssofa links, nachts fährt der Querauszug 600 mm zur Mitte → Bett 1,80 m lang.\nNeu: Hochschrank hinter dem Fahrersitz (48 × 27 cm, 1,12 m hoch) – der schmale Spalt zwischen Sofa-Ende und Fahrersitz wird zum Kleiderschrank. Unten ein Apothekerauszug über die volle Höhe mit drei Fachböden, der 40 cm in den Gang fährt (Kleidung für zwei in Packwürfeln, Jacken). Darüber im Dacheinzug ein Oberfach mit Klappe.\n{0}\nDachkantenschränke: links nur über dem Heckbett (0,69 m, über dem Sofa bleibt Kopffreiheit), rechts 1,41 m über Bett und Tisch bis vor die Schiebetür.\n{1}\nMika tagsüber: Gang vom Seitenkasten bis vor die Sitzreihe, Liegematte 59 × 89 cm, darüber nur der Tisch in 70 cm Höhe.", STAU_TEXT, MIKA_BRIDGE_TEXT),
  baenkestau: tr("KONZEPT – „Zwei Längsbänke + Hundegasse“ mit Stauraum oben und Hund im Fahrerhaus\nWohnen und Schlafen wie „Zwei Längsbänke + Hundegasse“: zwei Längsbänke gegenüber, Tischplatte und Einlegeplatten werden nachts zum Bett 1,80 m.\n{0}\nDachkantenschränke nur über dem Heckbett (je 0,69 m) – über den Bänken lehnt ihr mit dem Kopf an der Wand, dort bleibt der Dacheinzug frei.\n{1}\nMika tagsüber: vorne zwischen Bank links und Schiebetür, Liegematte 71 × 66 cm, dazu der Gang zwischen den Bänken. Die enge Gasse unter den Einlegeplatten („Zwei Längsbänke + Hundegasse“) braucht er nachts nicht mehr.", STAU_TEXT, MIKA_BRIDGE_TEXT),
  rollrost: tr("KONZEPT – eine lange Bank für drei, Rollrost statt Auszug\nTag: Längsbank an der linken Wand (Sitzhöhe ca. 50 cm, 1,10 m lang, drei Plätze nebeneinander), gegenüber der Tisch an der Wandschiene rechts über dem Seitenkasten. Der Gang dazwischen (44 cm, vorne bis 72 cm) gehört dem Hund.\nNacht: zwei Rollroste (Latten auf Gurtband) werden vom Seitenkasten abgerollt und auf zwei Leisten über den Gang gelegt, Gang- und Fußteilmatratze drauf → Bett 1,80 m lang, hinten und über dem Gang 1,56 m breit, am Fußende 1,29 m (Schiebetür bleibt frei). Kein Auszug, keine Schienen: billig, leicht und kaum etwas kann klemmen.\nHeck: Heckküche.\nPowerstation: in der Bank vorne auf einem Vollauszug zum Gang. Seitenkasten rechts mit Schuhfach zur Schiebetür.\n{0}\nDachkantenschränke: links über dem Heckbett (0,69 m), rechts 1,41 m über Bett und Tisch.\n{1}\nMika tagsüber: der Gang zwischen Bank und Seitenkasten bis vor die Sitzreihe, Liegematte 60 × 90 cm.", STAU_TEXT, MIKA_BRIDGE_TEXT),
  boxenstau: tr("KONZEPT – „Modulboxen ohne Löcher im Blech“ (reversibel, keine Löcher im Blech) mit mehr Stauraum\nKüchenbox, Sitzbox und Klappbett wie „Modulboxen ohne Löcher im Blech“; alles bleibt in ca. 15 Minuten ausbaubar.\nDazu ohne Bohren: zwei Faltkisten hinter den Radkästen unter der hinteren Bettplatte, Filz-Wandtaschen mit Klettband auf dem Wandfilz links und rechts über der Matratze, ein Gepäcknetz im Fahrerhaus an den Haltegriffen und Stoff-Organizer an den Türverkleidungen (Hecktüren und Schiebetür). Dachkantenschränke und Dachstaufach gibt es hier bewusst nicht – sie bräuchten Nietmuttern im Blech.\n{0}\nMika tagsüber: der ganze Gang und Boden vorne, Liegematte 70 × 90 cm. Der Platz unter Klappteil 2 bleibt als Ausweichplatz, falls es im Fahrerhaus zu warm wird.", MIKA_BRIDGE_TEXT),
  dinette: tr("KONZEPT – Rock'n'Roll-Sitzgruppe, die Hundehöhle wird zum Stauraum-Podest\nWohnen und Schlafen wie „Rückbank mit Hundehöhle“: Bank mit Blick nach hinten und breiter Tisch, nachts Tisch absenken und Lehne nach vorne klappen → Bett ca. 2,0 m.\nNeu: Statt der Hundehöhle steht vorne ein Podest. Zwei Querschubladen (je 39 cm breit, 68 cm tief) fahren 45 cm in die Schiebetüröffnung – von draußen erreichbar (Schuhe, Werkzeug, Kleidung). Dahinter eine Tiefbox unter dem Deckel mit der Hundefuttertonne (15 l) und dem Reserve-Kanister (10 l). Nachts liegt die Lehne wie gehabt auf dem Podest.\n{0}\nDachkantenschränke: links und rechts nur über dem Kopfende hinten (je 0,49 m).\n{1}\nMika tagsüber: unter dem Tisch zwischen Küche und Bank, Liegematte 79 × 45 cm mit 66 cm Luft bis zur Tischplatte; das linke Tischbein steht dafür in Flucht der Radkasten-Blende.", STAU_TEXT, MIKA_BRIDGE_TEXT),
  hochbett: tr("KONZEPT – Hochbett, das gebaut bleibt, und darunter eine Garage\nFür Sommertage, an denen ihr draußen lebt: Das Bett liegt auf 56 cm (Matratzenoberkante ca. 68 cm) und bleibt gebaut. Das Fußteil besteht aus zwei Platten mit Matratzenstück: Die linke liegt tagsüber oben auf dem Bett, die rechte ist tagsüber eine Sitzbank (Sitzhöhe 50 cm, 43 × 50 cm) mit Einhängetisch an der linken Wand. Abends die Bank auf Betthöhe heben, die linke Platte daneben legen, zwei Klappbeine ausklappen – fertig. Bett 1,80 m lang, hinten 1,54 m breit, am Fußende 1,28 m (Schiebetür bleibt frei).\nDarunter: hinten die Heckküche (Induktion, Spüle, 10 l frisch / 5 l grau, Vorrat). Darüber ein 16 cm hohes Flachfach von der Hecktür aus für Campingstühle, Tisch und Packwürfel. Vorne eine Garage mit zwei Schwerlast-Auszügen nach vorne: Kompressor-Kühlbox Dometic CFF 12 (Deckel öffnet vor der Bettkante, Tag und Nacht – die Hundehöhle liegt daneben) und Powerstation (mit XT60 abstecken und herausheben).\nMika nachts: in der Höhle unter dem Fußteil links – Hundebett 46 × 48 cm, 45 cm Luft bis zur Platte, nach vorne offen; zum Ausstrecken hat er den Boden bis zur Sitzreihe davor. Er liegt direkt neben euch, nur eine Etage tiefer.\nMika tagsüber: vorne links bis zur Sitzreihe (Liegematte 50 × 76 cm, darüber nur der Tisch in 70 cm Höhe), daneben die Sitzbank.\nGrenze: Über der Matratze bleiben nur ca. 48 cm – aufsetzen im Bett geht nicht, Lesen nur liegend. Drinnen sitzt tagsüber nur eine Person bequem auf der Bank; das passt, wenn ihr wirklich draußen lebt."),
  tuerkueche: tr("KONZEPT – gekocht wird draußen an der Schiebetür\nDie Küche sitzt nicht im Heck, sondern als Block vorne rechts unter dem Fußteil. Ein Schwerlast-Auszug fährt 45 cm aus der Schiebetür: außen das Induktionsfeld, innen die Spüle, darunter 10 l frisch (liegend, mit Hahn) und 5 l grau. Ihr steht draußen auf der Bordsteinseite, der Hund liegt daneben, die Hecktür bleibt zu.\nTag: Das Fußteil (Platte mit festgeklettetem Matratzenstück, 0,63 × 1,20 m) ist am Bettkasten angeschlagen und steht hochgeklappt als Rückenlehne. Ihr sitzt auf dem Heckbett mit Blick aus der offenen Hecktür, davor ein Betttisch (60 × 38 cm, Klappfüße stehen auf der Matratze). Vorne bleibt der Boden frei.\nNacht: Fußteil nach vorne klappen (liegt auf der Türküche und zwei Klappbeinen) – ein Handgriff, keine Polster schieben. Bett 1,80 m lang, hinten 1,56 m breit, am Fußende 1,20 m (das Klappteil muss beim Hochklappen unter dem Dacheinzug bleiben).\nHeck: statt Küche zwei große Kleiderschubladen (Packwürfel für zwei) und die Powerstation auf einem Auszug zur Hecktür. Im Bettkasten davor eine Schuhschublade und ein Reservekanister.\n{0}\nDachkantenschränke: links und rechts über dem Heckbett (je 1,11 m).\n{1}\n{2}\nMika tagsüber: vorne links neben der Türküche, Liegematte 55 × 65 cm, dazu der Gang zur Schiebetür.", STAU_TEXT, COOLER_TEXT, MIKA_BRIDGE_TEXT),
  dachzelt: tr("KONZEPT – geschlafen wird auf dem Dach, der Laderaum ist Lager und Hundezimmer\nDer einfachste Umbau überhaupt: Hartschalen-Dachzelt entriegeln, es stellt sich mit Gasdruckfedern in ca. 1 Minute auf, Bettzeug bleibt drin. Liegefläche ca. 2,08 × 1,36 m auf 6-cm-Matratze, Fenster mit Moskitonetz auf allen Seiten. Teleskopleiter nachts am Heck.\nInnen braucht es dann kein Bett: hinten die Heckküche mit Kochauszug, Spülenauszug und Vorrat mit einer Ablage darüber; auf der Ablage stehen eine Eurobox und die Kompressor-Kühlbox Dometic CFF 12 (13 l, Deckel oben frei – von der Hecktür und von innen erreichbar, Tag und Nacht), links hinter dem Fahrersitz ein Regal bis 93 cm mit Euroboxen und der Powerstation auf einem Auszug, rechts über dem Radkasten eine Sitzkiste für zwei (Sitztiefe 38 cm) mit Rückenkissen, Klapptisch und Schuhfach zur Schiebetür.\nMika: tagsüber liegt er zwischen Radkasten und Sitzkiste (Matte 87 × 45 cm, über ihm nur der Klapptisch in 70 cm Höhe), nachts hat er den Boden vorne für sich (Hundebett 56 × 60 cm, Fenster offen mit Fliegengitter). Eine Leiter schafft er nicht – er schläft also eine Etage unter euch. Wenn er das nicht mag, ist dieser Grundriss nichts für euch.\nGrenzen: deutlich über Budget (Zelt ca. 2.300 €). Dachlast: Zelt ca. 60–70 kg plus Träger; zulässig sind beim Proace City laut Herstellerangaben ca. 100 kg bei der Fahrt – im Fahrzeugschein/Handbuch prüfen. Das Auto wird ca. 35 cm höher (Tiefgaragen!), braucht etwas mehr Sprit und ist bei Wind lauter. Keine Dachhaube und kein Dach-Solar möglich, deshalb Solarkoffer."),
  transportbox: tr("KONZEPT – der Hund fährt gesichert, nachts verschwindet seine Box\nTagsüber steht vorne links eine klappbare Alu-Transportbox (ca. 90 × 63 × 70 cm, innen Liegematte 60 × 85 cm), mit Gurten an den Zurrösen. Darin ist der Hund bei der Fahrt gesichert und hat seinen Rückzugsort. Abends klappt ihr sie auf 10 cm zusammen, sie liegt dann flach unter dem Fußteil.\nBett: hinten 1,17 m fest über Küche und Gestell. Das Fußteil (zwei Platten + Matratzenstück) liegt tagsüber gestapelt auf dem Heckbett und wird abends vorne auf zwei Klappbeine gelegt → 1,80 m lang, hinten 1,56 m breit, am Fußende 1,29 m.\nStauraum ohne Schreinerei: Zwischen den Radkästen ein Alu-Profilgestell mit Gleitboden. Links rutscht eine Eurobox (Kleidung) nach vorne heraus, rechts die Powerstation auf einem Vollauszug. Euroboxen packt ihr zu Hause und stellt sie nur noch hinein. Tagsüber steht vor dem Heckbett ein Stecktisch auf einem Bein in einer Bodenhülse.\nHeck: Küche mit Kochauszug, Spülenauszug und Vorrat.\n{0}\n{1}\nHinweis: Klappbare Alu-Boxen sind nicht crashgetestet. Eine geprüfte Box (z. B. nach ISO 27955 bzw. mit Crashtest des Herstellers) kostet ca. 700–1.000 € und lässt sich nicht falten – dann bleibt sie auch nachts stehen und das Fußteil wird schmaler.", COOLER_TEXT, MIKA_BRIDGE_BOX_TEXT),
  draussen: tr("KONZEPT – Wohnzimmer unter der Markise, im Auto wird nur geschlafen\nDie Küche ist eine Kiste (60 × 40 × 33 cm: Induktion, Spüleneinsatz, 10 l frisch, 5 l grau, Pumpe). Tagsüber steht sie draußen auf dem Campingtisch unter der 2,6-m-Markise an der Schiebetür, nachts unter dem Fußteil. Kochdunst, Hitze und Krümel bleiben draußen.\nAußendusche: 12-V-Duschpumpe am Zweitkanister (in der Sonne warm), geduscht wird an der offenen Schiebetür unter der Markise – nach Strand oder See auch für den Hund.\nBett: hinten 1,17 m fest. Das Fußteil (zwei Platten + Matratzenstück) liegt tagsüber auf dem Heckbett und kommt abends vorne auf zwei Klappbeine → 1,80 m lang, hinten 1,56 m breit, am Fußende 1,29 m.\nHeck: zwei große Kleiderschubladen und die Powerstation auf einem Auszug zur Hecktür. Im Bettkasten davor Schuhschublade und Reservekanister. Für Regentage ein Stecktisch vor dem Heckbett.\n{0}\nDachkantenschränke: links und rechts über dem Heckbett (je 1,11 m).\n{1}\n{2}\nMika tagsüber: vorne links bis zur Sitzreihe (Liegematte 59 × 66 cm, daneben steht die Kühlbox), draußen der Schatten unter der Markise.\nGrenze: Die Markise ist der Kostentreiber (ca. 650 €). Ein Tarp an der Dachreling (ca. 100 €) statt Markise spart ca. 550 €.", STAU_TEXT, COOLER_TEXT, MIKA_BRIDGE_TEXT),
  sofaklapp: tr("KONZEPT – die linke Betthälfte wird tagsüber zur Sofalehne\nTag: Die linke Betthälfte (47 cm breit, 1,80 m lang, Matratze festgeklettet) ist an einem Klavierband angeschlagen und steht hochgeklappt in der Bettmitte. Davor ein 72 cm tiefes Tagesbett mit Blick aus der offenen Schiebetür – Lümmeln, Lesen, Füße hochlegen. An der linken Wand bleibt eine 45 cm breite Gasse bis zur Sitzreihe: der Hundeplatz, und das linke Fenster bleibt frei.\nNacht: Betthälfte herunterklappen (zwei Klappbeine), Füllpolster in die Mitte legen → Bett 1,80 m lang, hinten 1,56 m breit, am Fußende 1,29 m (Schiebetür bleibt frei). Ein Handgriff statt Polster-Puzzle.\nUnter dem Tagesbett: zwei Schubladen zur Gasse (Kleidung, Hundesachen) und die Powerstation auf einem Auszug in die Schiebetür. Tisch an einer Wandschiene rechts vor dem Tagesbett. Heck: Küche mit Kochauszug, Spülenauszug und Vorrat.\n{0}\nDachkantenschränke: links über die volle Länge (über der Gasse), rechts 1,41 m bis vor die Schiebetür.\n{1}\n{2}\nMika tagsüber: in der Gasse an der linken Wand, Liegematte 45 × 90 cm, darüber volle Höhe.", STAU_TEXT, COOLER_TEXT, MIKA_BRIDGE_TEXT),
};

function describe(id: PresetId): string {
  const c = presetCosts(id);
  const fmt = (v: number) => v.toLocaleString(numberLocale());
  const lines = c.items.map((i) => `· ${i.label}: ${fmt(i.eur)} €${i.note ? ` (${i.note})` : ""}`);
  const noHoles = NO_BODY_HOLES.includes(id);
  const vent = !NO_ROOF_VENT.includes(id);
  const common =
    noHoles
      ? tr("DÄMMUNG UND STROM\nDämmung wie in den anderen Grundrissen (Alubutyl-Teilflächen, Armaflex 19/10 mm, heller Filz, Eichenlamellen an der Decke) – nur geklebt und geklemmt, ohne Bohrung. Powerstation 1.200 W / 1.024 Wh. Induktion nur mit Leistungsbegrenzung ≤ 1.000 W; 1 kWh reicht für ca. 1 Stunde Kochen.")
      : tr("GEMEINSAM IN DEN GRUNDRISSEN MIT FESTEM EINBAU\nDämmung");
  return tr("{0}\n\nGEPLANT FÜR 2 ERWACHSENE MIT HUND, APRIL BIS SEPTEMBER\nKeine Heizung eingeplant – das Geld geht in Luft, Schatten und Strom. Hitze ist für den Hund das größere Risiko als Kälte: nie im geschlossenen Auto lassen; Silber-Thermomatten für Front- und Seitenscheiben halten die Sonne draußen. Polster- und Hundedeckenbezüge abnehmbar und waschbar (Langhaar), Hundeplatz abwaschbar. 10 l Wasser reichen zu dritt im Sommer etwa einen Tag – einen zweiten 10-l-Kanister zum Nachfüllen mitnehmen.\n\n{1}{2}\n\nKOSTEN (Richtpreise, Stand 12/2026, ohne Werkzeug)\n{3}\nSUMME ca. {4} €\n\nHINWEISE\nFahrzeugkonturen (Radkästen, Schiebetürlage, Wandkrümmung) sind GESCHÄTZT – vor dem Zuschnitt messen. Sitzende Kopffreiheit ca. 66 cm über dem Polster bei der konservativen Innenhöhe 1.200 mm (bis ca. 73 cm bei 1.271 mm).", DESCRIPTIONS[id], common, noHoles ? "" : vent ? tr(": Alubutyl (Teilflächen, ca. 30–50 % der Blechfelder), Armaflex 19 mm an Wand/Dach, 10 mm am Boden. Boden und Wände mit hellem Filz, Decke mit Eichenlamellen (mit LED-Bändern in zwei Fugen). Dachhaube Berger Plus Fan 40 × 40 (mit Lüfter) zwischen den Dachträgern über dem vorderen Wohnbereich. Aufstellfenster links und rechts über der Liegefläche (Wandbereich hinter der Schiebetür) – zusammen mit dem Lüfter der Dachhaube zieht nachts Luft quer durchs Auto, Fliegengitter sind in den Rahmen.\nStrom: Powerstation 1.200 W / 1.024 Wh. Induktion nur mit Leistungsbegrenzung ≤ 1.000 W (ein 2.300-W-Feld würde die Powerstation überlasten); 1 kWh reicht für ca. 1 Stunde Kochen. Deshalb 200 W Solar + Landstrom eingeplant.") : tr(": Alubutyl (Teilflächen, ca. 30–50 % der Blechfelder), Armaflex 19 mm an Wand/Dach, 10 mm am Boden. Boden und Wände mit hellem Filz, Decke mit Eichenlamellen (mit LED-Bändern in zwei Fugen). Aufstellfenster links und rechts über der Liegefläche (Wandbereich hinter der Schiebetür) – gegenüber geöffnet zieht Luft quer durchs Auto, Fliegengitter sind in den Rahmen.\nStrom: Powerstation 1.200 W / 1.024 Wh. Induktion nur mit Leistungsbegrenzung ≤ 1.000 W (ein 2.300-W-Feld würde die Powerstation überlasten); 1 kWh reicht für ca. 1 Stunde Kochen. Deshalb 200 W Solar (als Koffer) + Landstrom eingeplant."), lines.join("\n"), fmt(c.total));
}

export function buildPresetProject(id: PresetId, mode: LivingMode = "day"): Project {
  const info = PRESETS.find((x) => x.id === id)!;
  const p = createProject(`Ausbau: ${info.label}`);
  p.layers = presetLayers();
  const b = new Builder(p);
  if (id === "klappsofa") buildKlappsofa(b);
  else if (id === "laengssofa") buildLaengssofa(b);
  else if (id === "rocknroll") buildRocknroll(b);
  else if (id === "festbett") buildFestbett(b);
  else if (id === "boxen") buildBoxen(b);
  else if (id === "baenke") buildBaenke(b);
  else if (id === "querstau") buildQuerStau(b);
  else if (id === "laengsstau") buildLaengsStau(b);
  else if (id === "baenkestau") buildBaenkeStau(b);
  else if (id === "rollrost") buildRollrost(b);
  else if (id === "boxenstau") buildBoxenStau(b);
  else if (id === "dinette") buildDinettePodest(b);
  else if (id === "hochbett") buildHochbett(b);
  else if (id === "tuerkueche") buildTuerkueche(b);
  else if (id === "dachzelt") buildDachzelt(b);
  else if (id === "transportbox") buildTransportbox(b);
  else if (id === "draussen") buildDraussen(b);
  else buildSofaKlapp(b);
  const holes = !NO_BODY_HOLES.includes(id);
  ceilingAndHatch(b, !NO_ROOF_VENT.includes(id));
  if (holes) windows(b);
  p.meta.notes = describe(id);
  // Generate the day ↔ night conversion animation (like the "Umbau-Animation erzeugen" button)
  p.modeAnimation = generateModeAnimation(p);
  delete p.modeAnimation.generatedAt;
  applyMode(p, mode);
  return p;
}
