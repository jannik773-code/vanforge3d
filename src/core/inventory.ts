import { inMode, worldBoxes } from "./buildGenerator";
import { numberLocale, tr } from "./i18n";
import type { InventoryItem, ItemFrequency, Project } from "./model";
import { findProduct } from "./products";
import { indexNodes } from "./transforms";
import { type Access, type Box3mm, type StorageAnalysis, type StorageBin } from "./storage";

/**
 * Inventory planning: the things to take along, and where they go.
 *
 * Every item is a box (packed or folded size) with weight, how often it is needed and whether it is needed at night.
 * The planner packs the items into the reachable storage of the storage analysis (core/storage.ts): daily items into
 * drawers and open compartments close to the access, night items where the bed does not block them, heavy items low
 * down, rare items into the remaining corners. Packing is a simple guillotine split of each storage box, so the result
 * is a sensible suggestion, not a packing proof. Items that fit nowhere say why (too big for every compartment, or the
 * compartments are full), so a drawer is never built for equipment that does not fit into it.
 */

export const FREQUENCY_LABEL: Record<ItemFrequency, string> = {
  daily: tr("täglich"),
  often: tr("gelegentlich"),
  rare: tr("selten"),
};

/** Starting list for two adults on summer trips. Dog items are included but switched off. */
export function defaultInventory(): InventoryItem[] {
  const it = (id: string, name: string, w: number, d: number, h: number, kg: number, frequency: ItemFrequency, extra: Partial<InventoryItem> = {}): InventoryItem => ({ id, name, w, d, h, kg, frequency, ...extra });
  return [
    it("kuehlbox", "Kühlbox (Kompressor)", 560, 350, 380, 13, "daily", { upright: true, productKind: "fridge" }),
    it("powerstation", "Powerstation 1.200 W", 330, 210, 265, 12, "often", { upright: true, productKind: "power" }),
    it("wasser", "Wasserkanister 10 l", 300, 190, 270, 11, "daily", { upright: true, productKind: "water" }),
    it("stuehle", "Campingstuhl (gefaltet)", 850, 150, 150, 2.5, "daily", { count: 2 }),
    it("tisch", "Campingtisch (gefaltet)", 700, 500, 70, 4, "daily"),
    it("kocher", "Gaskocher mit Kartuschen", 350, 280, 120, 2.5, "daily", { upright: true }),
    it("geschirr", "Geschirr und Kochtopf", 400, 300, 200, 4, "daily"),
    it("lebensmittel", "Lebensmittel (Box)", 400, 300, 250, 6, "daily", { count: 2, upright: true }),
    it("kleidung", "Kleidung (Packwürfel)", 400, 300, 150, 2.5, "daily", { count: 4, soft: true }),
    it("bettzeug", "Bettzeug und Kissen (tagsüber)", 600, 400, 300, 4, "daily", { soft: true }),
    it("hygiene", "Kulturbeutel und Handtücher", 350, 250, 150, 2, "daily", { soft: true }),
    it("nacht", "Stirnlampe, Ladekabel, Wasserflasche", 250, 150, 100, 1, "daily", { night: true }),
    it("hundefutter", "Hundefutter (Tonne)", 300, 250, 400, 7, "daily", { upright: true, enabled: false }),
    it("hundezeug", "Napf, Leine, Handtuch (Hund)", 400, 300, 150, 2, "daily", { soft: true, enabled: false }),
    it("werkzeug", "Werkzeug und Ersatzteile", 400, 200, 150, 5, "rare"),
    it("kabel", "Kabeltrommel und Adapter", 300, 300, 200, 4, "rare"),
    it("regen", "Regenjacken und Schuhe", 400, 300, 200, 3, "often", { soft: true }),
  ];
}

/** Fills missing or invalid fields (older file, hand edits) with safe values. */
export function normalizeInventory(raw: unknown): InventoryItem[] {
  if (!Array.isArray(raw)) return defaultInventory();
  const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  return raw
    .filter((r): r is Partial<InventoryItem> => !!r && typeof r === "object")
    .map((r, i) => ({
      ...r,
      id: typeof r.id === "string" && r.id ? r.id : `item-${i + 1}`,
      name: typeof r.name === "string" ? r.name : tr("Gegenstand"),
      w: num(r.w, 10, 3000, 300),
      d: num(r.d, 10, 3000, 200),
      h: num(r.h, 10, 3000, 200),
      kg: num(r.kg, 0, 200, 1),
      frequency: r.frequency === "daily" || r.frequency === "often" || r.frequency === "rare" ? r.frequency : "often",
      ...(r.count !== undefined ? { count: Math.round(num(r.count, 1, 50, 1)) } : {}),
    }));
}

export function inventoryOf(project: Project): InventoryItem[] {
  return project.planning?.inventory ?? defaultInventory();
}

export type PlacementStatus = "placed" | "builtin" | "unplaced";

export interface Placement {
  itemId: string;
  /** Piece number (0 … count − 1) */
  piece: number;
  name: string;
  status: PlacementStatus;
  compartmentId?: string;
  /** Where: furniture group and position in words */
  where?: string;
  access?: Access;
  nightOk?: boolean;
  /** Box the item occupies (world mm) */
  box?: Box3mm;
  /** Why it was not placed, or a warning for a placed item */
  note?: string;
}

export interface InventoryPlan {
  placements: Placement[];
  /** Pieces in total, placed (incl. built in), not placed */
  pieces: number;
  placed: number;
  unplaced: number;
  /** Volume and weight of all enabled pieces */
  volumeL: number;
  kg: number;
  /** Reachable storage of the build and what is left after packing, litres */
  storageL: number;
  freeL: number;
  /** Per compartment: litres used by items and the item names */
  fill: { compartmentId: string; usedL: number; litres: number; items: string[] }[];
}

interface FreeBox extends Box3mm {
  bin: StorageBin;
}

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const sizeText = (a: number, b: number, c: number) => tr("{0} × {1} × {2} cm", fmt(a / 10), fmt(b / 10), fmt(c / 10));
const vol = (b: Box3mm) => (b.max.x - b.min.x) * (b.max.y - b.min.y) * (b.max.z - b.min.z);
const MIN_FREE = 60;
/** How convenient an access is (0 = best). */
const ACCESS_EFFORT: Record<Access, number> = { drawer: 0, open: 0.3, flap: 0.5, top: 1.2, none: 9 };

/** Box orientations (x, y, z sizes) an item may take. Upright items only turn about the vertical axis. */
function orientations(it: InventoryItem): [number, number, number][] {
  const { w, d, h } = it;
  if (it.upright) return [[w, d, h], [d, w, h]];
  return [
    [w, d, h],
    [d, w, h],
    [w, h, d],
    [h, w, d],
    [d, h, w],
    [h, d, w],
  ];
}

interface Fit {
  size: [number, number, number];
  rest: FreeBox[];
}

/** Guillotine splits of a free box after placing an item of size s in its lower corner: x first or y first. */
function splits(f: FreeBox, s: [number, number, number]): FreeBox[][] {
  const { min, max } = f;
  const top: FreeBox = { bin: f.bin, min: { x: min.x, y: min.y, z: min.z + s[2] }, max: { x: min.x + s[0], y: min.y + s[1], z: max.z } };
  const xFirst: FreeBox[] = [
    { bin: f.bin, min: { x: min.x + s[0], y: min.y, z: min.z }, max: { ...max } },
    { bin: f.bin, min: { x: min.x, y: min.y + s[1], z: min.z }, max: { x: min.x + s[0], y: max.y, z: max.z } },
    top,
  ];
  const yFirst: FreeBox[] = [
    { bin: f.bin, min: { x: min.x, y: min.y + s[1], z: min.z }, max: { ...max } },
    { bin: f.bin, min: { x: min.x + s[0], y: min.y, z: min.z }, max: { x: max.x, y: min.y + s[1], z: max.z } },
    top,
  ];
  const keep = (b: FreeBox) => b.max.x - b.min.x >= MIN_FREE && b.max.y - b.min.y >= MIN_FREE && b.max.z - b.min.z >= MIN_FREE;
  return [xFirst.filter(keep), yFirst.filter(keep)];
}

/**
 * Best way to put the item into the free box: the lowest orientation (stable, keeps the space above free), and among
 * those the split that leaves the biggest single box (so long items still find room later).
 */
function fitIn(it: InventoryItem, f: FreeBox | Box3mm): Fit | null {
  const fx = f.max.x - f.min.x;
  const fy = f.max.y - f.min.y;
  const fz = f.max.z - f.min.z;
  const fb = f as FreeBox;
  const sizes = orientations(it).filter((o) => o[0] <= fx && o[1] <= fy && o[2] <= fz);
  if (!sizes.length && it.soft) {
    // Soft items take the shape of the space: as wide and deep as the box allows (up to 1.5 × their longest side)
    const v = it.w * it.d * it.h;
    const longest = Math.max(it.w, it.d, it.h) * 1.5;
    const a = Math.min(fx, longest);
    const b = Math.min(fy, longest);
    const c = Math.ceil(v / (a * b));
    if (c <= fz && c >= 40) sizes.push([a, b, c]);
  }
  let best: (Fit & { big: number }) | null = null;
  for (const size of sizes)
    for (const rest of splits(fb, size)) {
      const big = Math.max(0, ...rest.map(vol));
      if (!best || size[2] < best.size[2] || (size[2] === best.size[2] && big > best.big)) best = { size, rest, big };
    }
  return best;
}

function score(it: InventoryItem, f: FreeBox, size: [number, number, number], floorZ: number): number {
  const effort = ACCESS_EFFORT[f.bin.access] + f.bin.reachMm / 300;
  let s = it.frequency === "daily" ? 2 * effort : it.frequency === "often" ? effort : -0.6 * effort;
  if (it.night && !f.bin.nightOk) s += 6;
  if (it.kg >= 5) s += ((f.min.z - floorZ) / 250) * (it.kg / 10);
  s += (1 - (size[0] * size[1] * size[2]) / vol(f)) * 0.8;
  return s;
}

/** Packs the inventory into the reachable storage of the build. */
/** A built-in battery replaces the portable power station of the packing list. */
const suppliesItem = (kind: string | undefined, wanted: string) => kind === wanted || (wanted === "power" && kind === "battery");

export function planInventory(items: readonly InventoryItem[], storage: StorageAnalysis, project: Project): InventoryPlan {
  const active = items.filter((i) => i.enabled !== false);
  const compById = new Map(storage.compartments.map((c) => [c.id, c]));
  const free: FreeBox[] = storage.compartments.flatMap((c) => c.bins.map((bin) => ({ bin, min: { ...bin.min }, max: { ...bin.max } })));
  const allBins = storage.compartments.flatMap((c) => c.bins);
  const floorZ = storage.grid.interior.z0;
  const placements: Placement[] = [];
  const usedByComp = new Map<string, { used: number; items: string[] }>();

  // Products already modelled in the build (cooler, power station, canister) are built in
  const day = inMode(project, "day");
  const index = indexNodes(day.nodes);
  const products = worldBoxes(day, "day").filter((b) => b.node.productId);
  const usedProducts = new Set<string>();

  const pieces: { it: InventoryItem; piece: number }[] = [];
  for (const it of active) for (let n = 0; n < (it.count ?? 1); n++) pieces.push({ it, piece: n });
  const rank: Record<ItemFrequency, number> = { daily: 0, often: 1, rare: 2 };
  // Night items first (few good places), then by frequency; rigid before soft items (soft ones fill the leftovers),
  // long items before short ones (they need a long box)
  const longest = (i: InventoryItem) => Math.max(i.w, i.d, i.h);
  pieces.sort(
    (a, b) =>
      Number(!!b.it.night) - Number(!!a.it.night) ||
      rank[a.it.frequency] - rank[b.it.frequency] ||
      Number(!!a.it.soft) - Number(!!b.it.soft) ||
      longest(b.it) - longest(a.it) ||
      b.it.w * b.it.d * b.it.h - a.it.w * a.it.d * a.it.h,
  );

  for (const { it, piece } of pieces) {
    const base = { itemId: it.id, piece, name: it.name };
    if (it.productKind) {
      const prod = products.find((b) => !usedProducts.has(b.node.id) && suppliesItem(findProduct(b.node.productId)?.kind, it.productKind!));
      if (prod) {
        usedProducts.add(prod.node.id);
        const top = index.get(prod.topId);
        placements.push({ ...base, status: "builtin", where: tr("eingebaut: {0}", tr(top && top.id !== prod.node.id ? top.name : prod.node.name)), box: { min: prod.min.clone(), max: prod.max.clone() } });
        continue;
      }
    }
    let best: { f: FreeBox; fit: Fit; s: number } | null = null;
    for (const f of free) {
      const fit = fitIn(it, f);
      if (!fit) continue;
      const s = score(it, f, fit.size, floorZ);
      if (!best || s < best.s) best = { f, fit, s };
    }
    if (!best) {
      placements.push({ ...base, status: "unplaced", note: unplacedReason(it, allBins, storage) });
      continue;
    }
    const { f } = best;
    const size = best.fit.size;
    free.splice(free.indexOf(f), 1, ...best.fit.rest);
    const comp = compById.get(f.bin.compartmentId);
    const u = usedByComp.get(f.bin.compartmentId) ?? { used: 0, items: [] };
    u.used += size[0] * size[1] * size[2];
    u.items.push(it.name);
    usedByComp.set(f.bin.compartmentId, u);
    placements.push({
      ...base,
      status: "placed",
      compartmentId: f.bin.compartmentId,
      where: comp ? `${tr(comp.owner)} · ${comp.location}` : f.bin.compartmentId,
      access: f.bin.access,
      nightOk: f.bin.nightOk,
      box: { min: { ...f.min }, max: { x: f.min.x + size[0], y: f.min.y + size[1], z: f.min.z + size[2] } },
      ...(it.night && !f.bin.nightOk ? { note: tr("Nachts blockiert – besser in ein Fach, das bei gebautem Bett erreichbar bleibt.") } : it.frequency === "daily" && f.bin.access === "top" ? { note: tr("Täglich gebraucht, liegt aber unter einem Deckel/Polster.") } : {}),
    });
  }
  // Keep the list order of the inventory for display
  const order = new Map(active.map((it, i) => [it.id, i]));
  placements.sort((a, b) => order.get(a.itemId)! - order.get(b.itemId)! || a.piece - b.piece);

  const storageL = allBins.reduce((s, b) => s + vol(b), 0) / 1e6;
  const usedL = [...usedByComp.values()].reduce((s, u) => s + u.used, 0) / 1e6;
  const placed = placements.filter((p) => p.status !== "unplaced").length;
  return {
    placements,
    pieces: placements.length,
    placed,
    unplaced: placements.length - placed,
    volumeL: Math.round(pieces.reduce((s, p) => s + p.it.w * p.it.d * p.it.h, 0) / 1e6),
    kg: Math.round(pieces.reduce((s, p) => s + p.it.kg, 0) * 10) / 10,
    storageL: Math.round(storageL),
    freeL: Math.max(0, Math.round(storageL - usedL)),
    fill: storage.compartments
      .filter((c) => usedByComp.has(c.id))
      .map((c) => ({ compartmentId: c.id, usedL: Math.round(usedByComp.get(c.id)!.used / 1e6), litres: c.litres, items: usedByComp.get(c.id)!.items })),
  };
}

function unplacedReason(it: InventoryItem, bins: StorageBin[], storage: StorageAnalysis): string {
  const size = sizeText(it.w, it.d, it.h);
  const fitsEmpty = bins.find((b) => fitIn(it, b));
  if (fitsEmpty) {
    const c = storage.compartments.find((x) => x.id === fitsEmpty.compartmentId);
    return tr("Kein Platz mehr frei – würde leer in {0} passen.", c ? tr(c.owner) : fitsEmpty.compartmentId);
  }
  const cav = storage.cavities.find((c) => fitIn(it, c));
  if (cav) return tr("Passt in kein Fach ({0}), aber in den ungenutzten Hohlraum {1} ({2} l), wenn dort ein Fach entsteht.", size, cav.location, fmt(cav.litres));
  const biggest = [...bins].sort((a, b) => vol(b) - vol(a))[0];
  return biggest
    ? tr("Zu groß für jedes Fach ({0}); größtes Fach {1}.", size, sizeText(biggest.max.x - biggest.min.x, biggest.max.y - biggest.min.y, biggest.max.z - biggest.min.z))
    : tr("Der Ausbau hat noch keinen erreichbaren Stauraum.");
}

