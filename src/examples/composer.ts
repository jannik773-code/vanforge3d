import type { BuildRequirements, ConceptCandidate } from "../core/buildGenerator";
import { defaultFurniture, type FurnitureParams, type FurnitureType } from "../core/furnitureKit";
import { numberLocale, tr } from "../core/i18n";
import type { LivingMode, PartNode, Project } from "../core/model";
import { applyMode } from "../core/modes";
import { generateModeAnimation } from "../core/modeAnimation";
import { findProduct } from "../core/products";
import { addFurniture, createProject } from "../core/project";
import {
  Builder,
  COMMON_COSTS,
  FF,
  MIKA_BRIDGE_TEXT,
  MIKA_COSTS,
  MOBILE_INFRA_COSTS,
  ROOF_VENT,
  TABLE_Z,
  XW,
  Y0,
  ceilingAndHatch,
  mikaDay,
  mikaNightBridge,
  movePerMode,
  presetLayers,
  windows,
  type CostItem,
} from "./presets";

/**
 * Layout composer: builds new, complete layouts from the parametric furniture kit (core/furnitureKit.ts) instead of
 * picking one of the fixed presets. Every size is derived from the requirements (bed length from the tallest sleeper,
 * slat-bed depth from the pull-out overlap it needs, the dog's mat from its lying length), so a different person or dog
 * gives a different layout. The composer is deterministic: the same requirements always give the same candidates.
 *
 * A candidate is a combination of
 *  - a floor plan ("kamm": crosswise comb pull-out bed over the rear kitchen; "querbank": fixed rear bed, cross bench
 *    in front and infill boards; "laengsbank": fixed rear bed, longitudinal bench front left and infill boards),
 *  - a sofa depth (kamm: just deep enough for the pull-out, or 15 cm deeper for more storage),
 *  - an equipment package ("fest": windows, roof vent, shore power, cooler; "mobil": no cut-outs in the body,
 *    solar case, no cooler – the budget variant).
 * The generator measures and checks every candidate like a preset (collisions, motion paths, doors, storage …).
 */

export type FloorPlan = "kamm" | "querbank" | "laengsbank";
export type Equipment = "fest" | "mobil";

export interface LayoutSpec {
  plan: FloorPlan;
  equipment: Equipment;
  /** Lying length in mm (tallest sleeper + 10 cm). */
  bedLength: number;
  /** kamm: depth of the retracted bed (= sofa depth) in mm. */
  sofaDepth: number;
  dog: { enabled: boolean; lengthMm: number };
  /** Cut-outs in the body allowed (windows, roof vent in the "fest" package). */
  bodyHoles: boolean;
}

/** Composer candidates are marked so the UI can load them (they are not presets). */
export const COMPOSED_PREFIX = "komp-";

const KITCHEN_X = 565; // kitchen kit half width: between the frame walls of the slat bed (±570) and the wheel arches
const DECK_Z = FF + 382; // underside of the fixed rear bed board (infill plans)
const DECK_TOP = DECK_Z + 18;
const MATTRESS = 100;
const DOOR_X = 509; // furniture right of this stays out of the sliding door zone (Y ≥ 1,489)
const DOOR_Y = 1489;
const ARCH_Y1 = 1236; // wheel arches incl. lining end at Y 1,230
const COOLER = { w: 562, d: 235, h: 380 };
/** Front end of the cargo area the furniture may use (seats start at Y 2,287). */
const FRONT_LIMIT = 2270;

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const cm = (mm: number) => fmt(mm / 10);
const ceil10 = (v: number) => Math.ceil(v / 10) * 10;

/** Lying length from the tallest sleeper: body height + 10 cm, at least 1.80 m (registration). */
export function bedLengthFor(req: BuildRequirements): number {
  return Math.max(1800, ceil10(req.sleeperHeightCm * 10 + 100));
}

/** Shallowest retracted depth that still leaves 150 mm overlap of the pull-out slats on the front beam. */
export function minSofaDepth(bedLength: number): number {
  return ceil10((bedLength + 200) / 2);
}

function kit(type: FurnitureType, values: Record<string, number>): FurnitureParams {
  const p = defaultFurniture(type);
  p.values = { ...p.values, ...values };
  return p;
}

function hasCooler(s: LayoutSpec): boolean {
  return s.equipment === "fest" && Y0 + s.bedLength + 10 + COOLER.d <= FRONT_LIMIT;
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Shared modules                                                                                               */
/* ------------------------------------------------------------------------------------------------------------ */

/** Rear kitchen from the kit, back against the rear doors' side, pull-outs towards the rear doors. */
function rearKitchen(p: Project, height: number, sink: boolean) {
  addFurniture(p, kit("rearKitchen", { width: 2 * KITCHEN_X, depth: 650, height, cookWidth: 380, sinkWidth: sink ? 360 : 0, pantryDrawers: 2, worktop: 0 }), {
    name: "Heckküche (Werkbank, Auszüge zur Hecktür)",
    position: { x: -KITCHEN_X, y: Y0 + 15, z: FF },
  });
}

/** Plug-in table on one leg (floor socket), day only. */
function plugTable(b: Builder, x0: number, x1: number, y0: number, y1: number, leg: [number, number]) {
  const t = b.group("Stecktisch (tagsüber, nachts verstaut)", null, undefined, { modeOnly: "day" });
  b.part(t.id, "Tischplatte Eiche (Stecktisch)", [x0, y0, TABLE_Z], [x1 - x0, y1 - y0, 18], "oak", { edges: true });
  b.part(t.id, "Steckbein Tisch (Bodenhülse)", [leg[0], leg[1], FF], [30, 30, TABLE_Z - FF], "alu", { category: "hardware" });
}

/** Compressor cooler in front of the foot end on the left, behind the driver's seat: free above it day and night. */
function coolerFront(b: Builder, y0: number) {
  const g = b.group("Kühlbox vorne links vor dem Fußende (Tag und Nacht erreichbar)", null);
  b.part(g.id, "Kühlbox Dometic CFF 12 (Kompressor, 13 l)", [-740, y0, FF], [COOLER.w, COOLER.d, COOLER.h], "plastic", { productId: "dometic-cff-12" });
  b.part(g.id, "Halteleiste Kühlbox (Spanngurt an den Zurrösen)", [-740 + COOLER.w + 8, y0, FF], [20, COOLER.d, 60], "birch");
}

function powerStation(b: Builder, name: string, min: [number, number, number], rotated = false) {
  const g = b.group(name, null);
  b.part(g.id, "Powerstation Berger BEPS 1200", min, rotated ? [209, 329, 262] : [329, 209, 262], "plastic", { productId: "berger-beps-1200" });
}

/** The dog's day mat: lying length along the longer free side, at most the free rectangle. */
function dogMat(b: Builder, s: LayoutSpec, area: { x0: number; x1: number; y0: number; y1: number }, where: string) {
  if (!s.dog.enabled) return;
  const L = Math.max(600, s.dog.lengthMm + 50);
  const W = Math.round(L * 0.6);
  const ax = area.x1 - area.x0;
  const ay = area.y1 - area.y0;
  const alongX = ax >= ay;
  const lx = Math.min(ax, alongX ? L : W);
  const ly = Math.min(ay, alongX ? W : L);
  mikaDay(b, where, area.x0, area.x0 + lx, area.y0, area.y0 + ly);
}

/** Fixed rear bed over the kitchen (infill plans): wall ledges, board, mattress; front cleat for the infill boards. */
function rearDeck(b: Builder): number {
  const y1 = Y0 + 680;
  const g = b.group("Heckbett fest über der Küche", null);
  for (const [x, lbl] of [[-XW, "links"], [XW - 40, "rechts"]] as const) b.part(g.id, `Auflageleiste Wand ${lbl} (Heckbett)`, [x, Y0, DECK_Z - 40], [40, y1 - Y0, 40], "poplar");
  b.part(g.id, "Auflageleiste vorne (trägt die Einlegeplatten)", [-XW, y1 - 14, DECK_Z - 40], [2 * XW, 14, 40], "poplar");
  b.part(g.id, "Bettplatte hinten Birke 18 mm", [-XW, Y0, DECK_Z], [2 * XW, y1 - Y0, 18], "birch", { edges: true });
  b.part(g.id, "Matratze hinten Kaltschaum 10 cm", [-XW, Y0, DECK_TOP], [2 * XW, y1 - Y0, MATTRESS], "cushion-sand", { category: "solid" });
  return y1;
}

interface Infill {
  name: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * Infill boards and their mattress pieces: at night they lie at deck height, by day they are stacked on the rear bed.
 * Returns the number of boards.
 */
function infill(b: Builder, pieces: Infill[], legs: [number, number][], ledges: { y0: number; y1: number } | null) {
  const g = b.group("Einlegeplatten + Polster (tagsüber auf dem Heckbett gestapelt)", null);
  if (ledges)
    for (const [x, lbl] of [[-XW, "links"], [XW - 40, "rechts"]] as const)
      b.part(g.id, `Auflageleiste Wand ${lbl} (Einlegeplatten, über dem Radkasten)`, [x, ledges.y0, DECK_Z - 40], [40, ledges.y1 - ledges.y0, 40], "poplar");
  // Day: boards side by side on the rear mattress, the mattress pieces on top of them
  const SX = XW - 25; // stay clear of the window frames on the walls
  let x = -SX;
  let row = 0;
  let zMat = DECK_TOP + MATTRESS + 18;
  const boardRows: number[] = [];
  for (const pc of pieces) {
    const w = pc.x1 - pc.x0;
    if (x + w > SX) {
      x = -SX;
      row++;
    }
    boardRows.push(row);
    const n = b.part(g.id, `Einlegeplatte ${pc.name} Birke 18 mm`, [pc.x0, pc.y0, DECK_Z], [w, pc.y1 - pc.y0, 18], "birch", { edges: true });
    movePerMode(n, [x, Y0 + 10, DECK_TOP + MATTRESS + row * 18], [pc.x0, pc.y0, DECK_Z]);
    x += w;
  }
  zMat = DECK_TOP + MATTRESS + (Math.max(0, ...boardRows) + 1) * 18;
  for (const pc of pieces) {
    const m = b.part(g.id, `Matratze Einlegeteil ${pc.name} Kaltschaum 10 cm`, [pc.x0, pc.y0, DECK_TOP], [pc.x1 - pc.x0, pc.y1 - pc.y0, MATTRESS], "cushion-sand", { category: "solid" });
    movePerMode(m, [-XW + (XW * 2 - (pc.x1 - pc.x0)) / 2, Y0 + 10, zMat], [pc.x0, pc.y0, DECK_TOP]);
    zMat += MATTRESS;
  }
  for (const [lx, ly] of legs) b.part(g.id, "Klappbein Einlegeplatte Alu (nachts ausgeklappt)", [lx, ly, FF], [40, 40, DECK_Z - FF], "alu", { category: "hardware", modeOnly: "night" });
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Floor plans                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------ */

/** Crosswise comb pull-out bed from the kit over the rear kitchen; sofa by day, bed over the whole width at night. */
function composeKamm(b: Builder, s: LayoutSpec) {
  const p = b.p;
  const D = s.sofaDepth;
  const yFront = Y0 + D;
  rearKitchen(p, 350, true);
  addFurniture(p, kit("slatBed", { width: 2 * XW, depth: D, length: s.bedLength, height: 420, frameWidth: 1170, backWall: 0 }), {
    name: "Lattenrostbett Kammauszug quer (Werkbank)",
    position: { x: XW, y: yFront, z: FF },
    rotationZ: 180,
  });
  const top = FF + 420 + MATTRESS;
  const back = b.group("Sofa-Rückenpolster (tagsüber)", null, undefined, { modeOnly: "day" });
  b.part(back.id, "Rückenpolster Sofa (stehend)", [-775, Y0, top], [1550, 220, 380], "cushion-olive", { category: "solid" });
  powerStation(b, "Powerstation unter dem Bett (Zugang von vorne)", [200, Y0 + 15 + 650 + 30, FF]);
  plugTable(b, -20, 500, yFront + 100, yFront + 500, [450, yFront + 460]);
  dogMat(b, s, { x0: -590, x1: -40, y0: yFront + 30, y1: Y0 + s.bedLength }, "vorne links");
}

/** Fixed rear bed, cross bench in front (back to the cab), infill boards in between; table and dog in the middle by day. */
function composeQuerbank(b: Builder, s: LayoutSpec) {
  const p = b.p;
  rearKitchen(p, 380, true);
  const yDeck = rearDeck(b);
  const yEnd = Y0 + s.bedLength;
  const benchD = 500;
  const yb0 = yEnd - benchD;
  addFurniture(p, kit("storageBench", { width: DOOR_X + XW, depth: benchD, seatHeight: DECK_TOP + MATTRESS - FF, cushion: MATTRESS, lids: 2, backrest: 0 }), {
    name: "Stauraum-Querbank vorne (Werkbank, Blick nach hinten)",
    position: { x: -XW, y: yb0, z: FF },
  });
  const back = b.group("Rückenpolster Querbank (tagsüber)", null, undefined, { modeOnly: "day" });
  b.part(back.id, "Rückenpolster Querbank (stehend)", [-775, yEnd - 100, DECK_TOP + MATTRESS], [DOOR_X + 775 - 10, 100, 380], "cushion-olive", { category: "solid" });
  powerStation(b, "Powerstation in der Querbank (Fach links)", [-XW + 40, yb0 + 100, FF + 16]);
  const y0 = yDeck + 1;
  const y1 = yb0 - 14; // the lids' grip recesses stick out 10 mm
  // A long bed reaches past the start of the sliding door: there the right board stops at the door zone
  const yDoor = Math.min(y1, DOOR_Y - 1);
  const pieces: Infill[] = [
    { name: "Mitte links", x0: -XW, x1: 0, y0, y1 },
    { name: "Mitte rechts", x0: 1, x1: XW, y0, y1: yDoor },
  ];
  const legs: [number, number][] = [
    [-700, y1 - 40],
    [-60, y1 - 40],
    [20, yDoor - 40],
    [660, yDoor - 40],
  ];
  if (y1 > yDoor + 50) {
    pieces.push({ name: "Mitte rechts vorne", x0: 1, x1: DOOR_X, y0: yDoor + 1, y1 });
    legs.push([20, y1 - 40], [DOOR_X - 40, y1 - 40]);
  }
  infill(b, pieces, legs, { y0, y1: Math.min(y1, ARCH_Y1 - 6) });
  // the leg stands at the bench end of the table, the dog's mat lies behind it
  plugTable(b, -260, 340, yb0 - 450, yb0 - 50, [300, yb0 - 90]);
  dogMat(b, s, { x0: -590, x1: 560, y0: y0 + 20, y1: yb0 - 120 }, "Mitte");
}

/** Fixed rear bed, longitudinal bench front left, infill boards over the middle and beside the bench. */
function composeLaengsbank(b: Builder, s: LayoutSpec) {
  const p = b.p;
  rearKitchen(p, 380, true);
  const yDeck = rearDeck(b);
  const yEnd = Y0 + s.bedLength;
  const benchD = 500;
  const bx1 = -XW + benchD;
  const benchW = yEnd - ARCH_Y1;
  // two compartments only if the power station (329 mm) fits into one of them
  const lids = benchW >= 2 * 345 + 45 ? 2 : 1;
  addFurniture(p, kit("storageBench", { width: benchW, depth: benchD, seatHeight: DECK_TOP + MATTRESS - FF, cushion: MATTRESS, lids, backrest: 0 }), {
    name: "Stauraum-Längsbank vorne links (Werkbank)",
    position: { x: bx1, y: ARCH_Y1, z: FF },
    rotationZ: 90,
  });
  const back = b.group("Rückenpolster Längsbank (tagsüber)", null, undefined, { modeOnly: "day" });
  b.part(back.id, "Rückenpolster Längsbank (an der Wand)", [-XW + 4, ARCH_Y1 + 4, DECK_TOP + MATTRESS], [100, yEnd - ARCH_Y1 - 8, 380], "cushion-olive", { category: "solid" });
  powerStation(b, "Powerstation in der Längsbank (hinteres Fach)", [-590, ARCH_Y1 + 16, FF + 16], true);
  const y0 = yDeck + 1;
  const yMid = ARCH_Y1 - 2;
  const ySplit = Math.round((ARCH_Y1 + yEnd) / 2);
  infill(
    b,
    [
      { name: "Mitte links", x0: -XW, x1: 0, y0, y1: yMid },
      { name: "Mitte rechts", x0: 1, x1: XW, y0, y1: yMid },
      { name: "vorne hinten", x0: bx1 + 12, x1: DOOR_X, y0: ARCH_Y1, y1: ySplit },
      { name: "vorne vorne", x0: bx1 + 12, x1: DOOR_X, y0: ySplit + 1, y1: yEnd },
    ],
    [
      [-560, yMid - 40],
      [-20, yMid - 40],
      [540, yMid - 40],
      [bx1 + 20, ARCH_Y1],
      [DOOR_X - 40, ARCH_Y1],
      [bx1 + 20, ySplit - 20],
      [DOOR_X - 40, ySplit - 20],
      [bx1 + 20, yEnd - 40],
      [DOOR_X - 40, yEnd - 40],
    ],
    { y0, y1: yMid },
  );
  plugTable(b, bx1 + 20, bx1 + 520, ARCH_Y1 + 80, ARCH_Y1 + 480, [bx1 + 470, ARCH_Y1 + 440]);
  dogMat(b, s, { x0: -580, x1: 580, y0: y0 + 20, y1: yMid - 50 }, "Mitte");
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Costs and description                                                                                        */
/* ------------------------------------------------------------------------------------------------------------ */

/** Sheet price per m² by material, rough retail prices 12/2026 (same basis as the preset lists: 15 mm poplar ≈ 90 € per sheet). */
const SHEET_EUR: Record<string, number> = { poplar: 26, birch: 34, oak: 60, spruce: 15 };
/** Products whose price is already in the infrastructure lists. */
const IN_INFRA = new Set(["berger-beps-1200", "induction-1zone-1000", "sink-round-260", "canister-10l", "canister-5l-grey", "berger-plus-fan-40", "reimo-rw-style-500x300"]);

const area = (n: PartNode) => {
  const [a, b] = [n.size.x, n.size.y, n.size.z].sort((u, v) => v - u) as [number, number, number];
  return (a * b) / 1e6;
};

/** Infrastructure + furniture measured on the composed parts (sheet area, slides, cushions, hardware, products). */
export function composedCosts(p: Project, s: LayoutSpec): { items: CostItem[]; total: number } {
  const parts = p.nodes.filter((n): n is PartNode => n.type === "part");
  const infra =
    s.equipment === "mobil"
      ? MOBILE_INFRA_COSTS
      : s.bodyHoles
        ? COMMON_COSTS
        : COMMON_COSTS.filter((c) => c !== ROOF_VENT && !/Aufstellfenster|Innenrahmen mit Plissee/.test(c.label));
  let sheet = 0;
  let sheetM2 = 0;
  for (const n of parts) {
    if (n.category !== "panel" || n.productId) continue;
    const a = area(n);
    sheetM2 += a;
    sheet += a * (SHEET_EUR[n.materialId] ?? 40);
  }
  const slides = parts.filter((n) => /^Vollauszug (links|rechts)/.test(n.name)).length / 2;
  const cushionM2 = parts.filter((n) => n.category === "solid" && /cushion/.test(n.materialId)).reduce((a, n) => a + n.size.x * n.size.y, 0) / 1e6;
  const lids = p.nodes.filter((n) => n.type === "group" && n.joint?.type === "revolute").length;
  const legs = parts.filter((n) => /^Klappbein|^Steckbein/.test(n.name)).length;
  const products = parts.filter((n) => n.productId && !IN_INFRA.has(n.productId));
  const items: CostItem[] = [
    ...infra,
    { label: tr("Möbelholz für die Werkbank-Möbel (ca. {0} m² Zuschnitt inkl. Verschnitt)", fmt(sheetM2 * 1.15, 1)), eur: Math.round((sheet * 1.15) / 10) * 10 },
    ...(slides > 0 ? [{ label: tr("{0} Paar Vollauszüge", fmt(slides)), eur: Math.round(slides * 28) }] : []),
    { label: tr("Kaltschaum-Polster und Matratzen mit Bezug (ca. {0} m²)", fmt(cushionM2, 1)), eur: Math.round((cushionM2 * 140) / 10) * 10 },
    { label: tr("Beschläge: Scharniere, Push-Locks, Klapp- und Steckbeine"), eur: lids * 8 + legs * 12 + 20 },
    ...products.map((n) => {
      const pr = findProduct(n.productId);
      return { label: pr ? `${pr.manufacturer} ${pr.model}` : tr(n.name), eur: pr?.priceEur ?? 0 };
    }),
    // the fixed package already lists the small parts
    ...(s.equipment === "mobil" ? [{ label: tr("Kleinteile: Schrauben, Winkel, Kanten, Griffe, Push-Locks"), eur: 120 }] : []),
    ...(s.dog.enabled ? MIKA_COSTS : []),
  ];
  return { items, total: items.reduce((a, i) => a + i.eur, 0) };
}

function planTitle(s: LayoutSpec): string {
  if (s.plan === "kamm") return tr("Kammauszug quer über der Heckküche");
  if (s.plan === "querbank") return tr("Heckbett + Querbank mit Einlegeplatten");
  return tr("Heckbett + Längsbank mit Einlegeplatten");
}

function equipmentText(s: LayoutSpec): string {
  return s.equipment === "mobil"
    ? tr("Ausstattung „mobil“: keine Ausschnitte im Blech, Solarkoffer statt Dachmodul, Moskitonetze an Schiebe- und Hecktür, keine Kühlbox.")
    : tr("Ausstattung „fest“: {0}Landstrom, 200 W Solar auf dem Dach{1}.", s.bodyHoles ? `${tr("Aufstellfenster links und rechts, Dachhaube mit Lüfter")}, ` : "", hasCooler(s) ? `, ${tr("Kompressor-Kühlbox vorne links")}` : "");
}

function describe(s: LayoutSpec, costs: { items: CostItem[]; total: number }): string {
  const L = s.bedLength;
  let plan: string;
  if (s.plan === "kamm")
    plan = tr(
      "KONZEPT – neu zusammengesetzt aus Werkbank-Möbeln\nTag: Lattenrostbett aus der Werkbank quer im Heck als Sofa ({0} cm tief, Sitzhöhe ca. 52 cm), Rückenpolster an der Hecktür, davor ein Stecktisch.\nNacht: Der Kammauszug fährt {1} cm nach vorne → Bett {2} × 156 cm über die ganze Breite (Länge = Körpergröße + 10 cm). Querholme und Lattenstärke rechnet die Werkbank aus Last und Spannweite.\nUnter dem Bett: Heckküche aus der Werkbank (Induktion, Spüle mit 10 l frisch / 5 l grau, Vorrat) mit Auszügen zur Hecktür; die Rückwand des Bettunterbaus entfällt dafür. Dahinter die Powerstation, Zugang von vorne.",
      cm(s.sofaDepth),
      cm(L - s.sofaDepth),
      cm(L),
    );
  else if (s.plan === "querbank")
    plan = tr(
      "KONZEPT – neu zusammengesetzt aus Werkbank-Möbeln\nTag: Stauraum-Sitzbank aus der Werkbank quer vorne (Blick nach hinten, Sitzhöhe 50 cm, zwei Klappdeckel, Powerstation im linken Fach), davor ein Stecktisch. Hinten ein festes Bett über der Werkbank-Heckküche (Auszüge zur Hecktür) – tagsüber Liegewiese und Ablage für Einlegeplatten und Polster.\nNacht: zwei Einlegeplatten auf Wandleisten und Klappbeine legen, Polster drauf → Bett {0} cm lang, hinten 156 cm breit, an der Bank 129 cm (Schiebetür bleibt frei).",
      cm(L),
    );
  else
    plan = tr(
      "KONZEPT – neu zusammengesetzt aus Werkbank-Möbeln\nTag: Stauraum-Längsbank aus der Werkbank vorne links (Sitzhöhe 50 cm, Rückenpolster an der Wand, Powerstation im hinteren Fach), Stecktisch daneben, die rechte Seite bis zur Schiebetür bleibt frei. Hinten ein festes Bett über der Werkbank-Heckküche (Auszüge zur Hecktür).\nNacht: Einlegeplatten über die Mitte und neben die Bank legen, Polster drauf → Bett {0} cm lang, hinten 156 cm breit, vorne 129 cm (Schiebetür bleibt frei).",
      cm(L),
    );
  const dog = s.dog.enabled ? `\n${tr("Hund tagsüber: Liegematte auf dem freien Boden (Größe nach Liegelänge {0} cm).", cm(s.dog.lengthMm))}\n${MIKA_BRIDGE_TEXT}` : "";
  const lines = costs.items.map((i) => `· ${i.label}: ${fmt(i.eur)} €${i.note ? ` (${i.note})` : ""}`).join("\n");
  return tr("{0}\n{1}{2}\n\nKOSTEN (Richtpreise, Stand 12/2026, Möbel am Modell gezählt)\n{3}\nSUMME ca. {4} €\n\nHINWEIS: Alle Möbel sind Werkbank-Möbel – Maße, Latten und Auszüge lassen sich in der Werkbank exakt nachjustieren.", plan, equipmentText(s), dog, lines, fmt(costs.total));
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Build and candidates                                                                                         */
/* ------------------------------------------------------------------------------------------------------------ */

function buildRaw(s: LayoutSpec): Project {
  const p = createProject(`Ausbau: ${planTitle(s)}`);
  p.layers = presetLayers();
  const b = new Builder(p);
  if (s.plan === "kamm") composeKamm(b, s);
  else if (s.plan === "querbank") composeQuerbank(b, s);
  else composeLaengsbank(b, s);
  if (hasCooler(s)) coolerFront(b, Y0 + s.bedLength + 10);
  if (s.dog.enabled) mikaNightBridge(b);
  const holes = s.equipment === "fest" && s.bodyHoles;
  ceilingAndHatch(b, holes);
  if (holes) windows(b);
  return p;
}

/** Builds a composed layout in the given mode (with conversion animation and description, like a preset). */
export function buildComposed(s: LayoutSpec, mode: LivingMode = "day"): Project {
  const p = buildRaw(s);
  p.meta.notes = describe(s, composedCosts(p, s));
  p.modeAnimation = generateModeAnimation(p);
  delete p.modeAnimation.generatedAt;
  applyMode(p, mode);
  return p;
}

export function specId(s: LayoutSpec): string {
  return `${COMPOSED_PREFIX}${s.plan}-${s.equipment}${s.bodyHoles ? "" : "-dicht"}-${s.bedLength}-${s.plan === "kamm" ? s.sofaDepth : 0}-${s.dog.enabled ? s.dog.lengthMm : 0}`;
}

/** The layout specs the composer derives from the requirements. */
export function composedSpecs(req: BuildRequirements): LayoutSpec[] {
  const bedLength = bedLengthFor(req);
  const dog = { enabled: req.dog.enabled, lengthMm: Math.round(req.dog.lengthCm * 10) };
  const dMin = minSofaDepth(bedLength);
  const out: LayoutSpec[] = [];
  for (const equipment of ["fest", "mobil"] as const) {
    for (const sofaDepth of [dMin, dMin + 150]) out.push({ plan: "kamm", equipment, bedLength, sofaDepth, dog, bodyHoles: req.bodyHoles });
    out.push({ plan: "querbank", equipment, bedLength, sofaDepth: 0, dog, bodyHoles: req.bodyHoles });
    out.push({ plan: "laengsbank", equipment, bedLength, sofaDepth: 0, dog, bodyHoles: req.bodyHoles });
  }
  // A bed longer than the cargo area allows cannot be composed
  return out.filter((s) => Y0 + s.bedLength <= 2160);
}

/** Composed layouts as generator candidates. */
export function composedCandidates(req: BuildRequirements): ConceptCandidate[] {
  return composedSpecs(req).map((s) => {
    const costs = composedCosts(buildRaw(s), s);
    const kamm = s.plan === "kamm";
    return {
      id: specId(s),
      label: `${tr("Neu")}: ${planTitle(s)}${s.equipment === "mobil" ? ` (${tr("mobil")})` : ""}`,
      short: kamm
        ? tr("Werkbank-Lattenrostbett {0} × 156 cm, Sofa {1} cm tief, Heckküche darunter. {2}", cm(s.bedLength), cm(s.sofaDepth), equipmentText(s))
        : tr("Werkbank-Stauraumbank + Heckküche, Bett {0} × 156 cm mit Einlegeplatten. {1}", cm(s.bedLength), equipmentText(s)),
      bedSystem: kamm ? "pullout" : "infill",
      bodyHoles: s.equipment === "fest" && s.bodyHoles,
      roofTent: false,
      costEur: costs.total,
      composed: true,
      build: (mode: LivingMode) => buildComposed(s, mode),
    };
  });
}
