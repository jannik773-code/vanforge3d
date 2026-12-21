import { Vector3 } from "three";
import type { VehicleGeometry } from "../vehicle/geometry";
import { analyzeStatic, motionIssues } from "./analysis";
import { numberLocale, tr } from "./i18n";
import type { GroupNode, LivingMode, PartNode, Project } from "./model";
import { applyMode, isActiveInMode } from "./modes";
import { generateModeAnimation } from "./modeAnimation";
import { findProduct } from "./products";
import { bedSurface, seatingGroup } from "./registration";
import { indexNodes, topLevelAncestor, worldMatrix } from "./transforms";
import { buildItems } from "./weight";

/**
 * Smart build generator: turns the owner's requirements into ranked, editable layout concepts.
 *
 * The engine is deterministic. Every candidate is a complete layout – a preset or a layout the composer
 * (examples/composer.ts) builds from kit furniture for the requirements – and everything the ranking uses is measured
 * on the candidate's real parts – covered storage volume,
 * bed size, headroom, free floor, weight, conversion steps, the dog's places, the cooler box. The requirements decide
 * which candidates are allowed (hard filters), how the criteria are weighted and which functional checks pass.
 * Three concepts with different bed systems are returned so the owner compares real alternatives, not three
 * variations of the same idea.
 */

export type BedSystem = "pullout" | "fold" | "infill" | "fixed" | "raised" | "rooftent" | "modular";
export type Criterion = "storage" | "sleep" | "dog" | "space" | "weight" | "simplicity" | "cost";

export const CRITERIA: readonly Criterion[] = ["storage", "sleep", "dog", "space", "weight", "simplicity", "cost"];
export const BED_SYSTEMS: readonly BedSystem[] = ["pullout", "fold", "infill", "fixed", "raised", "rooftent", "modular"];

export interface BuildRequirements {
  persons: 1 | 2;
  /** Height of the tallest sleeper in cm (bed length and sitting height derive from it). */
  sleeperHeightCm: number;
  dog: { enabled: boolean; name: string; /** lying length nose to tail base, cm */ lengthCm: number };
  /** Desired bed width in cm. */
  bedWidthCm: number;
  /** Preferred bed system; "any" lets the ranking decide. */
  bedSystem: BedSystem | "any";
  /** Cut-outs in the body (windows, roof vent) allowed. */
  bodyHoles: boolean;
  /** A roof tent is acceptable. */
  roofTent: boolean;
  budgetEur: number;
  /** Importance per criterion, 0 (ignore) to 5 (very important). */
  weights: Record<Criterion, number>;
}

/** Defaults from the owner's profile: two adults, Mika (long-haired collie), summer trips, storage and simple conversion first. */
export function defaultRequirements(): BuildRequirements {
  return {
    persons: 2,
    sleeperHeightCm: 178,
    dog: { enabled: true, name: "Mika", lengthCm: 80 },
    bedWidthCm: 135,
    bedSystem: "any",
    bodyHoles: true,
    roofTent: true,
    budgetEur: 4500,
    weights: { storage: 5, sleep: 4, dog: 4, space: 2, weight: 2, simplicity: 5, cost: 3 },
  };
}

/** Fills missing or invalid fields (e.g. from an older localStorage entry) with defaults. */
export function normalizeRequirements(raw: unknown): BuildRequirements {
  const d = defaultRequirements();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<BuildRequirements>;
  const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  const weights = { ...d.weights };
  for (const c of CRITERIA) weights[c] = Math.round(num(r.weights?.[c], 0, 5, d.weights[c]));
  return {
    persons: r.persons === 1 ? 1 : 2,
    sleeperHeightCm: num(r.sleeperHeightCm, 120, 210, d.sleeperHeightCm),
    dog: {
      enabled: typeof r.dog?.enabled === "boolean" ? r.dog.enabled : d.dog.enabled,
      name: typeof r.dog?.name === "string" && r.dog.name.trim() ? r.dog.name.trim().slice(0, 30) : d.dog.name,
      lengthCm: num(r.dog?.lengthCm, 30, 130, d.dog.lengthCm),
    },
    bedWidthCm: num(r.bedWidthCm, 60, 160, d.bedWidthCm),
    bedSystem: r.bedSystem === "any" || BED_SYSTEMS.includes(r.bedSystem as BedSystem) ? (r.bedSystem as BedSystem | "any") : d.bedSystem,
    bodyHoles: typeof r.bodyHoles === "boolean" ? r.bodyHoles : d.bodyHoles,
    roofTent: typeof r.roofTent === "boolean" ? r.roofTent : d.roofTent,
    budgetEur: num(r.budgetEur, 500, 20000, d.budgetEur),
    weights,
  };
}

/** A complete layout the generator may propose. */
export interface ConceptCandidate {
  id: string;
  label: string;
  short: string;
  bedSystem: BedSystem;
  /** Needs cut-outs in the body (windows, roof vent). */
  bodyHoles: boolean;
  roofTent: boolean;
  costEur: number;
  /** Composed from kit furniture by the layout composer (not a preset). */
  composed?: boolean;
  build: (mode: LivingMode) => Project;
}

export interface Rect {
  /** short and long side in mm */
  w: number;
  l: number;
  /** free height above the surface in mm */
  free: number;
}

export interface ConceptMetrics {
  /** Empty volume covered by furniture (drawers, lockers, under the bed), day mode, litres. */
  storageL: number;
  bed: { length: number; width: number; topZ: number } | null;
  /** Ceiling minus mattress top; null = the bed is outside the cargo area (roof tent). */
  headroomMm: number | null;
  /** Floor area with at least 900 mm free above it, day mode, m². */
  freeFloorM2: number;
  buildKg: number;
  costEur: number;
  /** Parts that move, appear or disappear for day → night. */
  conversionSteps: number;
  /** Panels to cut and assemble (build effort). */
  panelCount: number;
  dogDay: Rect | null;
  dogNight: Rect | null;
  /** Cooler box reachable: null = no cooler in the layout. */
  cooler: { day: boolean; night: boolean } | null;
  seating: boolean;
  /** Top view of the layout by day and night (for the concept cards). */
  plan: { day: PlanRect[]; night: PlanRect[] };
}

export type PlanKind = "wood" | "cushion" | "product" | "dog";

/** One part in the top view: world footprint in mm, top height, kind for the colour. Sorted bottom to top. */
export interface PlanRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  top: number;
  kind: PlanKind;
}

export type CheckState = "ok" | "warn" | "fail";

export interface FunctionCheck {
  id: string;
  title: string;
  state: CheckState;
  detail: string;
}

export interface Concept {
  candidate: ConceptCandidate;
  metrics: ConceptMetrics;
  /** 0–100 per criterion. */
  scores: Record<Criterion, number>;
  /** Weighted total minus penalties for failed checks, 0–100. */
  total: number;
  checks: FunctionCheck[];
}

export interface GeneratorResult {
  concepts: Concept[];
  /** Candidates left out by hard requirements, with the reason. */
  excluded: { id: string; label: string; reason: string }[];
  /** Number of candidates that were measured and ranked. */
  ranked: number;
}

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Linear map: `lo` → 0, `hi` → 100 (works for falling scales with lo > hi). */
const scale = (v: number, lo: number, hi: number) => Math.round(100 * clamp01((v - lo) / (hi - lo)));

/* ------------------------------------------------------------------------------------------------------------ */
/* Geometry helpers                                                                                             */
/* ------------------------------------------------------------------------------------------------------------ */

export interface WBox {
  node: PartNode;
  topId: string;
  min: Vector3;
  max: Vector3;
}

/** World AABBs of the parts active in `mode` (the project must already be in that mode). */
export function worldBoxes(p: Project, mode: LivingMode): WBox[] {
  const index = indexNodes(p.nodes);
  const out: WBox[] = [];
  const v = new Vector3();
  for (const n of p.nodes) {
    if (n.type !== "part" || !n.visible || n.fastenerId || !isActiveInMode(n, index, mode)) continue;
    const m = worldMatrix(n.id, index);
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const cx of [0, 1]) for (const cy of [0, 1]) for (const cz of [0, 1]) {
      v.set(cx * n.size.x, cy * n.size.y, cz * n.size.z).applyMatrix4(m);
      min.min(v);
      max.max(v);
    }
    out.push({ node: n, topId: topLevelAncestor(n.id, index), min, max });
  }
  return out;
}

export function inMode(project: Project, mode: LivingMode): Project {
  const p = structuredClone(project);
  applyMode(p, mode, true);
  return p;
}

/** Interior space the analysis looks at (finished floor to ceiling lining, wall lining to wall lining). */
export interface Interior {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export function interiorOf(geom: VehicleGeometry): Interior {
  const u = geom.usable;
  return { x0: -u.clearWidthMax / 2, x1: u.clearWidthMax / 2, y0: 0, y1: u.cargoLength, z0: u.finishedFloorZ, z1: geom.dims.H - u.ceilingBuildUp };
}

export const VOXEL = 40;
/** Covers up to this height above the floor count the whole space below them as storage. */
export const LOW_COVER = 720;
/** Groups whose underside is not storage: tables, ceiling, windows, the dog's places. */
export const NOT_A_COVER = /^(Tisch|Decke|Aufstellfenster|Fenster|Mika|Hund:|Hunde-Transportbox|Hundeplatz|Dachhaube)/;
export const isCushion = (n: PartNode) => /cushion|upholstery/.test(n.materialId) || /matratze|polster/i.test(n.name);

/**
 * Covered storage volume in litres and free floor area in m² (day mode), by voxelising the interior at 40 mm.
 * A voxel is storage when it is empty and the first part above it belongs to a furniture group whose lowest part is
 * at or below the voxel (drawer bodies, lockers, the space under a bed). Free floor = columns empty from the floor
 * up to 900 mm (thin mats lying on the floor do not count as obstacles).
 */
export function spaceAnalysis(dayProject: Project, geom: VehicleGeometry): { storageL: number; freeFloorM2: number } {
  const box = worldBoxes(dayProject, "day");
  const top = indexNodes(dayProject.nodes);
  const I = interiorOf(geom);
  const nx = Math.ceil((I.x1 - I.x0) / VOXEL);
  const ny = Math.ceil((I.y1 - I.y0) / VOXEL);
  const nz = Math.ceil((I.z1 - I.z0) / VOXEL);
  // occupancy: 0 = empty, -1 = vehicle, k > 0 = index + 1 of the owning top-level group (cover candidates)
  const occ = new Int32Array(nx * ny * nz);
  const owners: string[] = [];
  const ownerIdx = new Map<string, number>();
  const groupMinZ: number[] = [];
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const fill = (min: Vector3, max: Vector3, val: number) => {
    // every voxel the box touches (thin panels must not slip between voxel centres); 1 mm contact is ignored
    const lo = (v: number, o: number) => Math.max(0, Math.floor((v + 1 - o) / VOXEL));
    const hi = (v: number, o: number, n: number) => Math.min(n - 1, Math.ceil((v - 1 - o) / VOXEL) - 1);
    const i0 = lo(min.x, I.x0);
    const i1 = hi(max.x, I.x0, nx);
    const j0 = lo(min.y, I.y0);
    const j1 = hi(max.y, I.y0, ny);
    const k0 = lo(min.z, I.z0);
    const k1 = hi(max.z, I.z0, nz);
    for (let k = k0; k <= k1; k++)
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const a = at(i, j, k);
          if (!(val < 0 && (occ[a] ?? 0) > 0)) occ[a] = val;
        }
  };
  for (const s of geom.solids) {
    if (s.kind !== "wheelarch" || !s.collides) continue;
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    const v = new Vector3();
    for (const cx of [0, 1]) for (const cy of [0, 1]) for (const cz of [0, 1]) {
      v.set(cx * s.size.x, cy * s.size.y, cz * s.size.z).applyMatrix4(s.matrix);
      min.min(v);
      max.max(v);
    }
    fill(min, max, -1);
  }
  for (const b of box) {
    const name = top.get(b.topId)?.name ?? "";
    // Thin mats lying on the floor: obstacles for nothing (the dog lies there, people step over them)
    if (b.max.z - b.min.z <= 40 && b.min.z <= I.z0 + 20) continue;
    let idx = ownerIdx.get(b.topId);
    if (idx === undefined) {
      idx = owners.length;
      owners.push(b.topId);
      ownerIdx.set(b.topId, idx);
      groupMinZ.push(Infinity);
    }
    groupMinZ[idx] = Math.min(groupMinZ[idx] ?? Infinity, b.min.z);
    // A voxel shared by a cover and a non-cover part stays a cover (a lid under a seat cushion still closes the box)
    const cover = !NOT_A_COVER.test(name) && !/Tisch/.test(b.node.name) && !isCushion(b.node);
    fill(b.min, b.max, cover ? idx + 1 : -(idx + 2));
  }
  let storage = 0;
  let floorCols = 0;
  const free900 = Math.ceil(900 / VOXEL);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let cover = 0;
      let coverZ = 0;
      for (let k = nz - 1; k >= 0; k--) {
        const o = occ[at(i, j, k)] ?? 0;
        if (o !== 0) {
          cover = o;
          coverZ = I.z0 + k * VOXEL;
          continue;
        }
        // Inside the covering group, or under a low cover (bed, bench, raised bed up to 72 cm) whose supports
        // belong to another group; a shelf high up does not turn the air below it into storage
        if (cover > 0 && (I.z0 + (k + 0.5) * VOXEL >= (groupMinZ[cover - 1] ?? Infinity) || coverZ <= I.z0 + LOW_COVER)) storage++;
      }
      let clear = true;
      for (let k = 0; k < Math.min(nz, free900) && clear; k++) if (occ[at(i, j, k)] !== 0) clear = false;
      if (clear) floorCols++;
    }
  return { storageL: Math.round((storage * VOXEL ** 3) / 1e6), freeFloorM2: Math.round((floorCols * VOXEL * VOXEL) / 1e4) / 100 };
}

/** Parts below 900 mm (furniture, beds, the dog's places) as a top view; high lockers and the ceiling are left out. */
export function floorPlan(p: Project, mode: LivingMode): PlanRect[] {
  return worldBoxes(p, mode)
    .filter((b) => b.min.z < 900 && b.max.x - b.min.x > 5 && b.max.y - b.min.y > 5)
    .map((b) => ({
      x0: Math.round(b.min.x),
      y0: Math.round(b.min.y),
      x1: Math.round(b.max.x),
      y1: Math.round(b.max.y),
      top: Math.round(b.max.z),
      kind: (DOG_DAY.test(b.node.name) || DOG_NIGHT.test(b.node.name) ? "dog" : isCushion(b.node) ? "cushion" : b.node.productId ? "product" : "wood") as PlanKind,
    }))
    .sort((a, b) => a.top - b.top);
}

/** Footprint of the parts matching `re` in `mode` and the free height above them. */
export function placeRect(p: Project, mode: LivingMode, re: RegExp, ceilingZ: number): Rect | null {
  const all = worldBoxes(p, mode);
  const mats = all.filter((b) => re.test(b.node.name));
  const first = mats[0];
  if (!first) return null;
  const min = mats.reduce((a, b) => a.min(b.min), first.min.clone());
  const max = mats.reduce((a, b) => a.max(b.max), first.max.clone());
  let roof = ceilingZ;
  for (const b of all) {
    if (mats.includes(b) || b.min.z < max.z - 1) continue;
    if (b.max.x <= min.x + 1 || b.min.x >= max.x - 1 || b.max.y <= min.y + 1 || b.min.y >= max.y - 1) continue;
    roof = Math.min(roof, b.min.z);
  }
  const a = max.x - min.x;
  const c = max.y - min.y;
  return { w: Math.min(a, c), l: Math.max(a, c), free: Math.round(roof - max.z) };
}

export function coolerReach(p: Project, mode: LivingMode, ceilingZ: number): boolean | null {
  const index = indexNodes(p.nodes);
  const cool = p.nodes.find((n): n is PartNode => n.type === "part" && findProduct(n.productId)?.kind === "fridge" && isActiveInMode(n, index, mode));
  if (!cool) return null;
  const parent = cool.parentId ? (index.get(cool.parentId) as GroupNode | undefined) : undefined;
  // On a pull-out: its whole path is covered by the motion check
  if (parent?.joint?.type === "prismatic") return true;
  const r = placeRect(p, mode, new RegExp(`^${cool.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), ceilingZ);
  return !!r && r.free >= 350;
}

export const DOG_DAY = /^(Mika-Platz|Hundeplatz) Tag|^Hundematte/;
export const DOG_NIGHT = /^(Mika-Platz|Hundeplatz) Nacht/;

/** Measures a candidate layout. */
export function measureConcept(c: ConceptCandidate, geom: VehicleGeometry): ConceptMetrics {
  const day = c.build("day");
  const night = inMode(day, "night");
  const ceilingZ = interiorOf(geom).z1;
  const space = spaceAnalysis(day, geom);
  // The dog's bed is upholstered too: keep it out of the people's sleeping area
  const bed = bedSurface({ ...day, nodes: day.nodes.filter((n) => !(n.type === "part" && (DOG_DAY.test(n.name) || DOG_NIGHT.test(n.name)))) });
  const anim = day.modeAnimation ?? generateModeAnimation(day);
  const coolDay = coolerReach(day, "day", ceilingZ);
  const coolNight = coolerReach(night, "night", ceilingZ);
  return {
    storageL: space.storageL,
    bed,
    headroomMm: bed && bed.topZ < ceilingZ ? Math.round(ceilingZ - bed.topZ) : null,
    freeFloorM2: space.freeFloorM2,
    buildKg: Math.round(buildItems(day).reduce((s, i) => s + i.kg, 0)),
    costEur: c.costEur,
    conversionSteps: anim.dayToNight.length,
    panelCount: day.nodes.filter((n) => n.type === "part" && n.category === "panel" && !n.productId && !n.fastenerId).length,
    dogDay: placeRect(day, "day", DOG_DAY, ceilingZ),
    dogNight: placeRect(night, "night", DOG_NIGHT, ceilingZ),
    cooler: coolDay === null && coolNight === null ? null : { day: !!coolDay, night: !!coolNight },
    seating: !!seatingGroup(day),
    plan: { day: floorPlan(day, "day"), night: floorPlan(night, "night") },
  };
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Scoring                                                                                                      */
/* ------------------------------------------------------------------------------------------------------------ */

/** Sitting height (seat to crown) ≈ 52 % of body height. */
export const sittingHeightMm = (heightCm: number) => Math.round(heightCm * 10 * 0.52);

/** How well a place fits a dog of lying length L: 1 = stretched out, 0.6 = curled up, 0 = too small or too low. */
export function dogFit(r: Rect | null, lengthCm: number, minFree: number): number {
  if (!r || r.free < minFree) return 0;
  const L = lengthCm * 10;
  if (r.l >= L && r.w >= L * 0.5) return 1;
  if (r.l * r.w >= 0.5 * L * L && r.w >= L * 0.55) return 0.6;
  return 0;
}

export function scoreConcept(m: ConceptMetrics, req: BuildRequirements): Record<Criterion, number> {
  const bedLen = req.sleeperHeightCm * 10 + 100;
  const wish = req.bedWidthCm * 10;
  const sit = sittingHeightMm(req.sleeperHeightCm);
  const sleep = m.bed
    ? 0.4 * clamp01(m.bed.length / bedLen) ** 2 + 0.35 * clamp01(m.bed.width / wish) ** 2 + 0.25 * (m.headroomMm === null ? 0.8 : clamp01((m.headroomMm - 450) / (sit - 450)))
    : 0;
  const dog = req.dog.enabled ? 0.5 * dogFit(m.dogDay, req.dog.lengthCm, 600) + 0.5 * dogFit(m.dogNight, req.dog.lengthCm, 450) : 1;
  return {
    storage: scale(m.storageL, 100, 550),
    sleep: Math.round(100 * sleep),
    dog: Math.round(100 * dog),
    space: scale(m.freeFloorM2, 0.2, 1.4),
    weight: scale(m.buildKg, 330, 130),
    simplicity: Math.round(0.6 * scale(m.conversionSteps, 18, 2) + 0.4 * scale(m.panelCount, 320, 80)),
    cost: scale(m.costEur, req.budgetEur * 1.3, req.budgetEur * 0.8),
  };
}

export function weightedTotal(scores: Record<Criterion, number>, req: BuildRequirements): number {
  let sum = 0;
  let w = 0;
  for (const c of CRITERIA) {
    const wc = c === "dog" && !req.dog.enabled ? 0 : req.weights[c];
    sum += wc * scores[c];
    w += wc;
  }
  return w > 0 ? Math.round(sum / w) : 0;
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Functional checks                                                                                            */
/* ------------------------------------------------------------------------------------------------------------ */

/** Checks from the metrics alone (cheap). */
export function metricChecks(m: ConceptMetrics, req: BuildRequirements): FunctionCheck[] {
  const out: FunctionCheck[] = [];
  const bedLen = req.sleeperHeightCm * 10 + 100;
  const wish = req.bedWidthCm * 10;
  const sit = sittingHeightMm(req.sleeperHeightCm);
  if (!m.bed) out.push({ id: "bed", title: tr("Liegefläche"), state: "fail", detail: tr("Keine Liegefläche im Nachtmodus gefunden.") });
  else {
    out.push({
      id: "bedLength",
      title: tr("Bettlänge"),
      state: m.bed.length >= bedLen ? "ok" : m.bed.length >= bedLen - 100 ? "warn" : "fail",
      detail: tr("{0} cm Liegelänge, nötig {1} cm (Körpergröße + 10 cm).", fmt(m.bed.length / 10), fmt(bedLen / 10)),
    });
    out.push({
      id: "bedWidth",
      title: tr("Bettbreite"),
      state: m.bed.width >= wish ? "ok" : m.bed.width >= wish * 0.9 ? "warn" : "fail",
      detail: tr("{0} cm breit, gewünscht {1} cm.", fmt(m.bed.width / 10), fmt(wish / 10)),
    });
    const head = m.headroomMm;
    out.push(
      head === null
        ? { id: "sitUpright", title: tr("Aufrecht im Bett sitzen"), state: "ok", detail: tr("Bett im Dachzelt: Sitzhöhe laut Zelthersteller.") }
        : {
            id: "sitUpright",
            title: tr("Aufrecht im Bett sitzen"),
            // The Proace City is 1.25 m high inside: nobody sits fully upright on a bed at seat height
            state: head >= sit ? "ok" : head >= sit - 300 ? "warn" : "fail",
            detail: tr("{0} cm über der Matratze, Sitzhöhe bei {1} cm Körpergröße ca. {2} cm.", fmt(head / 10), fmt(req.sleeperHeightCm), fmt(sit / 10)),
          },
    );
  }
  if (req.dog.enabled) {
    const name = req.dog.name;
    const day = dogFit(m.dogDay, req.dog.lengthCm, 600);
    const night = dogFit(m.dogNight, req.dog.lengthCm, 450);
    const size = (r: Rect | null) => (r ? tr("{0} × {1} cm, {2} cm frei darüber", fmt(r.l / 10), fmt(r.w / 10), fmt(r.free / 10)) : tr("kein ausgewiesener Platz"));
    out.push({ id: "dogDay", title: tr("{0} tagsüber", name), state: day === 1 ? "ok" : day > 0 ? "warn" : "fail", detail: size(m.dogDay) + (day === 0.6 ? tr(" – reicht eingerollt") : "") });
    out.push({ id: "dogNight", title: tr("{0} nachts", name), state: night === 1 ? "ok" : night > 0 ? "warn" : "fail", detail: size(m.dogNight) + (night === 0.6 ? tr(" – reicht eingerollt") : "") });
  }
  out.push(
    m.cooler
      ? {
          id: "cooler",
          title: tr("Kühlbox erreichbar"),
          state: m.cooler.day && m.cooler.night ? "ok" : m.cooler.day || m.cooler.night ? "warn" : "fail",
          detail: m.cooler.day && m.cooler.night ? tr("Tag und Nacht (Deckel frei oder auf Auszug).") : tr("Nur {0} erreichbar.", m.cooler.day ? tr("tagsüber") : tr("nachts")),
        }
      : { id: "cooler", title: tr("Kühlbox erreichbar"), state: "warn", detail: tr("Keine Kühlbox im Ausbau.") },
  );
  out.push({ id: "seating", title: tr("Sitzgruppe mit Tisch (Wohnmobil)"), state: m.seating ? "ok" : "fail", detail: m.seating ? tr("Polster und Tisch passen zueinander.") : tr("Keine Sitzgruppe mit Tisch gefunden.") });
  out.push({
    id: "budget",
    title: tr("Budget"),
    state: m.costEur <= req.budgetEur ? "ok" : m.costEur <= req.budgetEur * 1.1 ? "warn" : "fail",
    detail: tr("ca. {0} € bei {1} € Budget.", fmt(m.costEur), fmt(req.budgetEur)),
  });
  return out;
}

/** Collision and motion checks in both modes (expensive; run for the shortlisted concepts only). */
export function geometryChecks(c: ConceptCandidate, geom: VehicleGeometry): FunctionCheck[] {
  let overlaps = 0;
  let openings = 0;
  const blocked: string[] = [];
  for (const mode of ["day", "night"] as const) {
    const p = c.build(mode);
    const issues = analyzeStatic(p, geom).filter((i) => i.severity === "error");
    openings += issues.filter((i) => i.kind === "opening").length;
    overlaps += issues.filter((i) => i.kind !== "opening").length;
    for (const r of motionIssues(p, geom).results) if (r.blocked && !blocked.includes(r.jointName)) blocked.push(r.jointName);
  }
  return [
    { id: "collision", title: tr("Keine Kollisionen"), state: overlaps ? "fail" : "ok", detail: overlaps ? tr("{0} Überschneidungen (Tag + Nacht).", overlaps) : tr("Tag und Nacht ohne Überschneidung.") },
    {
      id: "motion",
      title: tr("Bett und Auszüge voll beweglich"),
      state: blocked.length ? "fail" : "ok",
      detail: blocked.length ? tr("Blockiert: {0}", blocked.map((b) => tr(b)).join(", ")) : tr("Auf dem ganzen Weg geprüft, nicht nur in der Endlage."),
    },
    { id: "doors", title: tr("Türen frei"), state: openings ? "fail" : "ok", detail: openings ? tr("{0} Teile in Tür-Freiräumen.", openings) : tr("Schiebetür und Hecktüren bleiben frei.") },
  ];
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Generator                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------ */

const PENALTY: Record<CheckState, number> = { ok: 0, warn: 2, fail: 10 };
/** Concepts more than 20 % over budget are not proposed. */
const BUDGET_LIMIT = 1.2;

function exclusionReason(c: ConceptCandidate, req: BuildRequirements): string | null {
  if (!req.bodyHoles && c.bodyHoles) return tr("braucht Ausschnitte im Blech (Fenster/Dachhaube)");
  if (!req.roofTent && c.roofTent) return tr("braucht ein Dachzelt");
  if (c.costEur > req.budgetEur * BUDGET_LIMIT) return tr("ca. {0} € – mehr als 20 % über dem Budget", fmt(c.costEur));
  return null;
}

/** Applies the check penalties to the weighted total. */
export function finalTotal(scores: Record<Criterion, number>, checks: FunctionCheck[], req: BuildRequirements): number {
  const pen = checks.reduce((s, ch) => s + PENALTY[ch.state], 0);
  return Math.max(0, weightedTotal(scores, req) - pen);
}

export interface GenerateOptions {
  count?: number;
  /** Metrics cache by candidate id (measuring is the slow part; metrics do not depend on the requirements). */
  cache?: Map<string, ConceptMetrics>;
  /** Run collision/motion checks for the shortlisted concepts (default true). */
  geometryChecks?: boolean;
}

/**
 * Ranks the candidates against the requirements and returns `count` concepts with different bed systems.
 * With a preferred bed system, the best matching concept comes first; the others are alternatives.
 */
export function generateConcepts(req: BuildRequirements, candidates: readonly ConceptCandidate[], geom: VehicleGeometry, opts: GenerateOptions = {}): GeneratorResult {
  const count = opts.count ?? 3;
  const excluded: GeneratorResult["excluded"] = [];
  const ranked: Concept[] = [];
  for (const c of candidates) {
    const reason = exclusionReason(c, req);
    if (reason) {
      excluded.push({ id: c.id, label: c.label, reason });
      continue;
    }
    let m = opts.cache?.get(c.id);
    if (!m) {
      m = measureConcept(c, geom);
      opts.cache?.set(c.id, m);
    }
    const scores = scoreConcept(m, req);
    const checks = metricChecks(m, req);
    ranked.push({ candidate: c, metrics: m, scores, checks, total: finalTotal(scores, checks, req) });
  }
  ranked.sort((a, b) => b.total - a.total || a.candidate.costEur - b.candidate.costEur);

  const picked: Concept[] = [];
  const pick = (pool: Concept[], distinct: boolean) => {
    for (const c of pool) {
      if (picked.length >= count) return;
      if (picked.includes(c)) continue;
      if (distinct && picked.some((p) => p.candidate.bedSystem === c.candidate.bedSystem)) continue;
      picked.push(c);
    }
  };
  if (req.bedSystem !== "any") pick(ranked.filter((c) => c.candidate.bedSystem === req.bedSystem).slice(0, 1), false);
  pick(ranked, true);
  pick(ranked, false);

  if (opts.geometryChecks !== false)
    for (const c of picked) {
      c.checks = [...geometryChecks(c.candidate, geom), ...c.checks];
      c.total = finalTotal(c.scores, c.checks, req);
    }
  return { concepts: picked, excluded, ranked: ranked.length };
}
