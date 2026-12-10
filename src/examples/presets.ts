import { newId } from "../core/ids";
import { applyMode } from "../core/modes";
import type { BuildLayer, GroupNode, Joint, LivingMode, PartCategory, PartNode, Project } from "../core/model";
import { createProject, nextPartNo } from "../core/project";

/**
 * Drei komplette Ausbau-Presets für den Toyota Proace City L2 (Kastenwagen).
 *
 * Fahrzeugkoordinaten (mm): X quer (0 = Fahrzeugmitte, links negativ), Y längs (0 = hintere Ladekante,
 * Laderaum bis 2.167 mm), Z hoch (0 = Laderaumboden). Alle Baugruppen liegen ohne eigene Verschiebung
 * im Fahrzeugsystem; Bauteile werden direkt mit Fahrzeugkoordinaten angelegt.
 *
 * Gemeinsame Annahmen (aus der Fahrzeugdefinition):
 *  - fertiger Boden Z = 28 (Alubutyl 2 + Armaflex 10 + Pappel 12 + Filz 4)
 *  - Wandverkleidung innen X = ±787 (Alubutyl 2 + Armaflex 19 + Pappel 4 + Filz 3); Möbel bleiben 6 mm davor (±781)
 *  - Radkästen mit Verkleidung: |X| ≥ 599,5, Y 350–1.230, Z bis 315 (GESCHÄTZT ±150 mm → Hinweise sind Absicht)
 *  - Decke: Alubutyl + Armaflex bis Z = 1.179, Holzlamellen Z 1.161–1.173
 *  - Schiebetür rechts Y 1.489–2.130 (GESCHÄTZT): stehende Möbel bleiben aus der Freihaltezone (X > 515) heraus
 */

type V3 = [number, number, number];

export type PresetId = "klappsofa" | "laengssofa" | "rocknroll";

export interface PresetInfo {
  id: PresetId;
  label: string;
  short: string;
}

export const PRESETS: PresetInfo[] = [
  { id: "klappsofa", label: "Preset 1 – Sofa quer + Kamm-Bettauszug", short: "Sofa in Fahrtrichtung, Bett zieht nachts nach vorne, Hund tagsüber vorne frei, nachts darunter" },
  { id: "laengssofa", label: "Preset 2 – Längssofa links + Querauszug", short: "Sofa an der linken Wand, Bett zieht nachts zur Seite, Hund rechts vorne an der Schiebetür" },
  { id: "rocknroll", label: "Preset 3 – Rückbank mit Hundehöhle", short: "Bank mit Klapplehne und Tisch, Hund hat eine feste Höhle vorne, Bett entsteht durch Umklappen" },
];

const FF = 28; // fertiger Boden
const XW = 781; // halbe nutzbare Breite für Möbel (6 mm vor der Wandverkleidung)
const XM = 594; // halbe Breite Heckmodul (zwischen den Radkästen)
const Y0 = 66; // Möbelbeginn hinten (Heckpfosten 60 mm + Luft)
const BED_Z = 382; // Unterkante Lattung/Bettplatte
const BED_TOP = 400; // Oberkante Bettplatte
const T = 15; // Plattenstärke Korpus (Pappel)
const TABLE_Z = 700; // Unterkante Tischplatte im Tagmodus (Sitz ca. 47–50 cm → Tisch 72 cm)

class Builder {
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

/* ---------- Auszüge in beliebiger Richtung ---------- */

/** Bezugssystem eines Auszugs: Frontebene f, Öffnungsrichtung dir. u = Breite, v = Tiefe in den Korpus hinein, w = Höhe (Z). */
interface Frame {
  dir: "-Y" | "+Y" | "+X";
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
  }
}

function axisOf(fr: Frame) {
  return fr.dir === "-Y" ? { x: 0, y: -1, z: 0 } : fr.dir === "+Y" ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
}

type Adder = (name: string, u0: number, v0: number, w0: number, su: number, sv: number, sw: number, mat: string, o?: { productId?: string; category?: PartCategory }) => void;

/**
 * Schublade mit Vollauszug zwischen u0..u1 (lichtes Fach) und w0..w1 (Höhe des Fachs).
 * kind "box": Schubkasten mit Zargen; "tray": Auszugsboden mit niedriger Front (z. B. für die Powerstation).
 * contents: Inhalt im System des Kastens (u wie Fach, v ab Innenseite Front, w ab Oberkante Kastenboden).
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
  // Führungsschienen (fest am Korpus)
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

/* ---------- gemeinsame Ausbaumodule ---------- */

function presetLayers(): BuildLayer[] {
  return [
    { id: "butyl-floor", label: "Alubutyl Boden (Teilflächen)", zone: "floor", thickness: 2, materialId: "alubutyl", enabled: true, visible: true },
    { id: "ins-floor", label: "Armaflex AF 10 mm Boden", zone: "floor", thickness: 10, materialId: "armaflex", enabled: true, visible: true },
    { id: "floorboard", label: "Bodenplatte Pappel 12 mm", zone: "floor", thickness: 12, materialId: "poplar", enabled: true, visible: true },
    { id: "felt-floor", label: "Bodenfilz hell 4 mm", zone: "floor", thickness: 4, materialId: "felt-light", enabled: true, visible: true },
    { id: "butyl-wall", label: "Alubutyl Wand (Teilflächen)", zone: "wall", thickness: 2, materialId: "alubutyl", enabled: true, visible: true },
    { id: "ins-wall", label: "Armaflex AF 19 mm Wand", zone: "wall", thickness: 19, materialId: "armaflex", enabled: true, visible: true },
    { id: "lining-wall", label: "Wandverkleidung Pappel 4 mm", zone: "wall", thickness: 4, materialId: "poplar", enabled: true, visible: true },
    { id: "felt-wall", label: "Wandfilz hell 3 mm", zone: "wall", thickness: 3, materialId: "felt-light", enabled: true, visible: true },
    { id: "butyl-roof", label: "Alubutyl Dach (Teilflächen)", zone: "ceiling", thickness: 2, materialId: "alubutyl", enabled: true, visible: true },
    { id: "ins-roof", label: "Armaflex AF 19 mm Dach", zone: "ceiling", thickness: 19, materialId: "armaflex", enabled: true, visible: true },
    { id: "arch-lining", label: "Radkasten: Alubutyl + Armaflex 10 + Filz", zone: "wheelarch", thickness: 15, materialId: "felt-light", enabled: true, visible: true },
  ];
}

/** Holzlamellen-Decke mit Aussparung für die Dachhaube, LED-Bänder, Dachhaube innen und außen. */
function ceilingAndHatch(b: Builder) {
  const g = b.group("Decke: Holzlamellen + Dachhaube", null);
  const hatch = { x0: -240, x1: 240, y0: 1280, y1: 1760 };
  for (let i = -6; i <= 6; i++) {
    const c = i * 100;
    const x0 = c - 45;
    const cut = x0 + 90 > hatch.x0 && x0 < hatch.x1;
    const spans: [number, number][] = cut ? [[Y0, hatch.y0 - 6], [hatch.y1 + 6, 2150]] : [[Y0, 2150]];
    for (const [ya, yb] of spans) b.part(g.id, `Deckenlamelle Eiche ${i + 7}`, [x0, ya, 1161], [90, yb - ya, 12], "oak");
  }
  for (const x of [-253, 247]) b.part(g.id, "LED-Band warmweiß (in Lamellenfuge)", [x, 120, 1166], [6, 2000, 4], "plastic", { category: "hardware" });
  // Innenrahmen der Dachhaube (Rollo + Fliegengitter), Haube selbst außen auf dem Dach
  const hg = b.group("Dachhaube Berger Plus Fan 40 × 40", g.id);
  b.part(hg.id, "Innenrahmen Dachhaube hinten", [hatch.x0, hatch.y0, 1145], [hatch.x1 - hatch.x0, 40, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Innenrahmen Dachhaube vorne", [hatch.x0, hatch.y1 - 40, 1145], [hatch.x1 - hatch.x0, 40, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Innenrahmen Dachhaube links", [hatch.x0, hatch.y0 + 40, 1145], [40, hatch.y1 - hatch.y0 - 80, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Innenrahmen Dachhaube rechts", [hatch.x1 - 40, hatch.y0 + 40, 1145], [40, hatch.y1 - hatch.y0 - 80, 28], "plastic", { category: "hardware" });
  b.part(hg.id, "Fliegengitter/Verdunkelungsrollo", [hatch.x0 + 40, hatch.y0 + 40, 1166], [hatch.x1 - hatch.x0 - 80, hatch.y1 - hatch.y0 - 80, 4], "felt-light", { category: "hardware" });
  // Außenteil (Haube, 593 × 450, 127 mm über Dach) zwischen den Dachträger-Querstreben
  b.part(hg.id, "Dachhaube Berger Plus Fan (außen)", [-225, 1520 - 296.5, 1253], [450, 593, 127], "plastic", { productId: "berger-plus-fan-40" });
}

/** Aufstellfenster links und rechts (über der Liegefläche, Wandbereich hinter der Schiebetür). */
function windows(b: Builder) {
  const g = b.group("Aufstellfenster links + rechts", null);
  const y0 = 420;
  const y1 = y0 + 527;
  const z0 = 560;
  const z1 = z0 + 327;
  for (const side of [-1, 1] as const) {
    const xi = side < 0 ? -XW : XW - 10; // Innenrahmen 10 mm stark
    const lbl = side < 0 ? "links" : "rechts";
    b.part(g.id, `Fensterrahmen oben ${lbl}`, [xi, y0, z1 - 30], [10, y1 - y0, 30], "plastic", { category: "hardware" });
    b.part(g.id, `Fensterrahmen unten ${lbl}`, [xi, y0, z0], [10, y1 - y0, 30], "plastic", { category: "hardware" });
    b.part(g.id, `Fensterrahmen hinten ${lbl}`, [xi, y0, z0 + 30], [10, 30, z1 - z0 - 60], "plastic", { category: "hardware" });
    b.part(g.id, `Fensterrahmen vorne ${lbl}`, [xi, y1 - 30, z0 + 30], [10, 30, z1 - z0 - 60], "plastic", { category: "hardware" });
    b.part(g.id, `Ausstellfenster ${lbl} (Scheibe)`, [side < 0 ? -XW : XW - 4, y0 + 30, z0 + 30], [4, y1 - y0 - 60, z1 - z0 - 60], "glass", { productId: "reimo-rw-style-500x300" });
  }
}

/**
 * Heckmodul zwischen den Radkästen (Y0 … yEnd) mit Heckküche:
 *  - links: Doppelauszug Kochen (oben Induktion, unten Töpfe)
 *  - Mitte: Spülenauszug (Spüle, 10 l Frischwasser, 5 l Grauwasser, Pumpe)
 *  - rechts: zwei Vorratsschubladen übereinander
 * Liefert die Baugruppe und die Y-Lage der Rückwand der Heckauszüge.
 */
function rearKitchen(b: Builder, g: GroupNode, yEnd: number, backY: number) {
  const id = g.id;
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
  const depth = backY - Y0 - 8;
  const zMid = 245;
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
  // Staufächer hinter den Radkästen (unter der Liegefläche)
  for (const side of [-1, 1] as const) {
    const x0 = side < 0 ? -XW : 600;
    const lbl = side < 0 ? "links" : "rechts";
    b.part(id, `Staufach hinter Radkasten ${lbl} – Boden`, [x0, Y0, FF], [XW - 600, 330 - Y0, T], "poplar");
    b.part(id, `Staufach hinter Radkasten ${lbl} – Front`, [x0, 330, FF + T], [XW - 600, T, 250], "poplar", { edges: true });
  }
  // Auflageleisten an der Wand für die Liegefläche über den Radkästen
  for (const side of [-1, 1] as const) b.part(id, `Auflageleiste Wand ${side < 0 ? "links" : "rechts"}`, [side < 0 ? -XW : XW - 40, Y0, BED_Z - 40], [40, yEnd - Y0, 40], "poplar");
}

/** Lattung quer zur Längsachse (Bett-Lamellen in Längsrichtung, Teilung 71 mm). */
function slatX(k: number): number {
  return -XW + 71 * k;
}

function tableOnWallRail(b: Builder, name: string, side: -1 | 1, y0: number, y1: number, depth: number) {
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

/* ---------- Preset 1: Sofa quer + Kamm-Bettauszug ---------- */

function buildKlappsofa(b: Builder) {
  const yEnd = 1060;
  const g = b.group("Heckmodul mit Küche, Powerstation und Bettauszug", null);
  rearKitchen(b, g, yEnd, 740);
  const id = g.id;
  // Vorderer Teil des Moduls (Zugang von vorne / Schiebetür)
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
  // feste Lamellen (gerade Plätze) und Kamm-Auszug (ungerade Plätze)
  for (let k = 0; k < 22; k += 2) b.part(id, `Bettlamelle fest ${k / 2 + 1}`, [slatX(k), Y0, BED_Z], [69, yEnd - Y0, BED_TOP - BED_Z], "birch");
  const ext = b.group("Bettauszug (Kamm, nachts 800 mm nach vorne)", id, { type: "prismatic", axis: { x: 0, y: 1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: 800, value: 0, label: "Bettauszug", modes: { day: 0, night: 800 } });
  for (let k = 1; k < 22; k += 2) b.part(ext.id, `Bettlamelle Auszug ${(k + 1) / 2}`, [slatX(k), 280, BED_Z], [69, 800, BED_TOP - BED_Z], "birch");
  b.part(ext.id, "Auszug-Querholm vorne", [-775, yEnd + 2, 342], [1550, 18, 40], "birch", { edges: true });
  for (const x of [-590, 550]) b.part(ext.id, "Auszug-Stützfuß (Filzgleiter)", [x, yEnd + 2, FF + 2], [40, 18, 342 - FF - 2], "birch");
  // Polster: Tag = Sitz + zwei Rückenpolster, Nacht = Matratze in 3 Teilen (je links/rechts)
  for (const [x0, w] of [[-XW, 780], [-XW + 782, 780]] as const) {
    b.part(id, "Sitzpolster", [x0, 475, BED_TOP], [w, 605, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  }
  for (const [x0, w] of [[-735, 734], [1, 734]] as const) {
    b.part(id, "Rückenpolster vorne (stehend)", [x0, 375, BED_TOP], [w, 100, 605], "cushion-olive", { category: "solid", modeOnly: "day" });
    b.part(id, "Rückenpolster hinten (stehend)", [x0, 270, BED_TOP], [w, 100, 605], "cushion-olive", { category: "solid", modeOnly: "day" });
  }
  // Teil 3 liegt auf dem Auszug (fährt mit; nachts darf er in den Schiebetürbereich ragen – Tür ist dann zu)
  const segs: [number, number, string][] = [[Y0, 671, id], [671, 1276, id], [1276 - 800, 1880 - 800, ext.id]];
  for (const [ya, yb, pid] of segs)
    for (const [x0, w] of [[-XW, 780], [-XW + 782, 780]] as const) b.part(pid, "Matratze Kaltschaum 10 cm", [x0, ya, BED_TOP], [w, yb - ya - 1, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  // Hundeplatz tagsüber vorne
  const dog = b.group("Hundeplatz vorne (Boden frei)", null);
  b.part(dog.id, "Hundematte 100 × 28 cm (Platz geht bis zur Sitzreihe)", [-500, 1884, FF], [1000, 280, 20], "felt-light", { category: "solid" });
  tableOnWallRail(b, "Tisch an Wandschiene links", -1, 1150, 1650, 480);
}

/* ---------- Preset 2: Längssofa links + Querauszug ---------- */

function buildLaengssofa(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });

  // Sofa links längs
  const s = b.group("Längssofa links mit Querauszug", null);
  const sy0 = 766;
  const sy1 = 1866;
  const sx1 = -205;
  // Über dem Radkasten (bis Y 1.236) ist das Sofa unten schmaler: Korpus innen ab X −594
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
  // Blenden vor den Stützfüßen des Auszugs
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
  // Polster
  b.part(s.id, "Sitzpolster Sofa", [-663, sy0 + 6, BED_TOP], [482, sy1 - sy0 - 12, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  b.part(s.id, "Rückenpolster Sofa (an der Wand)", [-765, sy0 + 6, BED_TOP], [100, sy1 - sy0 - 12, 580], "cushion-olive", { category: "solid", modeOnly: "day" });
  b.part(s.id, "Matratze Sofa Kaltschaum 10 cm", [-XW, sy0, BED_TOP], [600, sy1 - sy0, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
  b.part(s.id, "Matratze Auszug Kaltschaum 10 cm", [-175, sy0, BED_TOP], [594, sy1 - sy0, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  // Seitenkasten rechts: Liegefläche über dem Radkasten, vorne offenes Schuhfach zur Schiebetür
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

  tableOnWallRail(b, "Tisch an Wandschiene rechts", 1, 1080, 1440, 544);
}

/* ---------- Preset 3: Rückbank mit Klapplehne + Hundehöhle ---------- */

function buildRocknroll(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });

  // Bank (Sitz Blick nach hinten), Lehne klappt nachts nach vorne auf die Hundehöhle
  const bx0 = -XW;
  const bx1 = 509;
  const by0 = 1236; // hinter dem Radkasten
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

  // Hundehöhle: Ablage tagsüber, Auflage der Lehne nachts
  const h = b.group("Hundehöhle (Ablage / Bettauflage)", null);
  const hy0 = by1 + 6;
  const hy1 = by1 + 426; // endet 5 mm vor der B-Säule links
  b.part(h.id, "Deckplatte Hundehöhle", [bx0 + 6, hy0, BED_Z], [bx1 - bx0 - 6, hy1 - hy0, BED_TOP - BED_Z], "birch", { edges: true });
  for (const x of [bx0 + 6, bx1 - 40]) for (const y of [hy0, hy1 - 40]) b.part(h.id, "Stützfuß Hundehöhle", [x, y, FF], [40, 40, BED_Z - FF], "birch");
  b.part(h.id, "Hundematte 110 × 55 cm", [-700, hy0 + 48, FF], [1100, 500, 20], "felt-light", { category: "solid" });

  // Tisch zwischen Küche und Bank: tagsüber Tisch, nachts Bettplatte
  const t = b.group("Tisch / Bettplatte zwischen Küche und Bank", null);
  // Nachts liegt die Platte auf Leisten an Heckmodul und Bank, tagsüber auf zwei Steckbeinen
  b.part(t.id, "Auflageleiste Heckmodul", [-560, 760, BED_Z - 30], [1120, 12, 30], "birch");
  b.part(t.id, "Auflageleiste Bank", [-560, by0 - 12, BED_Z - 30], [1120, 12, 30], "birch");
  // Steckbeine stehen in Flucht der Bank-Trennwände, damit die Schubladen frei aufgehen
  for (const [x, w] of [[-270, 15], [228, 30]] as const) b.part(t.id, "Steckbein Tisch (nachts in der Bank verstaut)", [x, 943, FF], [w, 40, TABLE_Z - FF], "alu", { category: "hardware", modeOnly: "day" });
  const drop = TABLE_Z - BED_Z;
  const tj = b.group("Tisch (Tag oben, Nacht auf Betthöhe)", t.id, { type: "prismatic", axis: { x: 0, y: 0, z: -1 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: drop, value: 0, label: "Absenken", modes: { day: 0, night: drop } });
  b.part(tj.id, "Tischplatte Eiche", [-765, 774, TABLE_Z], [1530, by0 - 12 - 2 - 774, 18], "oak", { edges: true });
  b.part(t.id, "Polster Tischfeld (nachts)", [-XW, 774, BED_TOP], [2 * XW, by0 - 774 - 14, 100], "cushion-sand", { category: "solid", modeOnly: "night" });
}

/* ---------- Kosten ---------- */

interface CostItem {
  label: string;
  eur: number;
  note?: string;
}

const COMMON_COSTS: CostItem[] = [
  { label: "Powerstation Berger BEPS 1200 (1.024 Wh, 1.200 W)", eur: 469, note: "Fritz Berger" },
  { label: "Solarmodul 200 W (semiflexibel) + Halter, Dachdurchführung, Kabel", eur: 260 },
  { label: "Landstrom: CEE-Einspeisung, FI/LS, Kabel", eur: 140 },
  { label: "12-V-Verteilung: Sicherungsblock, Hauptschalter, XT60-Schnellkupplung, Kabel", eur: 120 },
  { label: "Licht: 2 LED-Bänder in den Deckenfugen, Dimmer, 2 Leselampen", eur: 110 },
  { label: "USB-C-PD-Ladebuchsen (2×)", eur: 50 },
  { label: "Dachhaube Berger Plus Fan 40 × 40 (Lüfter, LED, Rollo)", eur: 219, note: "Fritz Berger" },
  { label: "2 × Aufstellfenster Reimo RW Style 500 × 300", eur: 338, note: "Reimo, je 169 €" },
  { label: "2 × Innenrahmen mit Plissee + Fliegengitter, Holzrahmen", eur: 210 },
  { label: "Induktion 1 Zone (auf ≤ 1.000 W begrenzbar)", eur: 120 },
  { label: "Spüle Ø 260 + Klapphahn + 12-V-Pumpe", eur: 110 },
  { label: "Kanister 10 l Frisch- + 5 l Grauwasser", eur: 30 },
  { label: "Alubutyl 2 mm (ca. 3 m², Teilflächen)", eur: 70 },
  { label: "Armaflex AF 19 mm Wand/Dach + 10 mm Boden (ca. 10 m²)", eur: 290 },
  { label: "Filz hell Boden + Wände (ca. 10 m²) + Kontaktkleber", eur: 220 },
  { label: "Deckenlamellen Eiche 90 × 12 + Lattung", eur: 190 },
  { label: "Boden: Pappel 12 mm + Unterbau", eur: 90 },
  { label: "Kleinteile: Schrauben, Winkel, Kanten, Griffe, Push-Locks", eur: 160 },
];

const PRESET_COSTS: Record<PresetId, CostItem[]> = {
  klappsofa: [
    { label: "Möbelholz Pappel/Birke 15 mm (ca. 3 Platten)", eur: 270 },
    { label: "7 Paar Vollauszüge (Küche, Vorrat, Powerstation, Hundeschublade)", eur: 230 },
    { label: "Schwerlast-Auszugsschienen 800 mm für den Bettauszug (2 Paar)", eur: 140 },
    { label: "Matratze Kaltschaum 10 cm, 6 Teile, Bezug", eur: 420 },
    { label: "Tischschiene + Eichenplatte", eur: 90 },
  ],
  laengssofa: [
    { label: "Möbelholz Pappel/Birke 15 mm (ca. 3,5 Platten)", eur: 310 },
    { label: "8 Paar Vollauszüge (Küche, Vorrat, Sofa, Powerstation)", eur: 260 },
    { label: "Schwerlast-Auszugsschienen 600 mm für den Querauszug (2 Paar)", eur: 110 },
    { label: "Matratze/Polster Kaltschaum 10 cm, Bezug", eur: 440 },
    { label: "Tischschiene + Eichenplatte", eur: 90 },
  ],
  rocknroll: [
    { label: "Möbelholz Pappel/Birke 15 mm (ca. 3,5 Platten)", eur: 310 },
    { label: "8 Paar Vollauszüge (Küche, Vorrat, Bank, Powerstation)", eur: 260 },
    { label: "Klappbeschläge Lehne (2 Stück) + 4 Tischschienen", eur: 120 },
    { label: "Polster Kaltschaum 10 cm, Bezug", eur: 420 },
    { label: "Eichenplatte Tisch/Bettfeld", eur: 70 },
  ],
};

export function presetCosts(id: PresetId): { items: CostItem[]; total: number } {
  const items = [...COMMON_COSTS, ...PRESET_COSTS[id]];
  return { items, total: items.reduce((s, i) => s + i.eur, 0) };
}

const DESCRIPTIONS: Record<PresetId, string> = {
  klappsofa: `KONZEPT
Tag: Sofa quer in Fahrtrichtung (Sitzhöhe ca. 50 cm), Boden vorne komplett frei für den Hund (ca. 1,1 × 1,56 m bis zur Sitzreihe).
Nacht: Kamm-Bettauszug fährt 800 mm nach vorne (die Lamellen laufen zwischen den festen Lamellen), Polster umlegen → Bett 1,81 × 1,56 m über die ganze Breite. Der Hund liegt nachts unter dem Auszug (lichte Höhe ca. 35 cm, Seiten offen) oder vorne im Fußraum.
Heck (Hecktüren auf): Küche mit Doppelauszug links (oben Induktion, unten Töpfe), Spülenauszug Mitte (Spüle, 10 l Frisch-, 5 l Grauwasser, Pumpe), zwei Vorratsschubladen rechts. Kochfeld ca. 88 cm über der Straße.
Powerstation: vorne im Heckmodul auf einem Vollauszug, Zugang vom Wohnraum bzw. durch die Schiebetür; mit XT60-Schnellkupplung abstecken und am Griff herausheben.
Tisch: an einer Wandschiene links, nachts nach oben eingehängt.`,
  laengssofa: `KONZEPT
Tag: Längssofa an der linken Wand (Sitztiefe ca. 50 cm), Tisch an der Wandschiene rechts. Hund liegt rechts vorne an der Schiebetür (Boden frei ca. 0,7 × 1,4 m plus Einstieg).
Nacht: Querauszug fährt 600 mm aus dem Sofa zur Fahrzeugmitte, dazu Liegefläche auf dem Technikschrank rechts → Bett 1,80 m lang, hinten volle Breite 1,56 m; am Fußende rechts 36 cm schmaler, weil der Einstieg an der Schiebetür frei bleibt. Hund schläft unter dem Auszug (ca. 35 cm) oder im Einstieg.
Heck: gleiche Heckküche wie Preset 1 (Doppelauszug Kochen, Spülenauszug, Vorratsschubladen), darüber eine feste Liegefläche.
Powerstation: im Technikschrank rechts auf einem Auszug, der direkt in die Schiebetüröffnung fährt – am leichtesten erreichbar von außen; Landstrom-FI und Sicherungen dahinter.
Sofa: zwei große Schubladen zur Fahrzeugmitte.`,
  rocknroll: `KONZEPT
Tag: Sitzbank mit Blick nach hinten (Sitzhöhe ca. 50 cm) und breiter Tisch zwischen Bank und Heckküche – eine echte Sitzgruppe. Der Hund hat vorne eine eigene Hundehöhle (ca. 1,28 × 0,45 m überdacht, lichte Höhe ca. 35 cm, davor bis zur Sitzreihe weitere ca. 18 cm frei).
Nacht: Tisch auf Betthöhe absenken, Lehne nach vorne auf die Hundehöhle klappen, Füllpolster einlegen → Bett über die Hundehöhle, ca. 2,0 m lang; hinten und am Tisch volle Breite 1,56 m, ab der Bank 1,29 m (Einstieg an der Schiebetür bleibt frei). Der Hund bleibt nachts an seinem Platz.
Heck: gleiche Heckküche wie Preset 1.
Powerstation: in der Bank auf einem Auszug zur Schiebetür hin.`,
};

function describe(id: PresetId): string {
  const c = presetCosts(id);
  const fmt = (v: number) => v.toLocaleString("de-DE");
  const lines = c.items.map((i) => `· ${i.label}: ${fmt(i.eur)} €${i.note ? ` (${i.note})` : ""}`);
  return `${DESCRIPTIONS[id]}

GEMEINSAM IN ALLEN PRESETS
Dämmung: Alubutyl (Teilflächen, ca. 30–50 % der Blechfelder), Armaflex 19 mm an Wand/Dach, 10 mm am Boden. Boden und Wände mit hellem Filz, Decke mit Eichenlamellen (mit LED-Bändern in zwei Fugen). Dachhaube Berger Plus Fan 40 × 40 zwischen den Dachträgern über dem vorderen Wohnbereich. Aufstellfenster links und rechts über der Liegefläche (Wandbereich hinter der Schiebetür).
Strom: Powerstation 1.200 W / 1.024 Wh. Induktion nur mit Leistungsbegrenzung ≤ 1.000 W (ein 2.300-W-Feld würde die Powerstation überlasten); 1 kWh reicht für ca. 1 Stunde Kochen. Deshalb 200 W Solar + Landstrom eingeplant.

KOSTEN (Richtpreise, Stand 12/2026, ohne Werkzeug)
${lines.join("\n")}
SUMME ca. ${fmt(c.total)} €

HINWEISE
Fahrzeugkonturen (Radkästen, Schiebetürlage, Wandkrümmung) sind GESCHÄTZT – vor dem Zuschnitt messen. Sitzende Kopffreiheit ca. 66 cm über dem Polster bei der konservativen Innenhöhe 1.200 mm (bis ca. 73 cm bei 1.271 mm).`;
}

export function buildPresetProject(id: PresetId, mode: LivingMode = "day"): Project {
  const info = PRESETS.find((x) => x.id === id)!;
  const p = createProject(info.label.replace(/^Preset \d – /, "Ausbau: "));
  p.layers = presetLayers();
  const b = new Builder(p);
  if (id === "klappsofa") buildKlappsofa(b);
  else if (id === "laengssofa") buildLaengssofa(b);
  else buildRocknroll(b);
  ceilingAndHatch(b);
  windows(b);
  p.meta.notes = describe(id);
  applyMode(p, mode);
  return p;
}
