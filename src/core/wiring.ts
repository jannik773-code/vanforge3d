/**
 * Low-voltage DC wiring: cable cross-section, fuse and voltage drop of one circuit.
 *
 * Ampacity: copper, single-core flexible cable laid free in air at 30 °C, guide values after DIN VDE 0298-4 table 11,
 * reduced for the ambient temperature (PVC insulation, 70 °C) and for bundled circuits. The default assumes 50 °C,
 * because cables behind the lining of a parked van in summer get that hot. Values cross-checked in December 2026
 * against camperpedia.de/rechner/kabelquerschnitt and amumot-shop.de/ratgeber/kabel-sicherung.
 *
 * Cross-section by voltage drop: A = 2 · L · I / (κ · ΔU), κ = 56 m/(Ω·mm²).
 * Rule for every circuit: operating current × 1.25 ≤ fuse ≤ ampacity. A circuit that cannot satisfy it is reported as
 * not feasible; the fuse is never rounded up beyond what the cable carries.
 * All values are planning aids, not a substitute for the device manuals or an inspection.
 */

export const KAPPA_CU = 56;
export const DROP_PCT = 3;
export const FUSE_FACTOR = 1.25;
/** Below 1.5 mm² cables are mechanically too fragile for a fixed installation in a vehicle. */
export const MIN_AREA = 1.5;
export const CABLE_SIZES = [0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120] as const;
/** Ampacity in A at 30 °C, free in air. */
export const AMPACITY_30: Record<number, number> = { 0.75: 15, 1: 19, 1.5: 24, 2.5: 32, 4: 42, 6: 54, 10: 73, 16: 98, 25: 129, 35: 158, 50: 198, 70: 245, 95: 292, 120: 344 };
export const FUSES = [1, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 500] as const;
export const DEFAULT_AMBIENT_C = 50;
/** Reduction for circuits bundled in one loom or conduit (about three loaded circuits). */
export const BUNDLE_FACTOR = 0.7;
/** At most this many equal cables in parallel; beyond that the system voltage is the better lever. */
export const MAX_PARALLEL = 2;

/** Reduction for the ambient temperature with 70 °C insulation: √((70 − T) / (70 − 30)). */
export function tempFactor(ambientC: number): number {
  return Math.sqrt(Math.max(0, 70 - ambientC) / 40);
}

export function ampacity(areaMm2: number, ambientC = DEFAULT_AMBIENT_C, bundled = false): number {
  // An odd cross-section (typed by hand or from a file) counts as the next smaller standard size
  const std = CABLE_SIZES.filter((a) => a <= areaMm2 + 1e-9).pop();
  if (!std) return 0;
  return AMPACITY_30[std]! * tempFactor(ambientC) * (bundled ? BUNDLE_FACTOR : 1);
}

export function voltageDropPct(currentA: number, lengthM: number, areaMm2: number, voltage: number): number {
  return areaMm2 > 0 && voltage > 0 ? ((2 * lengthM * currentA) / (KAPPA_CU * areaMm2) / voltage) * 100 : 0;
}

export type FuseType = "ato" | "midi" | "mega" | "classT";

/** Common fuse family for a rating. `battery` = main fuse of a lithium battery, which needs a high breaking capacity. */
export function fuseType(ratingA: number, battery = false): FuseType {
  if (battery) return "classT";
  return ratingA <= 30 ? "ato" : ratingA <= 125 ? "midi" : "mega";
}

export interface CircuitInput {
  id: string;
  label: string;
  /** Highest continuous current in A */
  currentA: number;
  /** One-way length in m; the return conductor is added */
  lengthM: number;
  voltage?: number;
  dropPct?: number;
  ambientC?: number;
  bundled?: boolean;
  /** Smallest fuse the device maker asks for */
  minFuseA?: number;
  /** Circuit without a fuse of its own (e.g. solar string to the controller) */
  unfused?: boolean;
  /** Allow two equal cables in parallel when one is not enough */
  allowParallel?: boolean;
  /** Choice of the user; checked, never silently corrected */
  areaMm2?: number;
  fuseA?: number;
  note?: string;
}

export type CircuitIssueCode = "fuseTooBig" | "fuseTooSmall" | "cableTooThin" | "drop" | "infeasible";

export interface CableResult {
  id: string;
  label: string;
  currentA: number;
  lengthM: number;
  /** Cross-section the voltage drop alone would need */
  minAreaMm2: number;
  /** Cross-section of one cable */
  areaMm2: number;
  /** Equal cables in parallel (1 or 2); each gets its own fuse */
  parallel: number;
  /** Fuse per cable; 0 = none */
  fuseA: number;
  dropPct: number;
  maxDropPct: number;
  /** Ampacity of one cable under the chosen conditions */
  ampacityA: number;
  /** Suggested values, for comparison with a manual choice */
  suggestedAreaMm2: number;
  suggestedFuseA: number;
  manual: boolean;
  problems: CircuitIssueCode[];
  note?: string;
}

export function sizeCircuit(c: CircuitInput): CableResult {
  const voltage = c.voltage ?? 12;
  const maxDrop = c.dropPct ?? DROP_PCT;
  const ambient = c.ambientC ?? DEFAULT_AMBIENT_C;
  const cap = (a: number) => ampacity(a, ambient, c.bundled);
  const du = (voltage * maxDrop) / 100;
  const minArea = (2 * c.lengthM * c.currentA) / (KAPPA_CU * du);
  const sizes = CABLE_SIZES.filter((a) => a >= MIN_AREA);

  const pick = (n: number): { area: number; fuse: number } | null => {
    const i = c.currentA / n;
    const need = Math.max(i * FUSE_FACTOR, (c.minFuseA ?? 0) / n);
    const fuse = c.unfused ? 0 : FUSES.find((f) => f >= need - 1e-9);
    if (fuse === undefined) return null;
    const area = sizes.find((a) => a * n >= minArea - 1e-9 && cap(a) >= Math.max(need, fuse) - 1e-9);
    return area === undefined ? null : { area, fuse };
  };

  let parallel = 1;
  let best = c.currentA > 0 ? pick(1) : { area: MIN_AREA, fuse: 0 };
  if (!best && c.allowParallel) {
    for (let n = 2; n <= MAX_PARALLEL && !best; n++) {
      best = pick(n);
      if (best) parallel = n;
    }
  }
  const problems: CircuitIssueCode[] = [];
  if (!best) {
    problems.push("infeasible");
    // Show the largest cable with the largest fuse it carries, and say that it is not enough
    const area = sizes[sizes.length - 1]!;
    parallel = c.allowParallel ? MAX_PARALLEL : 1;
    best = { area, fuse: c.unfused ? 0 : (FUSES.filter((f) => f <= cap(area)).pop() ?? 0) };
  }

  const manual = c.areaMm2 != null || c.fuseA != null;
  const areaMm2 = c.areaMm2 ?? best.area;
  const fuseA = c.unfused ? 0 : (c.fuseA ?? best.fuse);
  const amp = cap(areaMm2);
  const dropPct = voltageDropPct(c.currentA, c.lengthM, areaMm2 * parallel, voltage);
  if (manual && c.currentA > 0) {
    const i = c.currentA / parallel;
    if (!c.unfused && fuseA > amp + 1e-9) problems.push("fuseTooBig");
    if (!c.unfused && fuseA < i * FUSE_FACTOR - 1e-9) problems.push("fuseTooSmall");
    if (amp < i * FUSE_FACTOR - 1e-9) problems.push("cableTooThin");
    if (dropPct > maxDrop + 0.05) problems.push("drop");
  }
  return {
    id: c.id,
    label: c.label,
    currentA: c.currentA,
    lengthM: c.lengthM,
    minAreaMm2: minArea,
    areaMm2,
    parallel,
    fuseA,
    dropPct,
    maxDropPct: maxDrop,
    ampacityA: amp,
    suggestedAreaMm2: best.area,
    suggestedFuseA: best.fuse,
    manual,
    problems,
    ...(c.note ? { note: c.note } : {}),
  };
}

/** Short form for a circuit with default conditions. */
export function sizeCable(id: string, label: string, currentA: number, lengthM: number, voltage = 12, dropPct = DROP_PCT): CableResult {
  return sizeCircuit({ id, label, currentA, lengthM, voltage, dropPct });
}
