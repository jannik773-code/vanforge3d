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

export type PresetId = "klappsofa" | "laengssofa" | "rocknroll" | "solo" | "boxen" | "baenke";

export interface PresetInfo {
  id: PresetId;
  label: string;
  short: string;
}

export const PRESETS: PresetInfo[] = [
  { id: "klappsofa", label: "Preset 1 – Sofa quer + Kamm-Bettauszug", short: "Sofa in Fahrtrichtung, Bett zieht nachts nach vorne, Hund tagsüber vorne frei, nachts darunter" },
  { id: "laengssofa", label: "Preset 2 – Längssofa links + Querauszug", short: "Sofa an der linken Wand, Bett zieht nachts zur Seite, Hund rechts vorne an der Schiebetür" },
  { id: "rocknroll", label: "Preset 3 – Rückbank mit Hundehöhle", short: "Bank mit Klapplehne und Tisch, Hund hat eine feste Höhle vorne, Bett entsteht durch Umklappen" },
  { id: "solo", label: "Preset 4 – Solo-Längsbett + Innenküche", short: "Festes Bett links, Küchenzeile rechts mit Arbeitsplatte als Esstisch, Kompressor-Kühlbox – null Umbau, Kochen bei Regen drinnen" },
  { id: "boxen", label: "Preset 5 – Modulboxen ohne Löcher im Blech", short: "Zwei Boxen und ein Klappbett, alles in 15 Minuten heraus, kein Fenster/Dach-Ausschnitt – günstigstes Preset" },
  { id: "baenke", label: "Preset 6 – Zwei Längsbänke + Hundegasse", short: "Vier Sitzplätze gegenüber, Tischplatte wird nachts Einlegeplatte, Hund schläft im Gang unter dem Bett" },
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
function ceilingAndHatch(b: Builder, withHatch = true) {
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
function windows(b: Builder, o: { zRight?: number } = {}) {
  const g = b.group("Aufstellfenster links + rechts", null);
  const y0 = 420;
  const y1 = y0 + 527;
  for (const side of [-1, 1] as const) {
    const z0 = side > 0 && o.zRight ? o.zRight : 560;
    const z1 = z0 + 327;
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

/** Teil, das je Wohnmodus an einer anderen Stelle liegt (z. B. Tischplatte tagsüber oben, nachts als Bettplatte). */
function movePerMode(n: PartNode, day: V3, night: V3) {
  const t = (v: V3) => ({ position: { x: v[0], y: v[1], z: v[2] }, rotation: { x: 0, y: 0, z: 0 } });
  n.modeTransforms = { day: t(day), night: t(night) };
  n.transform = t(day);
}

/* ---------- Preset 4: Solo-Längsbett + Innenküche (ohne Umbau) ---------- */

function buildSolo(b: Builder) {
  // Bett links fest: 1.810 × 750 mm, darunter vier Auszüge zum Gang (Powerstation vorne an der Schiebetür)
  const bx1 = -46; // Innenkante Korpus (Front der Auszüge)
  const by1 = 1876;
  const g = b.group("Bettmodul links (fest, 1,81 × 0,75 m)", null);
  b.part(g.id, "Boden Bettmodul", [-XM, Y0, FF], [bx1 - -XM, by1 - Y0, T], "poplar");
  b.part(g.id, "Stirnseite hinten Bettmodul", [-XM, Y0, FF + T], [bx1 - -XM, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(g.id, "Stirnseite vorne Bettmodul", [-XM, by1 - T, FF + T], [bx1 - -XM, T, BED_Z - FF - T], "poplar", { edges: true });
  b.part(g.id, "Frontriegel oben Bettmodul", [bx1 - T, Y0 + T, 340], [T, by1 - Y0 - 2 * T, BED_Z - 340], "poplar", { edges: true });
  b.part(g.id, "Auflageleiste Wand links", [-XW, Y0, BED_Z - 40], [40, by1 - Y0, 40], "poplar");
  const cuts: [number, number, string, "box" | "tray"][] = [
    [Y0 + T, 586, "Kleiderschublade hinten", "box"],
    [601, 1106, "Kleiderschublade Mitte", "box"],
    [1121, 1371, "Schuhe & Hundezubehör", "box"],
    [1386, by1 - T, "Powerstation-Auszug (zur Schiebetür)", "tray"],
  ];
  const fr: Frame = { dir: "+X", f: bx1 };
  for (const [u0, u1, name, kind] of cuts) {
    if (u1 < by1 - T) b.part(g.id, `Trennwand nach ${name}`, [-XM + T, u1, FF + T], [bx1 - T - -XM - T, T, BED_Z - FF - T], "poplar");
    drawer(b, g.id, name, fr, u0, u1, FF + T, 336, 520, kind === "tray" ? 420 : 450, {
      kind,
      ...(kind === "tray"
        ? { contents: (add: Adder, inn: { u0: number; u1: number }) => add("Powerstation Berger BEPS 1200", (inn.u0 + inn.u1) / 2 - 164.5, 30, 0, 329, 209, 262, "plastic", { productId: "berger-beps-1200" }) }
        : {}),
    });
  }
  b.part(g.id, "XT60-/12-V-Schnellkupplung + Sicherungsverteiler", [-XM + T + 2, 1480, FF + T + 60], [10, 220, 110], "plastic", { category: "hardware" });
  b.part(g.id, "USB-C-Ladebuchsen (2×) + Leselampe", [bx1 - 4 - T, 300, 345], [4, 120, 30], "plastic", { category: "hardware" });
  for (const [ya, yb, k] of [[Y0, 666, 1], [667, 1266, 2], [1267, by1, 3]] as const) b.part(g.id, `Bettplatte Birke 18 mm (Teil ${k}, Klappe zum Stauraum)`, [-XW, ya, BED_Z], [bx1 + 15 - -XW, yb - ya, BED_TOP - BED_Z], "birch", { edges: true });
  b.part(g.id, "Matratze Kaltschaum 10 cm (1,81 × 0,75 m, bleibt liegen)", [-XW, Y0, BED_TOP], [750, by1 - Y0, 100], "cushion-sand", { category: "solid" });
  b.part(g.id, "Rückenkissen an der Wand (Tag)", [-765, 300, BED_TOP + 100], [110, 1300, 380], "cushion-olive", { category: "solid", modeOnly: "day" });
  b.part(g.id, "Kopfkissen + Decke (Nacht)", [-740, Y0 + 20, BED_TOP + 100], [660, 450, 60], "felt-light", { category: "solid", modeOnly: "night" });

  // Küchenzeile rechts auf Arbeitshöhe 70 cm – gleichzeitig Esstisch vom Bett aus
  const kx0 = 431;
  const ky1 = 1251; // endet vor der Schiebetür
  const k = b.group("Küchenzeile rechts (Arbeitsplatte 70 cm = Esstisch)", null);
  const zTop = 680;
  b.part(k.id, "Boden Küchenzeile hinter Radkasten", [kx0, Y0, FF], [XW - kx0, 330 - Y0, T], "poplar");
  b.part(k.id, "Boden Küchenzeile neben Radkasten", [kx0, 330, FF], [584 - kx0, ky1 - 330, T], "poplar");
  b.part(k.id, "Zwischenboden über Radkasten", [kx0 + T, 345, 342], [XW - kx0 - T, ky1 - T - 345, T], "poplar");
  b.part(k.id, "Stirnseite hinten Küche", [kx0, Y0, FF + T], [XW - kx0, T, zTop - FF - T], "poplar", { edges: true });
  b.part(k.id, "Stirnseite vorne Küche (zur Schiebetür)", [kx0, ky1 - T, FF + T], [XW - kx0, T, zTop - FF - T], "poplar", { edges: true });
  b.part(k.id, "Trennwand Wasser/Töpfe (unten)", [kx0 + T, 330, FF + T], [XW - kx0 - T, T, 545 - FF - T], "poplar");
  b.part(k.id, "Trennwand Töpfe/Vorrat", [kx0 + T, 790, 357], [XW - kx0 - T, T, zTop - 357], "poplar");
  b.part(k.id, "Blende unter der Arbeitsplatte", [kx0, Y0 + T, zTop - 40], [T, ky1 - Y0 - 2 * T, 40], "poplar", { edges: true });
  const kf: Frame = { dir: "-X", f: kx0 };
  drawer(b, k.id, "Wasserauszug (10 l frisch, 5 l grau)", kf, Y0 + T, 330, FF + T, 545, 330, 300, {
    contents: (add, inn) => {
      const cu = (inn.u0 + inn.u1) / 2;
      add("Frischwasser 10 l (mit 12-V-Tauchpumpe)", cu - 95, 0, 0, 190, 300, 270, "plastic", { productId: "canister-10l" });
      add("Ablage Grauwasser", cu - 95, 0, 271, 190, 300, 4, "birch");
      add("Grauwasser 5 l (Abfluss mit Steckkupplung)", cu - 95, 20, 276, 190, 250, 150, "plastic", { productId: "canister-5l-grey" });
    },
  });
  drawer(b, k.id, "Topfschublade (über Radkasten)", kf, 360, 790, 357, zTop - 45, 330, 300);
  drawer(b, k.id, "Vorratsschublade (über Radkasten)", kf, 805, ky1 - T, 357, zTop - 45, 330, 300);
  b.part(k.id, "Arbeitsplatte Eiche massiv 18 mm (mit Spülenausschnitt)", [kx0 - 6, Y0, zTop], [XW - 11 - kx0 + 6, ky1 - Y0, 18], "oak", { edges: true });
  b.part(k.id, "Spüle Ø 260 mit Klapphahn", [kx0 + 30, 86, zTop + 18 - 140], [280, 280, 140], "stainless", { productId: "sink-round-260" });
  b.part(k.id, "Induktionskochfeld 1 Zone (≤ 1.000 W, steht auf der Platte)", [kx0 + 30, 840, zTop + 18], [290, 340, 55], "plastic", { productId: "induction-1zone-1000" });
  b.part(k.id, "Offenes Fach neben dem Radkasten: Napf, Schuhe", [kx0 + T, 360, FF + T], [584 - kx0 - T, 6, 6], "felt-light", { category: "solid" });
  // Tischklappe: tagsüber hochgeklappt zum Bett hin, nachts abgenommen (Einhängebeschlag)
  const tf = b.group("Tischklappe an der Arbeitsplatte (Tag)", k.id, undefined, { modeOnly: "day" });
  b.part(tf.id, "Tischklappe Eiche 380 × 500", [kx0 - 6 - 380, 700, zTop], [380, 500, 18], "oak", { edges: true });
  b.part(tf.id, "Klappstütze (Einhängebeschlag)", [kx0 - 6 - 50, 940, zTop - 38], [50, 20, 38], "alu", { category: "hardware" });

  // Kompressor-Kühlbox vor dem Bett (hinter dem Fahrersitz), Deckel nach oben frei
  const f = b.group("Kühlbox hinter dem Fahrersitz", null);
  b.part(f.id, "Kühlbox Dometic CFF 12 (Kompressor, 13 l)", [-XW, 1892, FF], [562, 235, 380], "plastic", { productId: "dometic-cff-12" });
  b.part(f.id, "Halteleiste Kühlbox (mit Spanngurt an den Zurrösen)", [-XW + 570, 1892, FF], [20, 235, 60], "birch");

  const dog = b.group("Hundeplatz vorne rechts", null);
  b.part(dog.id, "Hundematte 52 × 83 cm (Platz geht bis zum Beifahrersitz)", [-20, 1300, FF], [520, 830, 15], "felt-light", { category: "solid" });
}

/* ---------- Preset 5: Modulboxen ohne Löcher im Blech ---------- */

function buildBoxen(b: Builder) {
  // Küchenbox: frei stehend zwischen den Radkästen, mit Spanngurten an den Zurrösen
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

  // Bettplatte hinten liegt auf der Küchenbox und auf Böcken über den Radkästen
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
  // Polster: tagsüber gefaltet als Sofa hinten, nachts ausgelegt
  b.part(bed.id, "Rückenpolster (gefaltete Klappmatratze)", [-XW, Y0, BED_TOP + 36], [2 * XW, 290, 400], "cushion-olive", { category: "solid", modeOnly: "day" });
  b.part(bed.id, "Sitzpolster hinten", [-XW, 360, BED_TOP + 36], [2 * XW, ky1 - 360, 100], "cushion-sand", { category: "solid", modeOnly: "day" });
  for (const [x0, y0, w, l, n] of [
    [-XW, Y0, 2 * XW, ky1 - Y0, "hinten"],
    [-XW, ky1 + 1, 2 * XW, 1236 - ky1 - 1, "Mitte"],
    [-XW, 1237, 560, 629, "vorne links"],
    [-220, 1237, 729, 629, "vorne rechts"],
  ] as const)
    b.part(bed.id, `Matratze Klappmatratze 10 cm (${n})`, [x0, y0, BED_TOP], [w, l, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  // Sitzbox vorne links mit Powerstation-Auszug zum Gang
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

  // Campingtisch frei stehend (auch draußen nutzbar)
  const t = b.group("Campingtisch frei stehend (Tag, auch draußen)", null, undefined, { modeOnly: "day" });
  b.part(t.id, "Tischplatte Campingtisch Alu/Bambus", [-250, 780, TABLE_Z], [600, 400, 18], "oak", { edges: true });
  for (const x of [-240, 310]) for (const y of [790, 1140]) b.part(t.id, "Tischbein Campingtisch", [x, y, FF], [30, 30, TABLE_Z - FF], "alu", { category: "hardware" });

  const dog = b.group("Hundeplatz (tagsüber Gang, nachts unter dem Klappteil)", null);
  b.part(dog.id, "Hundematte 60 × 90 cm", [-150, 1260, FF], [600, 860, 15], "felt-light", { category: "solid" });
}

/* ---------- Preset 6: Zwei Längsbänke + Hundegasse ---------- */

function buildBaenke(b: Builder) {
  const g = b.group("Heckmodul mit Küche", null);
  rearKitchen(b, g, 760, 745);
  for (let k = 0; k < 22; k++) b.part(g.id, `Bettlamelle hinten ${k + 1}`, [slatX(k), Y0, BED_Z], [69, 760 - Y0, BED_TOP - BED_Z], "birch");
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, BED_TOP], [2 * XW, 760 - Y0, 100], "cushion-sand", { category: "solid" });

  const by0 = 766;
  const ia = 221; // halbe Gangbreite
  // linke Bank (bis 1.866, über dem Radkasten innen ab X −594)
  {
    const s = b.group("Längsbank links (2 Sitzplätze, Powerstation)", null);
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
  // rechte Bank (endet vor der Schiebetür)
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
  // Tisch = Einlegeplatte, Fußteil rechts (nur nachts, ragt nicht in die Türzone)
  const m = b.group("Tisch / Einlegeplatten (nachts Bett über dem Gang)", null);
  const tp = b.part(m.id, "Tischplatte Eiche = Einlegeplatte 1", [-261, 880, TABLE_Z], [522, 550, 18], "oak", { edges: true });
  movePerMode(tp, [-261, 880, TABLE_Z], [-261, by0, BED_TOP]);
  b.part(m.id, "Tischbein (Steckbein in Bodenhülse)", [-130, 1300, FF], [30, 15, TABLE_Z - FF], "alu", { category: "hardware", modeOnly: "day" });
  b.part(m.id, "Einlegeplatte 2 (tagsüber hinter der Rückenlehne)", [-261, by0 + 551, BED_TOP], [522, 1866 - by0 - 551, 18], "birch", { edges: true, modeOnly: "night" });
  b.part(m.id, "Fußteil rechts (Steckplatte)", [ia + 1, 1481, BED_Z], [509 - ia - 1, 1866 - 1481, BED_TOP - BED_Z], "birch", { edges: true, modeOnly: "night" });
  b.part(m.id, "Klappbein Fußteil", [470, 1830, FF], [30, 30, BED_Z - FF], "alu", { category: "hardware", modeOnly: "night" });
  b.part(m.id, "Füllpolster Mitte 8 cm", [-260, by0, BED_TOP + 18], [520, 1866 - by0, 82], "cushion-sand", { category: "solid", modeOnly: "night" });
  b.part(m.id, "Matratze Fußteil rechts 10 cm", [261, 1481, BED_TOP], [509 - 261, 1866 - 1481, 100], "cushion-sand", { category: "solid", modeOnly: "night" });

  const dog = b.group("Hundegasse (tagsüber Gang, nachts Höhle unter den Einlegeplatten)", null);
  b.part(dog.id, "Hundematte 30 × 80 cm im Gang + Liegeplatz vorne", [-95, 1330, FF], [300, 810, 15], "felt-light", { category: "solid" });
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
  solo: [
    { label: "Möbelholz Pappel/Birke 15/18 mm (ca. 2,5 Platten)", eur: 230 },
    { label: "7 Paar Vollauszüge (4 unter dem Bett, 3 in der Küche)", eur: 230 },
    { label: "Arbeitsplatte Eiche massiv 1.200 × 360 + Tischklappe mit Einhängebeschlag", eur: 140 },
    { label: "Kompressor-Kühlbox Dometic CFF 12 (13 l)", eur: 349, note: "Dometic" },
    { label: "Matratze Kaltschaum 10 cm 181 × 75 + 2 Rückenkissen, Bezug", eur: 260 },
  ],
  boxen: [],
  baenke: [
    { label: "Möbelholz Pappel/Birke 15 mm (ca. 3,5 Platten)", eur: 310 },
    { label: "9 Paar Vollauszüge (Küche 5, Bänke 4)", eur: 290 },
    { label: "Einlegeplatten, Fußteil, Steckbein mit Bodenhülse, Klappbein", eur: 80 },
    { label: "Polster: 2 Bankmatratzen, Füllpolster, Fußteil, 2 Rückenkissen, Bezug", eur: 460 },
  ],
};

/** Preset 5 hat eine eigene, vollständige Liste (kein Blechausschnitt, kein fester Landstrom, Solarkoffer). */
const BOXEN_COSTS: CostItem[] = [
  { label: "Powerstation Berger BEPS 1200 (1.024 Wh, 1.200 W)", eur: 469, note: "Fritz Berger" },
  { label: "Solarkoffer 200 W faltbar (direkt an die Powerstation)", eur: 260 },
  { label: "Landstrom-Ladekabel (Schuko, durch den Türspalt)", eur: 40 },
  { label: "12-V-Verteilung: XT60-Schnellkupplung, Sicherungsverteiler, Kabel", eur: 60 },
  { label: "Licht: 2 LED-Bänder in den Deckenfugen, Dimmer, Leselampe", eur: 80 },
  { label: "Lüftung: 2 Fensterlüftungsgitter Fahrerhaus + 12-V-Lüfter", eur: 70 },
  { label: "Induktion 1 Zone (auf ≤ 1.000 W begrenzbar)", eur: 120 },
  { label: "Spüle Ø 260 + Klapphahn + 12-V-Pumpe", eur: 110 },
  { label: "Kanister 10 l Frisch- + 5 l Grauwasser", eur: 30 },
  { label: "Alubutyl 2 mm (ca. 3 m², Teilflächen)", eur: 70 },
  { label: "Armaflex AF 19 mm Wand/Dach + 10 mm Boden (geklebt, ca. 10 m²)", eur: 290 },
  { label: "Filz hell Boden + Wände (ca. 10 m²) + Kontaktkleber", eur: 220 },
  { label: "Deckenlamellen Eiche 90 × 12 + Lattung (geklebt/geklemmt)", eur: 190 },
  { label: "Boden: Pappel 12 mm (lose verlegt, an den Zurrösen gehalten)", eur: 90 },
  { label: "Möbelholz Pappel/Birke 15/18 mm (ca. 3 Platten)", eur: 270 },
  { label: "4 Paar Vollauszüge (Küche 3, Powerstation 1)", eur: 130 },
  { label: "Klappbeine, Klavierband, Spanngurte mit Zurrösen-Adaptern", eur: 90 },
  { label: "Klappmatratze Kaltschaum 10 cm, 4 Teile, Bezug", eur: 380 },
  { label: "Campingtisch (drinnen und draußen)", eur: 60 },
  { label: "Kleinteile: Schrauben, Winkel, Kanten, Griffe, Push-Locks", eur: 120 },
];

export function presetCosts(id: PresetId): { items: CostItem[]; total: number } {
  const items = id === "boxen" ? BOXEN_COSTS : [...COMMON_COSTS, ...PRESET_COSTS[id]];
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
  solo: `KONZEPT – für eine Person mit Hund, ohne jeden Umbau
Bett: fest an der linken Wand, 1,81 × 0,75 m, Matratze bleibt immer liegen. Tagsüber zwei Rückenkissen an der Wand → Sofa mit Blick zur Küche. Abends nur Kissen weg, Decke drauf, fertig. Kein Auszug, keine Polster-Puzzle.
Küche innen rechts auf 70 cm Arbeitshöhe (über dem Radkasten, endet vor der Schiebetür): Spüle hinten, Induktion vorne, darunter Wasserauszug (10 l frisch, 5 l grau übereinander), Topf- und Vorratsschublade. Kochen geht bei Regen drinnen – vom Bett aus im Sitzen oder kniend. Die Arbeitsplatte ist gleichzeitig der Esstisch; tagsüber kommt eine 38 cm Tischklappe zum Bett hin dazu (nachts abgenommen), dann ist es ein 74 cm tiefer Tisch direkt vor dem Sofa.
Gang: 46 cm zwischen Bett und Küche. Hund: Hundematte 52 × 83 cm vorne rechts zwischen Gang und Schiebetür, Tag und Nacht derselbe Platz – kein Umziehen für den Hund.
Unter dem Bett: vier Vollauszüge zum Gang (zwei Kleiderschubladen, Schuhe/Hundezubehör, Powerstation ganz vorne – direkt an der Schiebetür, also von außen erreichbar und mit XT60-Kupplung herausnehmbar).
Kühlbox: Kompressor Dometic CFF 12 hinter dem Fahrersitz am Bettende, Deckel nach oben frei, mit Spanngurt an den Zurrösen. Verbrauch ca. 150–250 Wh/Tag → mit 200 W Solar dauerhaft autark.
Fenster: das rechte Aufstellfenster sitzt höher (über der Arbeitsplatte, Unterkante ca. 69 cm, die Arbeitsplatte endet 1 cm vor dem Rahmen) – Lage am Fahrzeug prüfen, Dacheinzug!
Grenze: nur eine Liegefläche von 75 cm. Für zwei Personen eins der anderen Presets nehmen.`,
  boxen: `KONZEPT – reversibel, keine Löcher im Blech, günstigstes Preset
Zwei frei stehende Boxen, mit Spanngurten an den vorhandenen Zurrösen gehalten (für die Wohnmobil-Zulassung zusätzlich mit je 4 Schrauben in die Zurrösen-Gewinde – kein Bohren). In ca. 15 Minuten ist alles draußen und der Wagen wieder ein Transporter.
Küchenbox hinten (84 × 65 cm): Spülenauszug mit 10 l frisch, 5 l grau, Pumpe; daneben Kochauszug mit Induktion und darunter Vorrat. Kochen unter der offenen Hecktür.
Sitzbox vorne links (56 × 60 cm): Sitz mit Rückenkissen, darunter Powerstation auf Auszug zum Gang.
Klappbett: Die hintere Bettplatte liegt lose auf der Küchenbox und zwei Böcken auf den Radkästen. Tagsüber liegen die beiden Klappteile gestapelt darauf, die gefaltete Klappmatratze ist die Rückenlehne → Sofa hinten mit Blick nach vorne, dazu ein frei stehender Campingtisch (den man auch draußen nutzt). Nachts: Klappteil 1 über die Radkästen, Klappteil 2 mit vier Klappbeinen nach vorne, Matratze auslegen → 1,80 m lang, hinten 1,56 m breit, vorne 1,29 m (Schiebetür bleibt frei).
Hund: tagsüber der ganze Gang und Boden vorne, nachts unter Klappteil 2 (35 cm hoch, vorne offen) oder vorne im Fußraum.
Ohne Blechausschnitt: keine Dachhaube, keine Aufstellfenster. Lüftung über Lüftungsgitter in den Fahrerhaus-Seitenscheiben und einen 12-V-Lüfter; Strom über einen 200-W-Solarkoffer statt Dachmodul. Nachteil: weniger Licht und Luft als mit Fenstern, Kondenswasser im Winter beachten.`,
  baenke: `KONZEPT – vier Sitzplätze, Hund schläft mitten im Bett „darunter“
Tag: zwei Längsbänke gegenüber (Sitzhöhe ca. 50 cm), links 1,10 m lang, rechts 0,71 m (endet vor der Schiebetür). Dazwischen ein 44 cm Gang mit Tisch 52 × 55 cm auf einem Steckbein. Mit Besuch sitzt man zu viert, versetzt gegenüber.
Nacht: Tischplatte auf Betthöhe legen (sie ist Einlegeplatte 1), Einlegeplatte 2 und Fußteil rechts einstecken, Füllpolster rein → Bett 1,80 m lang, hinten und in der Mitte 1,56 m breit, am Fußende 1,29 m (Schiebetür bleibt frei).
Hund: tagsüber liegt er im Gang und vorne vor den Sitzen. Nachts wird der Gang zur Höhle unter den Einlegeplatten (35 cm hoch, nach vorne offen) – der Hund schläft mitten unter euch statt im Fußraum.
Heck: gleiche Heckküche wie Preset 1 (Doppelauszug Kochen, Spülenauszug mit 10 l, Vorrat), darüber feste Liegefläche.
Powerstation: in der linken Bank vorne auf einem Vollauszug zum Gang, dahinter Sicherungen, XT60 und Landstrom-FI. Rechte Bank: Hundeschublade und Schuhauszug zur Schiebetür.`,
};

function describe(id: PresetId): string {
  const c = presetCosts(id);
  const fmt = (v: number) => v.toLocaleString("de-DE");
  const lines = c.items.map((i) => `· ${i.label}: ${fmt(i.eur)} €${i.note ? ` (${i.note})` : ""}`);
  const common =
    id === "boxen"
      ? `DÄMMUNG UND STROM
Dämmung wie in den anderen Presets (Alubutyl-Teilflächen, Armaflex 19/10 mm, heller Filz, Eichenlamellen an der Decke) – nur geklebt und geklemmt, ohne Bohrung. Powerstation 1.200 W / 1.024 Wh. Induktion nur mit Leistungsbegrenzung ≤ 1.000 W; 1 kWh reicht für ca. 1 Stunde Kochen.`
      : `GEMEINSAM IN DEN PRESETS MIT FESTEM EINBAU
Dämmung`;
  return `${DESCRIPTIONS[id]}

${common}${id === "boxen" ? "" : `: Alubutyl (Teilflächen, ca. 30–50 % der Blechfelder), Armaflex 19 mm an Wand/Dach, 10 mm am Boden. Boden und Wände mit hellem Filz, Decke mit Eichenlamellen (mit LED-Bändern in zwei Fugen). Dachhaube Berger Plus Fan 40 × 40 zwischen den Dachträgern über dem vorderen Wohnbereich. Aufstellfenster links und rechts über der Liegefläche (Wandbereich hinter der Schiebetür).
Strom: Powerstation 1.200 W / 1.024 Wh. Induktion nur mit Leistungsbegrenzung ≤ 1.000 W (ein 2.300-W-Feld würde die Powerstation überlasten); 1 kWh reicht für ca. 1 Stunde Kochen. Deshalb 200 W Solar + Landstrom eingeplant.`}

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
  else if (id === "rocknroll") buildRocknroll(b);
  else if (id === "solo") buildSolo(b);
  else if (id === "boxen") buildBoxen(b);
  else buildBaenke(b);
  ceilingAndHatch(b, id !== "boxen");
  if (id !== "boxen") windows(b, id === "solo" ? { zRight: 690 } : {});
  p.meta.notes = describe(id);
  applyMode(p, mode);
  return p;
}
