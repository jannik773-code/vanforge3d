import { Vector3 } from "three";
import type { VehicleGeometry } from "../vehicle/geometry";
import { motionIssues } from "./analysis";
import { interiorOf, isCushion, LOW_COVER, NOT_A_COVER, VOXEL, worldBoxes, type Interior } from "./buildGenerator";
import { numberLocale, tr } from "./i18n";
import type { GroupNode, LivingMode, Project, Vec3 } from "./model";
import { applyMode, hasLivingModes } from "./modes";
import { clampJointValue, indexNodes } from "./transforms";

/**
 * Storage analysis: where is the storage space of a build, how well can it be reached, and which cavities are wasted.
 *
 * The interior is voxelised at 40 mm (same grid and the same "covered" rule as the build generator's storage metric).
 * Every empty voxel then falls into one of three groups:
 * - storage: covered by a furniture group (drawers, lockers, the space under a bed or bench);
 * - open space: part of a free region at least 28 cm wide in its layer (aisle, headroom, the air above worktops),
 *   or a door clearance zone;
 * - pockets: everything else (gaps between furniture and wall, the space beside a wheel arch, narrow slots).
 *
 * Storage voxels are reachable when a path through the storage space leads from an access to them: a drawer or pull-out
 * (a prismatic joint whose motion is free in that mode), an open side towards open space, a flap (revolute joint), or a
 * lid you lift from above (a thin board, by day also with a seat cushion on it). Storage deeper than 60 cm behind its
 * access, or without any access, is "optimizable". Pockets of at least 4 litres that are at least 12 cm thick are
 * "wasted". The analysis runs for day and night, so storage that the bed blocks at night shows up.
 */

/** 0 = nothing to show, 1 = good storage, 2 = optimizable storage, 3 = wasted pocket. */
export type HeatClass = 0 | 1 | 2 | 3;
export type Access = "drawer" | "open" | "flap" | "top" | "none";
export type CavityKind = "wheelarch" | "low" | "high" | "tall" | "box";
export type HintKind = "wasted" | "closed" | "deep" | "night" | "blocked";

/** Arm's reach into a box or behind its access opening. */
export const REACH_MM = 600;
/** Free regions narrower than this (in voxels: 280 mm) are pockets, not open space. */
const OPEN_W = 7;
const MIN_CAVITY_L = 4;
/** Ignore compartments smaller than this (slots between panels). */
const MIN_COMPARTMENT_L = 2;
const MAX_BINS = 12;
const MIN_BIN_L = 3;

export interface Box3mm {
  min: Vec3;
  max: Vec3;
}

/** A box-shaped part of a compartment that items can be packed into. */
export interface StorageBin extends Box3mm {
  id: string;
  compartmentId: string;
  access: Access;
  /** Distance from the access to the nearest voxel of the bin, mm. */
  reachMm: number;
  /** Most of the bin is reachable at night. */
  nightOk: boolean;
}

export interface Compartment extends Box3mm {
  id: string;
  /** Name of the furniture group that covers it (German node name, display with tr()). */
  owner: string;
  location: string;
  access: Access;
  litres: number;
  /** Reachable within arm's reach of an access. */
  reachableL: number;
  /** Reachable, but deeper than arm's reach. */
  deepL: number;
  /** No access at all. */
  closedL: number;
  /** Reachable within arm's reach in the night layout (same voxels). */
  nightL: number;
  bins: StorageBin[];
}

export interface Cavity extends Box3mm {
  id: string;
  litres: number;
  kind: CavityKind;
  location: string;
}

export interface StorageHint extends Box3mm {
  id: string;
  kind: HintKind;
  litres: number;
  title: string;
  text: string;
}

export interface ModeScan {
  mode: LivingMode;
  /** Class per voxel, index (k * ny + j) * nx + i. */
  heat: Uint8Array;
  storageL: number;
  goodL: number;
  optimizableL: number;
  wastedL: number;
  /** Drawers and pull-outs whose path is blocked in this mode (node names). */
  blocked: string[];
}

export interface StorageAnalysis {
  grid: { interior: Interior; voxel: number; nx: number; ny: number; nz: number };
  day: ModeScan;
  /** Same as day when the build has no day/night layouts. */
  night: ModeScan;
  /** Compartments of the day layout; nightL and the bins' nightOk come from the night scan. */
  compartments: Compartment[];
  /** Wasted pockets of the day layout. */
  cavities: Cavity[];
  hints: StorageHint[];
  /** Day layout; nightReachableL = the day compartments' storage that is still within reach at night. */
  totals: { storageL: number; goodL: number; optimizableL: number; wastedL: number; nightReachableL: number };
}

export interface StorageOptions {
  /** Check drawer and pull-out paths (motion check, the slow part). Default true. */
  motion?: boolean;
}

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const litresOf = (voxels: number) => (voxels * VOXEL ** 3) / 1e6;
const roundL = (l: number) => Math.round(l);

export const ACCESS_LABEL: Record<Access, string> = {
  drawer: tr("Schublade/Auszug"),
  open: tr("offen zugänglich"),
  flap: tr("Klappe"),
  top: tr("von oben (Deckel/Polster anheben)"),
  none: tr("kein Zugang"),
};

/** Copy of the project in `mode` with every joint that has no day/night value closed (drawers, flaps). */
function prepared(project: Project, mode: LivingMode): Project {
  const p = structuredClone(project);
  applyMode(p, mode, true);
  for (const n of p.nodes) if (n.type === "group" && n.joint && !n.joint.modes) n.joint.value = clampJointValue(n.joint, 0);
  return p;
}

/** Position in the cargo area in words: "hinten links", "oben, vorne Mitte" … */
export function locationLabel(b: Box3mm, geom: VehicleGeometry): string {
  const I = interiorOf(geom);
  const cx = (b.min.x + b.max.x) / 2;
  const cy = (b.min.y + b.max.y) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  const w = I.x1 - I.x0;
  const side = cx < -w / 6 ? "links" : cx > w / 6 ? "rechts" : "Mitte";
  const len = I.y1 - I.y0;
  const along = cy < I.y0 + len / 3 ? "hinten" : cy > I.y0 + (2 * len) / 3 ? "vorne" : "Mitte";
  const key = along === "Mitte" && side === "Mitte" ? "Mitte" : along === "Mitte" ? `Mitte ${side}` : `${along} ${side}`;
  const base = LOCATION[key] ?? key;
  return cz > I.z0 + 850 ? tr("oben, {0}", base) : base;
}

const LOCATION: Record<string, string> = {
  "hinten links": tr("hinten links"),
  "hinten rechts": tr("hinten rechts"),
  "hinten Mitte": tr("hinten Mitte"),
  "Mitte links": tr("Mitte links"),
  "Mitte rechts": tr("Mitte rechts"),
  Mitte: tr("Mitte"),
  "vorne links": tr("vorne links"),
  "vorne rechts": tr("vorne rechts"),
  "vorne Mitte": tr("vorne Mitte"),
};

interface Scan {
  mode: LivingMode;
  nx: number;
  ny: number;
  nz: number;
  I: Interior;
  /** 1 = storage, 2 = open space, 3 = pocket, 0 = occupied */
  space: Uint8Array;
  /** Access distance in voxels for storage voxels, -1 = unreachable. */
  dist: Int32Array;
  access: Uint8Array;
  /** Owner (furniture group index + 1) of the cover above a storage voxel. */
  owner: Int32Array;
  ownerNames: string[];
  blocked: string[];
  /** Axis-aligned boxes of furniture and vehicle parts (to measure bins exactly, not in whole voxels) */
  obstacles: Box3mm[];
}

const NB = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

const ACCESS_CODES: Access[] = ["none", "drawer", "open", "flap", "top"];
/** Parts that open without a modelled joint (push-lock flaps, lift-up lids, gas-strut bed boards). */
const LID = /^(Klappe|Deckel|Tür|Fronttür)\b|Klappe zu/;
/** Boards that lie loose or are hinged on top of a box: seat and bed boards, lids, slatted frames, infill boards. */
const LIFT = /Deckel|Klappe|Bettplatte|Liegefläche|Sitzfläche|Sitzplatte|Sitzbrett|Lattenrost|Einlegeplatte|Auflage/i;

function scan(project: Project, geom: VehicleGeometry, mode: LivingMode, opts: StorageOptions): Scan {
  const p = prepared(project, mode);
  const index = indexNodes(p.nodes);
  const I = interiorOf(geom);
  const V = VOXEL;
  const nx = Math.ceil((I.x1 - I.x0) / V);
  const ny = Math.ceil((I.y1 - I.y0) / V);
  const nz = Math.ceil((I.z1 - I.z0) / V);
  const N = nx * ny * nz;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const cx = (i: number) => I.x0 + (i + 0.5) * V;
  const cy = (j: number) => I.y0 + (j + 0.5) * V;
  const cz = (k: number) => I.z0 + (k + 0.5) * V;

  /** 0 empty, 1 vehicle, 2 hard cover, 3 hard non-cover, 4 cushion */
  const occ = new Uint8Array(N);
  const furnOwner = new Int32Array(N);
  const door = new Uint8Array(N);
  /** Voxels of lids, flaps and doors without a joint: 1 = lying (opened from above), 2 = standing */
  const lid = new Uint8Array(N);
  /** Voxels of boards you lift to reach the space below (lids, bed and seat boards) */
  const lift = new Uint8Array(N);

  // Index range of every voxel an AABB touches (1 mm contact ignored), as in the generator's storage metric
  const range = (min: Vec3, max: Vec3) => {
    const lo = (v: number, o: number) => Math.max(0, Math.floor((v + 1 - o) / V));
    const hi = (v: number, o: number, n: number) => Math.min(n - 1, Math.ceil((v - 1 - o) / V) - 1);
    return { i0: lo(min.x, I.x0), i1: hi(max.x, I.x0, nx), j0: lo(min.y, I.y0), j1: hi(max.y, I.y0, ny), k0: lo(min.z, I.z0), k1: hi(max.z, I.z0, nz) };
  };

  const obstacles: Box3mm[] = [];
  // Vehicle: wheel arches, pillars, linings, the sloped roof edges (and everything outside them), door clearance zones
  const v = new Vector3();
  for (const s of geom.solids) {
    if (s.kind === "seat") continue;
    const inv = s.matrix.clone().invert();
    const e = s.matrix.elements;
    const axisAligned = Math.abs(e[0]! - 1) < 1e-9 && Math.abs(e[5]! - 1) < 1e-9 && Math.abs(e[10]! - 1) < 1e-9;
    if (s.kind === "opening") {
      const min = new Vector3().setFromMatrixPosition(s.matrix);
      const r = range(min, min.clone().add(new Vector3(s.size.x, s.size.y, s.size.z)));
      for (let k = r.k0; k <= r.k1; k++) for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) door[at(i, j, k)] = 1;
      continue;
    }
    if (!s.collides) continue;
    if (axisAligned) {
      const min = new Vector3().setFromMatrixPosition(s.matrix);
      const max = min.clone().add(new Vector3(s.size.x, s.size.y, s.size.z));
      obstacles.push({ min, max });
      const r = range(min, max);
      for (let k = r.k0; k <= r.k1; k++) for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) occ[at(i, j, k)] = 1;
      continue;
    }
    // Rotated solid (roof edge taper): voxel centres inside it; for the body shell also everything beyond its inner face
    const beyond = s.kind === "body";
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          v.set(cx(i), cy(j), cz(k)).applyMatrix4(inv);
          const inside = v.x >= 0 && v.x <= s.size.x && v.y >= 0 && v.y <= s.size.y && v.z >= 0 && v.z <= s.size.z;
          if (inside || (beyond && v.x > 0 && v.z >= 0)) occ[at(i, j, k)] = 1;
        }
  }

  // Furniture
  const boxes = worldBoxes(p, mode);
  const ownerIdx = new Map<string, number>();
  const ownerNames: string[] = [];
  const groupMinZ: number[] = [];
  const RANK = [0, 0, 3, 2, 1]; // cover wins over non-cover, non-cover over cushion; the vehicle never overwrites furniture
  for (const b of boxes) {
    obstacles.push({ min: b.min, max: b.max });
    const name = index.get(b.topId)?.name ?? "";
    let idx = ownerIdx.get(b.topId);
    if (idx === undefined) {
      idx = ownerNames.length;
      ownerIdx.set(b.topId, idx);
      ownerNames.push(name);
      groupMinZ.push(Infinity);
    }
    groupMinZ[idx] = Math.min(groupMinZ[idx]!, b.min.z);
    const soft = isCushion(b.node);
    const cover = !soft && !NOT_A_COVER.test(name) && !/Tisch/.test(b.node.name);
    // Mats lying on the floor (the dog's mat) are no obstacle; a box's bottom panel is
    if (!cover && b.max.z - b.min.z <= 40 && b.min.z <= I.z0 + 20) continue;
    const val = soft ? 4 : cover ? 2 : 3;
    const r = range(b.min, b.max);
    const liftable = LIFT.test(b.node.name);
    const lidKind = LID.test(b.node.name) ? (b.max.z - b.min.z <= Math.min(b.max.x - b.min.x, b.max.y - b.min.y) ? 1 : 2) : 0;
    for (let k = r.k0; k <= r.k1; k++)
      for (let j = r.j0; j <= r.j1; j++)
        for (let i = r.i0; i <= r.i1; i++) {
          const a = at(i, j, k);
          const cur = occ[a]!;
          if (cur === 0 || cur === 1 || RANK[val]! > RANK[cur]!) {
            occ[a] = val;
            furnOwner[a] = idx + 1;
          }
          if (lidKind) lid[a] = lidKind;
          if (liftable) lift[a] = 1;
        }
  }

  // 1. Storage: empty and covered (same rule as the generator's storage metric)
  const space = new Uint8Array(N);
  const owner = new Int32Array(N);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let above = 0;
      let aboveOwner = 0;
      let aboveZ = 0;
      for (let k = nz - 1; k >= 0; k--) {
        const a = at(i, j, k);
        const o = occ[a]!;
        if (o !== 0) {
          above = o;
          aboveOwner = furnOwner[a]!;
          aboveZ = I.z0 + k * V;
          continue;
        }
        if (above === 2 && (cz(k) >= groupMinZ[aboveOwner - 1]! || aboveZ <= I.z0 + LOW_COVER)) {
          space[a] = 1;
          owner[a] = aboveOwner;
        }
      }
    }

  // 2. Open space: per layer, the free cells that a 280 × 280 mm window fits around (morphological opening)
  const W = OPEN_W;
  const free = new Uint8Array(nx * ny);
  const pre = new Int32Array((nx + 1) * (ny + 1));
  const core = new Uint8Array(nx * ny);
  const preC = new Int32Array((nx + 1) * (ny + 1));
  const P = (arr: Int32Array, i: number, j: number) => arr[j * (nx + 1) + i]!;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) free[j * nx + i] = occ[at(i, j, k)] === 0 && space[at(i, j, k)] === 0 ? 1 : 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) pre[(j + 1) * (nx + 1) + i + 1] = free[j * nx + i]! + P(pre, i, j + 1) + P(pre, i + 1, j) - P(pre, i, j);
    core.fill(0);
    for (let j = 0; j + W <= ny; j++)
      for (let i = 0; i + W <= nx; i++) if (P(pre, i + W, j + W) - P(pre, i, j + W) - P(pre, i + W, j) + P(pre, i, j) === W * W) core[j * nx + i] = 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) preC[(j + 1) * (nx + 1) + i + 1] = core[j * nx + i]! + P(preC, i, j + 1) + P(preC, i + 1, j) - P(preC, i, j);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        if (!free[j * nx + i]) continue;
        const i0 = Math.max(0, i - W + 1);
        const j0 = Math.max(0, j - W + 1);
        const covered = P(preC, i + 1, j + 1) - P(preC, i0, j + 1) - P(preC, i + 1, j0) + P(preC, i0, j0) > 0;
        const a = at(i, j, k);
        space[a] = covered || door[a] ? 2 : 3;
      }
  }

  // Pockets that touch a door clearance zone or the rear opening belong to the entrance (where you stand to load)
  const rear = geom.solids.find((x) => x.kind === "opening" && x.matrix.elements[13]! + x.size.y <= 1);
  const rearX0 = rear ? rear.matrix.elements[12]! : 0;
  const rearX1 = rear ? rearX0 + rear.size.x : 0;
  const rearZ1 = rear ? rear.matrix.elements[14]! + rear.size.z : 0;
  {
    const stack: number[] = [];
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const a = at(i, j, k);
          if (space[a] !== 3) continue;
          const atRear = rear && j === 0 && cx(i) > rearX0 && cx(i) < rearX1 && cz(k) < rearZ1;
          const nearDoor = (i > 0 && door[a - 1]) || (i < nx - 1 && door[a + 1]) || (j > 0 && door[a - nx]) || (j < ny - 1 && door[a + nx]);
          if (atRear || nearDoor) {
            space[a] = 2;
            stack.push(a);
          }
        }
    while (stack.length) {
      const a = stack.pop()!;
      const i = a % nx;
      const j = Math.floor(a / nx) % ny;
      const k = Math.floor(a / (nx * ny));
      for (const [di, dj, dk] of NB) {
        const ii = i + di;
        const jj = j + dj;
        const kk = k + dk;
        if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue;
        const b = at(ii, jj, kk);
        if (space[b] === 3) {
          space[b] = 2;
          stack.push(b);
        }
      }
    }
  }

  // 3. Access: drawers and flaps (joints), open sides, lids
  const dist = new Int32Array(N).fill(-1);
  const access = new Uint8Array(N);
  const queue: number[] = [];
  const seed = (a: number, code: number) => {
    if (space[a] !== 1 || dist[a]! >= 0) return;
    dist[a] = 0;
    access[a] = code;
    queue.push(a);
  };
  const blocked: string[] = [];
  const blockedIds = new Set<string>();
  const joints = p.nodes.filter((n): n is GroupNode => n.type === "group" && !!n.joint && !n.joint.modes);
  if (opts.motion !== false && joints.length) {
    for (const r of motionIssues(p, geom).results)
      if (r.blocked && joints.some((j) => j.id === r.jointId)) {
        blockedIds.add(r.jointId);
        blocked.push(r.jointName);
      }
  }
  for (const g of joints) {
    if (blockedIds.has(g.id)) continue;
    // Parts below the joint (nearest jointed ancestor = g)
    const mine = boxes.filter((b) => {
      let id: string | null = b.node.parentId;
      while (id) {
        const n = index.get(id);
        if (!n) return false;
        if (n.type === "group" && n.joint) return n.id === g.id;
        id = n.parentId;
      }
      return false;
    });
    if (!mine.length) continue;
    const min = mine.reduce((m, b) => m.min(b.min), mine[0]!.min.clone());
    const max = mine.reduce((m, b) => m.max(b.max), mine[0]!.max.clone());
    const prismatic = g.joint!.type === "prismatic";
    if (!prismatic) {
      min.subScalar(V);
      max.addScalar(V);
    }
    const r = range(min, max);
    for (let k = r.k0; k <= r.k1; k++) for (let j = r.j0; j <= r.j1; j++) for (let i = r.i0; i <= r.i1; i++) seed(at(i, j, k), prismatic ? 1 : 3);
  }
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = at(i, j, k);
        if (space[a] !== 1) continue;
        for (const [di, dj, dk] of NB) {
          const ii = i + di;
          const jj = j + dj;
          const kk = k + dk;
          if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue;
          if (space[at(ii, jj, kk)] === 2) {
            seed(a, 2);
            break;
          }
        }
      }
  // Lids: the top storage voxel of a column below a liftable board (at most two voxels; by day also cushions) with air above
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      for (let k = 0; k < nz - 1; k++) {
        const a = at(i, j, k);
        if (space[a] !== 1 || space[at(i, j, k + 1)] === 1) continue;
        let hard = 0;
        let soft = 0;
        let liftable = false;
        let kk = k + 1;
        let ok = false;
        for (; kk < nz; kk++) {
          const o = occ[at(i, j, kk)]!;
          if (o === 0) {
            ok = space[at(i, j, kk)] !== 1;
            break;
          }
          if (o === 1) break;
          if (o === 4) soft++;
          else {
            hard++;
            if (lift[at(i, j, kk)]) liftable = true;
          }
        }
        if (ok && liftable && hard <= 2 && (mode === "day" || soft === 0)) seed(a, 4);
      }
  // Flaps and lids without a joint: storage next to a lid that has air in front of it (above it, if lying)
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const a = at(i, j, k);
        const l = lid[a]!;
        if (!l) continue;
        const air = (b: number) => space[b] === 2 || space[b] === 3;
        const free = l === 1 ? k < nz - 1 && air(at(i, j, k + 1)) : NB.some(([di, dj, dk]) => dk === 0 && i + di >= 0 && i + di < nx && j + dj >= 0 && j + dj < ny && air(at(i + di, j + dj, k)));
        if (!free) continue;
        for (const [di, dj, dk] of NB) {
          const ii = i + di;
          const jj = j + dj;
          const kk = k + dk;
          if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue;
          seed(at(ii, jj, kk), 3);
        }
      }
  for (let q = 0; q < queue.length; q++) {
    const a = queue[q]!;
    const i = a % nx;
    const j = Math.floor(a / nx) % ny;
    const k = Math.floor(a / (nx * ny));
    for (const [di, dj, dk] of NB) {
      const ii = i + di;
      const jj = j + dj;
      const kk = k + dk;
      if (ii < 0 || jj < 0 || kk < 0 || ii >= nx || jj >= ny || kk >= nz) continue;
      const b = at(ii, jj, kk);
      if (space[b] !== 1 || dist[b]! >= 0) continue;
      dist[b] = dist[a]! + 1;
      access[b] = access[a]!;
      queue.push(b);
    }
  }
  return { mode, nx, ny, nz, I, space, dist, access, owner, ownerNames, blocked, obstacles };
}

const reachV = Math.floor(REACH_MM / VOXEL);
const GROW_ORDERS: number[][][] = [[[0, 1, 2, 3, 4, 5]], [[0, 1, 2, 3], [4, 5]], [[4, 5], [0, 1, 2, 3]]];

/** Connected components (6-neighbourhood) of the voxels where `inSet` is true. */
function components(s: Scan, inSet: (a: number) => boolean): number[][] {
  const { nx, ny, nz } = s;
  const seen = new Uint8Array(nx * ny * nz);
  const out: number[][] = [];
  for (let a0 = 0; a0 < seen.length; a0++) {
    if (seen[a0] || !inSet(a0)) continue;
    const comp = [a0];
    seen[a0] = 1;
    for (let q = 0; q < comp.length; q++) {
      const a = comp[q]!;
      const i = a % nx;
      const j = Math.floor(a / nx) % ny;
      const k = Math.floor(a / (nx * ny));
      const nb = [i > 0 ? a - 1 : -1, i < nx - 1 ? a + 1 : -1, j > 0 ? a - nx : -1, j < ny - 1 ? a + nx : -1, k > 0 ? a - nx * ny : -1, k < nz - 1 ? a + nx * ny : -1];
      for (const b of nb) {
        if (b < 0 || seen[b] || !inSet(b)) continue;
        seen[b] = 1;
        comp.push(b);
      }
    }
    out.push(comp);
  }
  return out;
}

function bboxOf(s: Scan, voxels: number[]): Box3mm & { i0: number; i1: number; j0: number; j1: number; k0: number; k1: number } {
  let i0 = Infinity;
  let i1 = -1;
  let j0 = Infinity;
  let j1 = -1;
  let k0 = Infinity;
  let k1 = -1;
  for (const a of voxels) {
    const i = a % s.nx;
    const j = Math.floor(a / s.nx) % s.ny;
    const k = Math.floor(a / (s.nx * s.ny));
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
    k0 = Math.min(k0, k);
    k1 = Math.max(k1, k);
  }
  const V = VOXEL;
  return {
    i0,
    i1,
    j0,
    j1,
    k0,
    k1,
    min: { x: s.I.x0 + i0 * V, y: s.I.y0 + j0 * V, z: s.I.z0 + k0 * V },
    max: { x: s.I.x0 + (i1 + 1) * V, y: s.I.y0 + (j1 + 1) * V, z: s.I.z0 + (k1 + 1) * V },
  };
}

/**
 * Grows a voxel box to the real faces of the parts around it (a voxel touched by a panel counts as full, which would
 * make every drawer up to 8 cm too small). Each face moves out by at most one voxel.
 */
function refine(s: Scan, b: Box3mm): Box3mm {
  const out: Box3mm = { min: { ...b.min }, max: { ...b.max } };
  const lim = { x: [s.I.x0, s.I.x1], y: [s.I.y0, s.I.y1], z: [s.I.z0, s.I.z1] } as const;
  for (const ax of ["x", "y", "z"] as const) {
    const others = (["x", "y", "z"] as const).filter((a) => a !== ax);
    const across = (o: Box3mm) => others.every((a) => o.max[a] > b.min[a] + 1 && o.min[a] < b.max[a] - 1);
    let hi = Math.min(b.max[ax] + VOXEL, lim[ax][1]);
    let lo = Math.max(b.min[ax] - VOXEL, lim[ax][0]);
    for (const o of s.obstacles) {
      if (!across(o)) continue;
      if (o.min[ax] >= b.max[ax] - 1) hi = Math.min(hi, o.min[ax]);
      if (o.max[ax] <= b.min[ax] + 1) lo = Math.max(lo, o.max[ax]);
    }
    out.max[ax] = Math.max(b.max[ax], Math.round(hi));
    out.min[ax] = Math.min(b.min[ax], Math.round(lo));
  }
  return out;
}

/**
 * Splits the reachable part of a compartment into boxes for packing: repeatedly grows boxes from sample voxels inside
 * the remaining set and keeps the largest one.
 */
function binsOf(s: Scan, voxels: number[], compartmentId: string): StorageBin[] {
  const { nx, ny } = s;
  const rem = new Set(voxels.filter((a) => s.dist[a]! >= 0));
  const ijk = (a: number) => [a % nx, Math.floor(a / nx) % ny, Math.floor(a / (nx * ny))] as const;
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const bins: StorageBin[] = [];
  const minVox = Math.ceil((MIN_BIN_L * 1e6) / VOXEL ** 3);
  while (rem.size >= minVox && bins.length < MAX_BINS) {
    const list = [...rem];
    const step = Math.max(1, Math.floor(list.length / 12));
    let best: { b: number[]; vol: number } | null = null;
    for (let si = 0; si < list.length; si += step) {
      const [i, j, k] = ijk(list[si]!);
      const b = [i, i, j, j, k, k];
      // b = [i0, i1, j0, j1, k0, k1]; direction d grows side d by one slab if the whole slab is still free
      const slabOk = (d: number): boolean => {
        const nb = [...b] as number[];
        nb[d] = d % 2 === 0 ? nb[d]! - 1 : nb[d]! + 1;
        const axis = Math.floor(d / 2);
        const lo = [nb[0]!, nb[2]!, nb[4]!];
        const hi = [nb[1]!, nb[3]!, nb[5]!];
        lo[axis] = hi[axis] = nb[d]!;
        for (let z = lo[2]!; z <= hi[2]!; z++)
          for (let y = lo[1]!; y <= hi[1]!; y++)
            for (let x = lo[0]!; x <= hi[0]!; x++) if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || !rem.has(at(x, y, z))) return false;
        b[d] = nb[d]!;
        return true;
      };
      // Three growth orders (all sides in turn, floor plan first, height first); keep the biggest box
      for (const order of GROW_ORDERS) {
        b.splice(0, 6, i, i, j, j, k, k);
        for (const dirs of order) {
          const open = dirs.map(() => true);
          while (open.some(Boolean)) dirs.forEach((d, n) => open[n] && (open[n] = slabOk(d)));
        }
        const vol = (b[1]! - b[0]! + 1) * (b[3]! - b[2]! + 1) * (b[5]! - b[4]! + 1);
        if (!best || vol > best.vol) best = { b: [...b], vol };
      }
    }
    if (!best) break;
    const [i0, i1, j0, j1, k0, k1] = best.b as [number, number, number, number, number, number];
    let minDist = Infinity;
    let acc = 0;
    for (let k = k0; k <= k1; k++)
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const a = at(i, j, k);
          rem.delete(a);
          if (s.dist[a]! < minDist) {
            minDist = s.dist[a]!;
            acc = s.access[a]!;
          }
        }
    if (best.vol < minVox || i1 - i0 < 1 || j1 - j0 < 1 || k1 - k0 < 1) continue;
    const V = VOXEL;
    const exact = refine(s, { min: { x: s.I.x0 + i0 * V, y: s.I.y0 + j0 * V, z: s.I.z0 + k0 * V }, max: { x: s.I.x0 + (i1 + 1) * V, y: s.I.y0 + (j1 + 1) * V, z: s.I.z0 + (k1 + 1) * V } });
    bins.push({
      id: `${compartmentId}-${bins.length + 1}`,
      compartmentId,
      min: exact.min,
      max: exact.max,
      access: ACCESS_CODES[acc]!,
      reachMm: minDist * V,
      nightOk: true,
    });
  }
  return bins;
}

function heatOf(s: Scan, wasted: Set<number>): ModeScan {
  const heat = new Uint8Array(s.space.length);
  let storage = 0;
  let good = 0;
  for (let a = 0; a < heat.length; a++) {
    if (s.space[a] === 1) {
      storage++;
      const d = s.dist[a]!;
      const ok = d >= 0 && d <= reachV;
      if (ok) good++;
      heat[a] = ok ? 1 : 2;
    } else if (wasted.has(a)) heat[a] = 3;
  }
  return {
    mode: s.mode,
    heat,
    storageL: roundL(litresOf(storage)),
    goodL: roundL(litresOf(good)),
    optimizableL: roundL(litresOf(storage - good)),
    wastedL: roundL(litresOf(wasted.size)),
    blocked: s.blocked,
  };
}

function cavityKind(b: Box3mm, geom: VehicleGeometry, I: Interior): CavityKind {
  for (const s of geom.solids) {
    if (s.kind !== "wheelarch") continue;
    const p = new Vector3().setFromMatrixPosition(s.matrix);
    const top = p.z + s.size.z;
    const overlapXY = b.max.x > p.x && b.min.x < p.x + s.size.x && b.max.y > p.y && b.min.y < p.y + s.size.y;
    if (overlapXY && b.min.z <= top + 120) return "wheelarch";
  }
  const dx = b.max.x - b.min.x;
  const dy = b.max.y - b.min.y;
  const dz = b.max.z - b.min.z;
  if (b.min.z >= I.z0 + 800) return "high";
  if (dz <= 450 && b.min.z <= I.z0 + 80) return "low";
  if (Math.min(dx, dy) <= 240 && dz >= 400) return "tall";
  return "box";
}

const dims = (b: Box3mm) => tr("{0} × {1} × {2} cm", fmt((b.max.x - b.min.x) / 10), fmt((b.max.y - b.min.y) / 10), fmt((b.max.z - b.min.z) / 10));

export const CAVITY_IDEA: Record<CavityKind, string> = {
  wheelarch: tr("Radkastenbox oder Schrank über dem Radkasten"),
  low: tr("flache Schublade oder Bodenfach"),
  high: tr("Hängeschrank oder Dachstaufach"),
  tall: tr("schmales Regal, Wandnetz oder Organizer"),
  box: tr("Staukiste oder Fach"),
};

/** Full storage analysis of a build in both living modes. */
export function analyzeStorage(project: Project, geom: VehicleGeometry, opts: StorageOptions = {}): StorageAnalysis {
  const dayScan = scan(project, geom, "day", opts);
  const nightScan = hasLivingModes(project) ? scan(project, geom, "night", opts) : dayScan;
  const { nx, ny, nz, I } = dayScan;
  const minCav = Math.ceil((MIN_CAVITY_L * 1e6) / VOXEL ** 3);

  const wastedOf = (s: Scan): { set: Set<number>; comps: number[][] } => {
    const set = new Set<number>();
    const comps: number[][] = [];
    for (const c of components(s, (a) => s.space[a] === 3)) {
      if (c.length < minCav) continue;
      // At least one voxel with all six neighbours in the pocket: 12 cm thick somewhere, not a sliver along a wall
      const inC = new Set(c);
      const thick = c.some((a) => [1, -1, nx, -nx, nx * ny, -nx * ny].every((d) => inC.has(a + d)));
      if (!thick) continue;
      comps.push(c);
      for (const a of c) set.add(a);
    }
    return { set, comps };
  };
  const dayWaste = wastedOf(dayScan);
  const nightWaste = nightScan === dayScan ? dayWaste : wastedOf(nightScan);
  const day = heatOf(dayScan, dayWaste.set);
  const night = nightScan === dayScan ? day : heatOf(nightScan, nightWaste.set);

  const nightReach = (a: number) => nightScan.space[a] === 1 && nightScan.dist[a]! >= 0 && nightScan.dist[a]! <= reachV;

  const compartments: Compartment[] = [];
  const comps = components(dayScan, (a) => dayScan.space[a] === 1)
    .filter((c) => litresOf(c.length) >= MIN_COMPARTMENT_L)
    .sort((a, b) => b.length - a.length);
  comps.forEach((c, n) => {
    const id = `F${n + 1}`;
    const counts = new Map<number, number>();
    const acc = new Map<number, number>();
    let reach = 0;
    let deep = 0;
    let closed = 0;
    let nightV = 0;
    for (const a of c) {
      const o = dayScan.owner[a]!;
      counts.set(o, (counts.get(o) ?? 0) + 1);
      const d = dayScan.dist[a]!;
      if (d < 0) closed++;
      else {
        acc.set(dayScan.access[a]!, (acc.get(dayScan.access[a]!) ?? 0) + 1);
        if (d <= reachV) reach++;
        else deep++;
      }
      if (nightReach(a)) nightV++;
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    const bestAcc = [...acc.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    const bb = bboxOf(dayScan, c);
    const bins = binsOf(dayScan, c, id);
    for (const bin of bins) {
      let total = 0;
      let ok = 0;
      for (let k = Math.round((bin.min.z - I.z0) / VOXEL); k < Math.round((bin.max.z - I.z0) / VOXEL); k++)
        for (let j = Math.round((bin.min.y - I.y0) / VOXEL); j < Math.round((bin.max.y - I.y0) / VOXEL); j++)
          for (let i = Math.round((bin.min.x - I.x0) / VOXEL); i < Math.round((bin.max.x - I.x0) / VOXEL); i++) {
            total++;
            if (nightReach((k * ny + j) * nx + i)) ok++;
          }
      bin.nightOk = total > 0 && ok / total >= 0.5;
    }
    compartments.push({
      id,
      owner: dayScan.ownerNames[top - 1] ?? "",
      location: locationLabel(bb, geom),
      access: ACCESS_CODES[bestAcc]!,
      litres: roundL(litresOf(c.length)),
      reachableL: roundL(litresOf(reach)),
      deepL: roundL(litresOf(deep)),
      closedL: roundL(litresOf(closed)),
      nightL: roundL(litresOf(nightV)),
      min: bb.min,
      max: bb.max,
      bins,
    });
  });

  const cavities: Cavity[] = dayWaste.comps
    .sort((a, b) => b.length - a.length)
    .map((c, n) => {
      const bb = bboxOf(dayScan, c);
      return { id: `H${n + 1}`, litres: roundL(litresOf(c.length)), kind: cavityKind(bb, geom, I), location: locationLabel(bb, geom), min: bb.min, max: bb.max };
    });

  const hints: StorageHint[] = [];
  for (const c of cavities)
    hints.push({
      id: `hint-${c.id}`,
      kind: "wasted",
      litres: c.litres,
      title: tr("{0} l ungenutzt {1}", fmt(c.litres), c.location),
      text: tr("Hohlraum {0}: {1}.", dims(c), CAVITY_IDEA[c.kind]),
      min: c.min,
      max: c.max,
    });
  for (const c of compartments) {
    const owner = tr(c.owner);
    if (c.closedL >= 5)
      hints.push({ id: `hint-${c.id}-closed`, kind: "closed", litres: c.closedL, title: tr("{0} l ohne Zugang ({1})", fmt(c.closedL), owner), text: tr("Geschlossener Hohlraum {0}: Klappe, Deckel oder Schublade vorsehen.", c.location), min: c.min, max: c.max });
    if (c.deepL >= 10)
      hints.push({ id: `hint-${c.id}-deep`, kind: "deep", litres: c.deepL, title: tr("{0} l schwer erreichbar ({1})", fmt(c.deepL), owner), text: tr("Mehr als {0} cm hinter der Öffnung: ein Auszug oder eine Schublade macht den hinteren Teil nutzbar.", fmt(REACH_MM / 10)), min: c.min, max: c.max });
    const lostAtNight = c.reachableL - c.nightL;
    if (nightScan !== dayScan && lostAtNight >= 10 && c.nightL < c.reachableL * 0.5)
      hints.push({ id: `hint-${c.id}-night`, kind: "night", litres: lostAtNight, title: tr("{0} l nachts nicht erreichbar ({1})", fmt(lostAtNight), owner), text: tr("Im Nachtmodus blockiert das Bett den Zugang: dort nur Dinge lagern, die nachts nicht gebraucht werden."), min: c.min, max: c.max });
  }
  for (const [mode, s] of [["day", dayScan], ["night", nightScan]] as const) {
    if (mode === "night" && s === dayScan) break;
    for (const name of s.blocked)
      if (!hints.some((h) => h.kind === "blocked" && h.id.endsWith(name)))
        hints.push({ id: `hint-blocked-${mode}-${name}`, kind: "blocked", litres: 0, title: tr("„{0}“ lässt sich {1} nicht öffnen", tr(name), mode === "day" ? tr("tagsüber") : tr("nachts")), text: tr("Der Auszug stößt auf seinem Weg an ein anderes Teil (Bewegungsprüfung)."), min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } });
  }
  hints.sort((a, b) => (a.kind === "blocked" ? -1 : 0) - (b.kind === "blocked" ? -1 : 0) || b.litres - a.litres);

  return {
    grid: { interior: I, voxel: VOXEL, nx, ny, nz },
    day,
    night,
    compartments,
    cavities,
    hints,
    totals: { storageL: day.storageL, goodL: day.goodL, optimizableL: day.optimizableL, wastedL: day.wastedL, nightReachableL: compartments.reduce((s, c) => s + c.nightL, 0) },
  };
}

/** World-space centre of voxel `a` (for rendering the heat map). */
export function voxelCenter(g: StorageAnalysis["grid"], a: number): Vec3 {
  const i = a % g.nx;
  const j = Math.floor(a / g.nx) % g.ny;
  const k = Math.floor(a / (g.nx * g.ny));
  return { x: g.interior.x0 + (i + 0.5) * g.voxel, y: g.interior.y0 + (j + 0.5) * g.voxel, z: g.interior.z0 + (k + 0.5) * g.voxel };
}

