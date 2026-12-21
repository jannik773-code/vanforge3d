import type { VehicleGeometry } from "../vehicle/geometry";
import { analyzeStatic } from "./analysis";
import {
  coolerReach,
  DOG_DAY,
  DOG_NIGHT,
  dogFit,
  inMode,
  interiorOf,
  isCushion,
  sittingHeightMm,
  spaceAnalysis,
  worldBoxes,
  type BuildRequirements,
  type CheckState,
  type FunctionCheck,
  type WBox,
} from "./buildGenerator";
import { numberLocale, tr } from "./i18n";
import type { GroupNode, LivingMode, PartNode, Project, Vec3 } from "./model";
import { findProduct } from "./products";
import { seatingGroup } from "./registration";
import { indexNodes } from "./transforms";

/**
 * Everyday test ("Alltagstest"): plays through four situations of a trip with scale figures of the travellers and
 * the dog, and checks whether the layout works in each of them, not only whether parts overlap.
 *
 * - day: sitting at the table, moving about, the dog's day place
 * - night: lying in bed, sitting up, getting out at night, reaching the cab, the dog's night place
 * - cooking: kitchen pulled out, working height from where the cook stands, cooler and water within reach
 * - dog: lying stretched out, standing up and turning, getting in and out, air
 *
 * Everything is measured on the parts of the project (world boxes of the active parts in the scenario's mode).
 * The figures are placed by the same rules and returned for display; they are simple bodies with human proportions,
 * not a posture simulation.
 */

export type Scenario = "day" | "night" | "cooking" | "dog";
export const SCENARIOS: readonly Scenario[] = ["day", "night", "cooking", "dog"];

export interface EverydayProfile {
  persons: { name: string; heightCm: number }[];
  dog: { name: string; lengthCm: number; shoulderCm: number } | null;
}

/** Settings of the everyday test that the build generator does not have. Stored locally (vanforge.everyday). */
export interface EverydaySettings {
  ownerName: string;
  companionName: string;
  companionHeightCm: number;
  /** Shoulder height of the dog in cm (collie ≈ 56–61 cm). */
  dogShoulderCm: number;
}

export function defaultEverydaySettings(): EverydaySettings {
  return { ownerName: "Ich", companionName: "Begleitung", companionHeightCm: 165, dogShoulderCm: 58 };
}

export function normalizeEverydaySettings(raw: unknown): EverydaySettings {
  const d = defaultEverydaySettings();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<EverydaySettings>;
  const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
  const name = (v: unknown, fb: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 30) : fb);
  return {
    ownerName: name(r.ownerName, d.ownerName),
    companionName: typeof r.companionName === "string" && r.companionName.trim() ? r.companionName.trim().slice(0, 30) : d.companionName,
    companionHeightCm: num(r.companionHeightCm, 120, 210, d.companionHeightCm),
    dogShoulderCm: num(r.dogShoulderCm, 20, 90, d.dogShoulderCm),
  };
}

/** Travellers from the generator requirements (tallest sleeper, persons, dog) plus the everyday settings. */
export function profileFrom(req: BuildRequirements, s: EverydaySettings): EverydayProfile {
  const persons = [{ name: tr(s.ownerName), heightCm: req.sleeperHeightCm }];
  if (req.persons === 2) persons.push({ name: tr(s.companionName), heightCm: s.companionHeightCm });
  return { persons, dog: req.dog.enabled ? { name: req.dog.name, lengthCm: req.dog.lengthCm, shoulderCm: s.dogShoulderCm } : null };
}

export type FigurePose = "stand" | "sit" | "lie" | "dogLie";

export interface Figure {
  id: string;
  label: string;
  kind: "person" | "dog";
  pose: FigurePose;
  /** Person: body height; dog: shoulder height (mm). */
  heightMm: number;
  /** Dog: lying length nose to tail base (mm). */
  lengthMm?: number;
  /**
   * Reference point in vehicle coordinates (mm): stand = between the feet, sit = hip on the seat, lie / dogLie =
   * centre of the body on the surface it lies on.
   */
  position: Vec3;
  /** Direction the figure faces (stand, sit) or its head points (lie), degrees about Z; 0 = +Y (forward), 90 = −X. */
  headingDeg: number;
}

export interface ScenarioResult {
  scenario: Scenario;
  mode: LivingMode;
  /** Doors the scenario opens in the view. */
  doors: { slide: boolean; rear: boolean };
  /** Prismatic joints the scenario moves (kitchen pull-outs while cooking): id → value. */
  joints: Record<string, number>;
  figures: Figure[];
  checks: FunctionCheck[];
}

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d, minimumFractionDigits: d });
const cm = (mm: number) => fmt(mm / 10);

interface R2 {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const overlapXY = (a: R2, b: { min: Vec3; max: Vec3 }, m = 1) => b.max.x > a.x0 + m && b.min.x < a.x1 - m && b.max.y > a.y0 + m && b.min.y < a.y1 - m;
const rectOf = (b: { min: Vec3; max: Vec3 }): R2 => ({ x0: b.min.x, x1: b.max.x, y0: b.min.y, y1: b.max.y });
const unionRect = (bs: { min: Vec3; max: Vec3 }[]): R2 => ({
  x0: Math.min(...bs.map((b) => b.min.x)),
  x1: Math.max(...bs.map((b) => b.max.x)),
  y0: Math.min(...bs.map((b) => b.min.y)),
  y1: Math.max(...bs.map((b) => b.max.y)),
});
/** Horizontal gap between two rectangles (0 when they touch or overlap). */
const gapXY = (a: R2, b: R2) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
const isDogPart = (n: PartNode) => DOG_DAY.test(n.name) || DOG_NIGHT.test(n.name);

/** Lowest underside above `fromZ` over the rectangle (the ceiling when nothing is there) and the part that sets it. */
function roofOver(boxes: WBox[], r: R2, fromZ: number, ceiling: number, skip?: (b: WBox) => boolean): number {
  return roofBy(boxes, r, fromZ, ceiling, skip).z;
}

function roofBy(boxes: WBox[], r: R2, fromZ: number, ceiling: number, skip?: (b: WBox) => boolean): { z: number; by: string | null } {
  let roof = ceiling;
  let by: string | null = null;
  for (const b of boxes) {
    if (skip?.(b) || b.min.z < fromZ - 1 || !overlapXY(r, b)) continue;
    if (b.min.z < roof) {
      roof = b.min.z;
      by = CEILING_PART.test(b.node.name) ? null : b.node.name;
    }
  }
  return { z: roof, by };
}

/** Ceiling lining and roof vent frames: reported as "the ceiling", not as a part in the way. */
const CEILING_PART = /^(Decke|Dachhaube|Innenrahmen Dachhaube|LED-Band)/;

/** " (unter „Hängeschrank“)" when a part, not the ceiling, limits the height. */
const under = (by: string | null) => (by ? tr(" (unter „{0}“)", tr(by)) : "");

/** Parts starting this far above a seat or mattress count as overhead (lockers, shelves, roof), lower ones are backrests. */
const OVERHEAD = 300;

/** Largest free vertical gap (mm) in the column above `r` between the floor and the ceiling. */
function freeGap(boxes: WBox[], r: R2, floorZ: number, ceiling: number): number {
  const spans = boxes
    .filter((b) => overlapXY(r, b, 0.5))
    .map((b) => [Math.max(floorZ, b.min.z), Math.min(ceiling, b.max.z)] as const)
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  let best = 0;
  let z = floorZ;
  for (const [a, b] of spans) {
    best = Math.max(best, a - z);
    z = Math.max(z, b);
  }
  return Math.max(best, ceiling - z);
}

function check(id: string, title: string, state: CheckState, detail: string): FunctionCheck {
  return { id, title, state, detail };
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Shared measurements                                                                                          */
/* ------------------------------------------------------------------------------------------------------------ */

interface Doors {
  slide: R2 | null;
  rear: R2 | null;
}

function doorsOf(geom: VehicleGeometry): Doors {
  const zone = (id: string): R2 | null => {
    const s = geom.solids.find((v) => v.id === id);
    if (!s) return null;
    const e = s.matrix.elements;
    const x = e[12] ?? 0;
    const y = e[13] ?? 0;
    return { x0: x, x1: x + s.size.x, y0: y, y1: y + s.size.y };
  };
  return { slide: zone("opening-side"), rear: zone("opening-rear") };
}

/** The sleeping surface in night mode: cushions on one level (±60 mm), largest group; the dog's bed is left out. */
export function bedArea(boxes: WBox[]): (R2 & { topZ: number }) | null {
  const cushions = boxes.filter((b) => isCushion(b.node) && !isDogPart(b.node) && b.max.x - b.min.x > 250 && b.max.y - b.min.y > 250 && b.max.z - b.min.z < 250);
  let best: (R2 & { topZ: number; area: number }) | null = null;
  for (const ref of cushions) {
    const same = cushions.filter((c) => Math.abs(c.max.z - ref.max.z) <= 60);
    const area = same.reduce((s, c) => s + (c.max.x - c.min.x) * (c.max.y - c.min.y), 0);
    if (!best || area > best.area) best = { ...unionRect(same), topZ: Math.max(...same.map((c) => c.max.z)), area };
  }
  return best && { x0: best.x0, x1: best.x1, y0: best.y0, y1: best.y1, topZ: best.topZ };
}

function dogPlace(boxes: WBox[], re: RegExp): (R2 & { topZ: number }) | null {
  const mats = boxes.filter((b) => re.test(b.node.name));
  if (!mats.length) return null;
  return { ...unionRect(mats), topZ: Math.max(...mats.map((b) => b.max.z)) };
}

/** Lying dog in the middle of its place, along the longer side. */
function dogFigure(id: string, label: string, place: R2 & { topZ: number }, dog: NonNullable<EverydayProfile["dog"]>): Figure {
  const along = place.y1 - place.y0 >= place.x1 - place.x0;
  return {
    id,
    label,
    kind: "dog",
    pose: "dogLie",
    heightMm: dog.shoulderCm * 10,
    lengthMm: dog.lengthCm * 10,
    position: { x: (place.x0 + place.x1) / 2, y: (place.y0 + place.y1) / 2, z: place.topZ },
    headingDeg: along ? 0 : 90,
  };
}

/** Dog place checks shared by the day, night and dog scenarios. */
function dogPlaceCheck(id: string, title: string, boxes: WBox[], re: RegExp, ceiling: number, dog: NonNullable<EverydayProfile["dog"]>, minFree: number): { check: FunctionCheck; place: (R2 & { topZ: number }) | null; free: number } {
  const place = dogPlace(boxes, re);
  if (!place) return { check: check(id, title, "fail", re === DOG_NIGHT ? tr("Kein Teil „Hundeplatz Nacht …“ im Ausbau.") : tr("Kein Teil „Hundeplatz Tag …“ oder „Hundematte“ im Ausbau.")), place, free: 0 };
  const free = Math.round(roofOver(boxes, place, place.topZ, ceiling, (b) => re.test(b.node.name)) - place.topZ);
  const w = Math.min(place.x1 - place.x0, place.y1 - place.y0);
  const l = Math.max(place.x1 - place.x0, place.y1 - place.y0);
  const fit = dogFit({ w, l, free }, dog.lengthCm, minFree);
  return {
    check: check(
      id,
      title,
      fit === 1 ? "ok" : fit > 0 ? "warn" : "fail",
      tr("{0} × {1} cm, {2} cm frei darüber", cm(l), cm(w), cm(free)) + (fit === 0.6 ? tr(" – reicht eingerollt") : fit === 0 ? " " + tr("– zu klein oder zu niedrig für {0} cm Liegelänge", fmt(dog.lengthCm)) : ""),
    ),
    place,
    free,
  };
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Scenarios                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------ */

interface Ctx {
  geom: VehicleGeometry;
  profile: EverydayProfile;
  /** Height of the cargo floor sheet above the road (rear sill). */
  sillMm: number;
  ceiling: number;
  floorZ: number;
  doors: Doors;
}

function doorIssues(p: Project, geom: VehicleGeometry): number {
  return analyzeStatic(p, geom).filter((i) => i.kind === "opening" && i.severity === "error").length;
}

function nightScenario(project: Project, c: Ctx): ScenarioResult {
  const p = inMode(project, "night");
  const boxes = worldBoxes(p, "night");
  const figures: Figure[] = [];
  const checks: FunctionCheck[] = [];
  const bed = bedArea(boxes);
  const persons = c.profile.persons;
  if (!bed) {
    checks.push(check("bed", tr("Liegefläche"), "fail", tr("Keine Liegefläche im Nachtmodus gefunden.")));
  } else {
    const lengthwise = bed.y1 - bed.y0 >= bed.x1 - bed.x0;
    const bedLen = lengthwise ? bed.y1 - bed.y0 : bed.x1 - bed.x0;
    const bedWid = lengthwise ? bed.x1 - bed.x0 : bed.y1 - bed.y0;
    const slotW = bedWid / persons.length;
    // Heads towards the front (lengthwise) or towards the driver's side (crosswise, the sliding door is right)
    const heading = lengthwise ? 0 : 90;
    persons.forEach((person, i) => {
      const H = person.heightCm * 10;
      const off = (i + 0.5) * slotW;
      const pos = lengthwise ? { x: bed.x0 + off, y: bed.y1 - 60 - H / 2, z: bed.topZ } : { x: bed.x0 + 60 + H / 2, y: bed.y0 + off, z: bed.topZ };
      figures.push({ id: `p${i}`, label: tr("{0} ({1} cm)", person.name, fmt(person.heightCm)), kind: "person", pose: "lie", heightMm: H, position: pos, headingDeg: heading });
      const need = H + 100;
      checks.push(
        check(
          `lieLength-${i}`,
          tr("{0} liegt ausgestreckt", person.name),
          bedLen >= need ? "ok" : bedLen >= H ? "warn" : "fail",
          tr("{0} cm Liegelänge, {1} cm groß – nötig {2} cm.", cm(bedLen), fmt(person.heightCm), cm(need)),
        ),
      );
    });
    const minSlot = persons.length > 1 ? 650 : 700;
    checks.push(
      check(
        "lieWidth",
        persons.length > 1 ? tr("Breite pro Person") : tr("Bettbreite"),
        slotW >= minSlot ? "ok" : slotW >= minSlot - 100 ? "warn" : "fail",
        tr("{0} cm je Person (bequem ab {1} cm).", cm(slotW), cm(minSlot)),
      ),
    );
    // Sitting up: free height above the hips of every sleeper; only what hangs above shoulder level counts
    let worstSit: { name: string; free: number; need: number; by: string | null } | null = null;
    for (const [i, f] of figures.entries()) {
      const need = sittingHeightMm(persons[i]!.heightCm);
      const r: R2 = { x0: f.position.x - 150, x1: f.position.x + 150, y0: f.position.y - 150, y1: f.position.y + 150 };
      const roof = roofBy(boxes, r, bed.topZ + OVERHEAD, c.ceiling);
      const free = Math.round(roof.z - bed.topZ);
      if (!worstSit || free - need < worstSit.free - worstSit.need) worstSit = { name: persons[i]!.name, free, need, by: roof.by };
    }
    const ws = worstSit!;
    checks.push(
      bed.topZ >= c.ceiling - 100
        ? check("sitUp", tr("Im Bett aufrecht sitzen"), "ok", tr("Bett im Dachzelt: Sitzhöhe laut Zelthersteller."))
        : check(
            "sitUp",
            tr("Im Bett aufrecht sitzen"),
            ws.free >= ws.need ? "ok" : ws.free >= ws.need - 300 ? "warn" : "fail",
            ws.free >= ws.need
              ? tr("{0}: {1} cm über der Matratze, Sitzhöhe {2} cm.", ws.name, cm(ws.free), cm(ws.need))
              : tr("{0}: {1} cm über der Matratze{2}, Sitzhöhe {3} cm – Lesen und Anziehen nur gebeugt.", ws.name, cm(ws.free), under(ws.by), cm(ws.need)),
          ),
    );
    // Getting out at night: every sleeper's place reaches a door without climbing over the other
    const exits = persons.map((_, i) => {
      const slot: R2 = lengthwise ? { x0: bed.x0 + i * slotW, x1: bed.x0 + (i + 1) * slotW, y0: bed.y0, y1: bed.y1 } : { x0: bed.x0, x1: bed.x1, y0: bed.y0 + i * slotW, y1: bed.y0 + (i + 1) * slotW };
      const d = [c.doors.slide, c.doors.rear].filter((z): z is R2 => !!z).map((z) => gapXY(slot, z));
      return d.length ? Math.min(...d) : Infinity;
    });
    const blocked = doorIssues(p, c.geom);
    const worst = Math.max(...exits);
    checks.push(
      check(
        "exit",
        tr("Nachts raus (Tür erreichbar)"),
        blocked ? "fail" : worst <= 350 ? "ok" : "warn",
        blocked
          ? tr("{0} Teile stehen nachts in einer Tür.", blocked)
          : worst <= 350
            ? tr("Jeder Schlafplatz liegt an einer Tür.")
            : tr("Ein Schlafplatz liegt {0} cm von der nächsten Tür – über die andere Person klettern.", cm(worst)),
      ),
    );
    // To the cab: a 40 cm wide gap of at least 45 cm height between the bed and the front seats
    const y0 = Math.min(bed.y1, c.geom.partitionY);
    const I = interiorOf(c.geom);
    let bestFree = 0;
    const step = 40;
    const cols: number[] = [];
    for (let x = I.x0; x < I.x1; x += step) {
      const col: R2 = { x0: x, x1: x + step, y0, y1: c.geom.partitionY };
      cols.push(col.y1 - col.y0 > 1 ? freeGap(boxes, col, c.floorZ, c.ceiling) : c.ceiling - c.floorZ);
    }
    for (let i = 0; i + 10 <= cols.length; i++) bestFree = Math.max(bestFree, Math.min(...cols.slice(i, i + 10)));
    checks.push(
      check(
        "cab",
        tr("Nachts ins Fahrerhaus"),
        bestFree >= 450 ? "ok" : bestFree >= 300 ? "warn" : "fail",
        bestFree >= 900 ? tr("Freier Gang nach vorne.") : tr("Durchgang nach vorne {0} cm hoch – kriechend.", cm(bestFree)),
      ),
    );
  }
  const dog = c.profile.dog;
  if (dog) {
    const r = dogPlaceCheck("dogNight", tr("{0} nachts", dog.name), boxes, DOG_NIGHT, c.ceiling, dog, 450);
    checks.push(r.check);
    if (r.place) figures.push(dogFigure("dog", dog.name, r.place, dog));
  }
  return { scenario: "night", mode: "night", doors: { slide: false, rear: false }, joints: {}, figures, checks };
}

/** Seat cushions by day (seat height 38–62 cm), largest first. */
function seats(boxes: WBox[]): WBox[] {
  return boxes
    .filter((b) => isCushion(b.node) && !isDogPart(b.node) && b.max.z >= 380 && b.max.z <= 620 && b.max.x - b.min.x >= 350 && b.max.y - b.min.y >= 300)
    .sort((a, b) => (b.max.x - b.min.x) * (b.max.y - b.min.y) - (a.max.x - a.min.x) * (a.max.y - a.min.y));
}

/** Places sitting figures on the seat cushions, facing the table (or the middle of the van). */
function seatFigures(boxes: WBox[], persons: EverydayProfile["persons"], target: { x: number; y: number }, ids: string[]): { figures: Figure[]; seatZ: number[]; placed: number } {
  const out: Figure[] = [];
  const seatZ: number[] = [];
  const spots: { x: number; y: number; z: number; heading: number }[] = [];
  for (const s of seats(boxes)) {
    const r = rectOf(s);
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    // Facing: across the shorter side of the cushion, towards the target
    const deepX = r.x1 - r.x0 < r.y1 - r.y0;
    const heading = deepX ? (target.x > cx ? -90 : 90) : target.y > cy ? 0 : 180;
    const along = deepX ? r.y1 - r.y0 : r.x1 - r.x0;
    const n = Math.max(1, Math.floor(along / 450));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      // hips 20 cm in front of the back edge of the cushion (in front of a backrest)
      const back = deepX ? (heading === -90 ? r.x0 + 200 : r.x1 - 200) : heading === 0 ? r.y0 + 200 : r.y1 - 200;
      spots.push(deepX ? { x: back, y: r.y0 + t * along, z: s.max.z, heading } : { x: r.x0 + t * along, y: back, z: s.max.z, heading });
    }
  }
  // Nearest spots to the table first
  spots.sort((a, b) => Math.hypot(a.x - target.x, a.y - target.y) - Math.hypot(b.x - target.x, b.y - target.y));
  persons.forEach((person, i) => {
    const s = spots[i];
    if (!s) return;
    out.push({ id: ids[i] ?? `p${i}`, label: tr("{0} ({1} cm)", person.name, fmt(person.heightCm)), kind: "person", pose: "sit", heightMm: person.heightCm * 10, position: { x: s.x, y: s.y, z: s.z }, headingDeg: s.heading });
    seatZ.push(s.z);
  });
  return { figures: out, seatZ, placed: out.length };
}

function tableCentre(boxes: WBox[]): { x: number; y: number } | null {
  const t = boxes.find((b) => /tisch/i.test(b.node.name) && b.node.category === "panel" && b.max.z >= 600 && b.max.z <= 900);
  return t ? { x: (t.min.x + t.max.x) / 2, y: (t.min.y + t.max.y) / 2 } : null;
}

function dayScenario(project: Project, c: Ctx): ScenarioResult {
  const p = inMode(project, "day");
  const boxes = worldBoxes(p, "day");
  const checks: FunctionCheck[] = [];
  const persons = c.profile.persons;
  const table = tableCentre(boxes);
  const target = table ?? { x: 0, y: c.geom.partitionY / 2 };
  const sat = seatFigures(boxes, persons, target, persons.map((_, i) => `p${i}`));
  const figures = [...sat.figures];
  checks.push(
    check(
      "seats",
      tr("Sitzplätze"),
      sat.placed >= persons.length ? "ok" : sat.placed > 0 ? "warn" : "fail",
      tr("{0} von {1} Personen finden einen Sitzplatz (Polster 38–62 cm hoch, 45 cm breit je Person).", sat.placed, persons.length),
    ),
  );
  if (sat.figures.length) {
    // Headroom of the tallest seated person
    let worst: { name: string; free: number; need: number; by: string | null } | null = null;
    sat.figures.forEach((f, i) => {
      const person = persons[i]!;
      const need = sittingHeightMm(person.heightCm);
      const r: R2 = { x0: f.position.x - 100, x1: f.position.x + 100, y0: f.position.y - 100, y1: f.position.y + 100 };
      const roof = roofBy(boxes, r, f.position.z + OVERHEAD, c.ceiling);
      const free = Math.round(roof.z - f.position.z);
      if (!worst || free - need < worst.free - worst.need) worst = { name: person.name, free, need, by: roof.by };
    });
    const w = worst!;
    checks.push(
      check(
        "sitHead",
        tr("Kopffreiheit im Sitzen"),
        w.free >= w.need ? "ok" : w.free >= w.need - 300 ? "warn" : "fail",
        tr("{0}: {1} cm über dem Polster{2}, Sitzhöhe {3} cm.", w.name, cm(w.free), under(w.by), cm(w.need)) + (w.free < w.need && !w.by ? " " + tr("Sitzen mit leicht geneigtem Kopf (Innenhöhe {0} m).", (c.ceiling / 1000).toLocaleString(numberLocale(), { maximumFractionDigits: 2 })) : ""),
      ),
    );
  }
  const sg = seatingGroup(p);
  checks.push(
    sg
      ? check(
          "table",
          tr("Am Tisch essen"),
          sg.distance <= 400 && sg.tableZ - sg.seatZ >= 200 && sg.tableZ - sg.seatZ <= 350 ? "ok" : "warn",
          tr("Tisch {0} cm über dem Sitz (bequem 20–35 cm), {1} cm entfernt.", cm(sg.tableZ - sg.seatZ), cm(sg.distance)),
        )
      : check("table", tr("Am Tisch essen"), "fail", tr("Kein Tisch neben einem Sitzplatz.")),
  );
  const space = spaceAnalysis(p, c.geom);
  checks.push(
    check(
      "move",
      tr("Bewegungsfläche"),
      space.freeFloorM2 >= 0.6 ? "ok" : space.freeFloorM2 >= 0.3 ? "warn" : "fail",
      tr("{0} m² Boden mit 90 cm freier Höhe – umziehen und Sachen holen geht {1}.", fmt(space.freeFloorM2, 2), space.freeFloorM2 >= 0.6 ? tr("bequem") : space.freeFloorM2 >= 0.3 ? tr("knapp") : tr("kaum")),
    ),
  );
  const dog = c.profile.dog;
  if (dog) {
    const r = dogPlaceCheck("dogDay", tr("{0} tagsüber", dog.name), boxes, DOG_DAY, c.ceiling, dog, 600);
    checks.push(r.check);
    if (r.place) {
      const fig = dogFigure("dog", dog.name, r.place, dog);
      figures.push(fig);
      // Feet of the seated people (40 cm in front of the hips) must not stand in the dog's place
      const clash = sat.figures.filter((f) => {
        const a = (f.headingDeg * Math.PI) / 180;
        const fx = f.position.x - Math.sin(a) * 400;
        const fy = f.position.y + Math.cos(a) * 400;
        return r.place!.topZ < f.position.z && fx > r.place!.x0 && fx < r.place!.x1 && fy > r.place!.y0 && fy < r.place!.y1;
      });
      if (clash.length) checks.push(check("dogFeet", tr("{0} und Füße", dog.name), "warn", tr("{0} liegt dort, wo {1} beim Sitzen die Füße hat.", dog.name, clash.map((f) => f.label).join(", "))));
    }
  }
  const blocked = doorIssues(p, c.geom);
  checks.push(check("doors", tr("Türen frei"), blocked ? "fail" : "ok", blocked ? tr("{0} Teile in Tür-Freiräumen.", blocked) : tr("Schiebetür und Hecktüren bleiben frei.")));
  return { scenario: "day", mode: "day", doors: { slide: false, rear: false }, joints: {}, figures, checks };
}

const COOK_NAME = /kochfeld|kocher|induktion|herd/i;
const SINK_NAME = /spüle|spuele/i;
const WATER_NAME = /wasser|kanister/i;
const GREY_WATER = /grau|abwasser/i;

function productKind(n: PartNode) {
  return findProduct(n.productId)?.kind;
}

function cookingScenario(project: Project, c: Ctx): ScenarioResult {
  // Cooking happens by day with the kitchen pulled out: every slide that carries the hob or the sink goes to its maximum
  const p0 = inMode(project, "day");
  const index = indexNodes(p0.nodes);
  const isHob = (n: PartNode) => productKind(n) === "cooking" || (COOK_NAME.test(n.name) && n.category === "solid");
  const kitchenParts = p0.nodes.filter((n): n is PartNode => n.type === "part" && (isHob(n) || productKind(n) === "sink" || SINK_NAME.test(n.name)));
  const joints: Record<string, number> = {};
  for (const k of kitchenParts) {
    let id = k.parentId;
    while (id) {
      const g = index.get(id) as GroupNode | undefined;
      if (!g) break;
      if (g.joint?.type === "prismatic" && !g.joint.modes) joints[g.id] = g.joint.max;
      id = g.parentId;
    }
  }
  for (const n of p0.nodes) if (n.type === "group" && n.joint && joints[n.id] !== undefined) n.joint.value = joints[n.id]!;
  const boxes = worldBoxes(p0, "day");
  const checks: FunctionCheck[] = [];
  const figures: Figure[] = [];
  const persons = c.profile.persons;
  const hob = boxes.find((b) => productKind(b.node) === "cooking") ?? boxes.find((b) => isHob(b.node) && b.node.category !== "panel" && !b.node.isHandle);
  let doors = { slide: false, rear: false };
  if (!hob) {
    checks.push(check("hob", tr("Kochstelle"), "fail", tr("Kein Kochfeld/Kocher im Ausbau (für die Wohnmobil-Zulassung Pflicht).")));
  } else {
    const hx = (hob.min.x + hob.max.x) / 2;
    const hy = (hob.min.y + hob.max.y) / 2;
    const hw = c.geom.usable.clearWidthMax / 2;
    const cook = persons[0]!;
    const H = cook.heightCm * 10;
    // Where the cook stands: behind the van, outside the sliding door, or inside (sitting)
    const where: "rear" | "slide" | "inside" = hob.min.y < 650 ? "rear" : hob.max.x > hw - 600 && c.doors.slide && hy > c.doors.slide.y0 - 200 && hy < c.doors.slide.y1 + 200 ? "slide" : "inside";
    const ground = -c.sillMm;
    let workTop = hob.max.z;
    if (where === "inside") {
      const sat = seatFigures(boxes, [cook], { x: hx, y: hy }, ["p0"]);
      figures.push(...sat.figures);
      checks.push(check("cookPlace", tr("Wo gekocht wird"), "warn", tr("Kochfeld innen – gekocht wird im Sitzen; Dunst und Feuchtigkeit bleiben im Fahrzeug.")));
    } else {
      doors = { slide: where === "slide", rear: where === "rear" };
      const pos = where === "rear" ? { x: hx, y: hob.min.y - 330, z: ground } : { x: hob.max.x + 330, y: hy, z: ground };
      figures.push({ id: "p0", label: tr("{0} ({1} cm)", cook.name, fmt(cook.heightCm)), kind: "person", pose: "stand", heightMm: H, position: pos, headingDeg: where === "rear" ? 0 : 90 });
      // Working height above the road: ideal ≈ 10–15 cm below the elbow (elbow ≈ 63 % of body height)
      const above = workTop - ground;
      const lo = Math.round(H * 0.63 - 300);
      const hi = Math.round(H * 0.63 - 50);
      checks.push(
        check(
          "workHeight",
          tr("Arbeitshöhe für {0}", cook.name),
          above >= lo && above <= hi ? "ok" : above >= lo - 100 && above <= hi + 100 ? "warn" : "fail",
          tr("Kochfeld {0} cm über dem Boden draußen ({1}), angenehm {2}–{3} cm.", cm(above), where === "rear" ? tr("hinter dem Heck") : tr("vor der Schiebetür"), cm(lo), cm(hi)),
        ),
      );
      checks.push(check("cookPlace", tr("Wo gekocht wird"), "ok", where === "rear" ? tr("Draußen am Heck, Hecktüren offen.") : tr("Draußen an der Schiebetür.")));
      workTop = hob.max.z;
    }
    // Free height above the hob for pots and steam
    const outside = hob.max.y <= 0 || hob.min.x >= c.geom.usable.clearWidthMax / 2;
    const free = Math.round(roofOver(boxes, rectOf(hob), hob.max.z, c.ceiling, (b) => b === hob) - workTop);
    checks.push(
      outside
        ? check("hobFree", tr("Platz über dem Kochfeld"), "ok", tr("Kochfeld steht ganz draußen – nach oben frei."))
        : check("hobFree", tr("Platz über dem Kochfeld"), free >= 500 ? "ok" : free >= 300 ? "warn" : "fail", tr("{0} cm frei über dem Kochfeld (Topf + Abstand mind. 50 cm).", cm(free))),
    );
    // Cooler and water within reach of the cook (1 m around the hob)
    const near = (b: WBox) => gapXY(rectOf(hob), rectOf(b)) <= 1000;
    const fresh = (b: WBox) => !GREY_WATER.test(b.node.name);
    const water = boxes.find((b) => productKind(b.node) === "water" && fresh(b)) ?? boxes.find((b) => WATER_NAME.test(b.node.name) && fresh(b) && b.node.category !== "panel");
    checks.push(
      water
        ? check("water", tr("Wasser in Reichweite"), near(water) ? "ok" : "warn", near(water) ? tr("„{0}“ direkt an der Küche.", tr(water.node.name)) : tr("„{0}“ ist {1} cm von der Kochstelle entfernt.", tr(water.node.name), cm(gapXY(rectOf(hob), rectOf(water)))))
        : check("water", tr("Wasser in Reichweite"), "warn", tr("Kein Wasserkanister im Ausbau.")),
    );
    const coolOk = coolerReach(p0, "day", c.ceiling);
    const cooler = boxes.find((b) => productKind(b.node) === "fridge");
    checks.push(
      coolOk === null || !cooler
        ? check("cooler", tr("Kühlbox beim Kochen"), "warn", tr("Keine Kühlbox im Ausbau."))
        : check(
            "cooler",
            tr("Kühlbox beim Kochen"),
            coolOk ? (near(cooler) ? "ok" : "warn") : "fail",
            !coolOk ? tr("Deckel lässt sich tagsüber nicht öffnen.") : near(cooler) ? tr("Deckel frei, neben der Küche.") : tr("Deckel frei, aber {0} cm von der Kochstelle.", cm(gapXY(rectOf(hob), rectOf(cooler)))),
          ),
    );
    // The companion sits inside, the dog lies in its place
    if (persons[1]) {
      const sat = seatFigures(boxes, [persons[1]], { x: hx, y: hy }, ["p1"]);
      figures.push(...sat.figures);
    }
  }
  const dog = c.profile.dog;
  if (dog) {
    const place = dogPlace(boxes, DOG_DAY);
    if (place) figures.push(dogFigure("dog", dog.name, place, dog));
  }
  return { scenario: "cooking", mode: "day", doors, joints, figures, checks };
}

function dogScenario(project: Project, c: Ctx): ScenarioResult {
  const checks: FunctionCheck[] = [];
  const figures: Figure[] = [];
  const dog = c.profile.dog;
  const p = inMode(project, "day");
  const boxes = worldBoxes(p, "day");
  if (!dog) {
    checks.push(check("dog", tr("Hund"), "ok", tr("Kein Hund in den Anforderungen (Generator).")));
    return { scenario: "dog", mode: "day", doors: { slide: false, rear: false }, joints: {}, figures, checks };
  }
  const day = dogPlaceCheck("dogDay", tr("{0} liegt tagsüber ausgestreckt", dog.name), boxes, DOG_DAY, c.ceiling, dog, 600);
  checks.push(day.check);
  const nightBoxes = worldBoxes(inMode(project, "night"), "night");
  checks.push(dogPlaceCheck("dogNight", tr("{0} liegt nachts ausgestreckt", dog.name), nightBoxes, DOG_NIGHT, c.ceiling, dog, 450).check);
  let doors = { slide: true, rear: false };
  if (day.place) {
    const pl = day.place;
    figures.push(dogFigure("dog", dog.name, pl, dog));
    const L = dog.lengthCm * 10;
    const S = dog.shoulderCm * 10;
    // Standing needs the shoulder height plus the head (~ 1.25 × shoulder), turning about 70 % of the lying length
    const stand = Math.round(S * 1.25);
    checks.push(
      check(
        "dogStand",
        tr("{0} kann aufstehen", dog.name),
        day.free >= stand ? "ok" : day.free >= S ? "warn" : "fail",
        tr("{0} cm frei über dem Platz, stehend mit Kopf ca. {1} cm.", cm(day.free), cm(stand)),
      ),
    );
    const w = Math.min(pl.x1 - pl.x0, pl.y1 - pl.y0);
    checks.push(
      check(
        "dogTurn",
        tr("{0} kann sich drehen", dog.name),
        w >= 0.7 * L ? "ok" : w >= 0.55 * L ? "warn" : "fail",
        tr("Schmale Seite {0} cm, zum Drehen ca. {1} cm.", cm(w), cm(0.7 * L)),
      ),
    );
    const dSlide = c.doors.slide ? gapXY(pl, c.doors.slide) : Infinity;
    const dRear = c.doors.rear ? gapXY(pl, c.doors.rear) : Infinity;
    const d = Math.min(dSlide, dRear);
    doors = { slide: dSlide <= dRear, rear: dRear < dSlide };
    // Jump height: place above the road (rear sill + height above the floor sheet)
    const jump = Math.round(pl.topZ + c.sillMm);
    checks.push(
      check(
        "dogDoor",
        tr("{0} steigt selbst ein und aus", dog.name),
        d <= 400 && jump <= 750 ? "ok" : d <= 900 && jump <= 900 ? "warn" : "fail",
        (dSlide <= dRear ? tr("{0} cm bis zur Schiebetür, Sprunghöhe {1} cm.", cm(d), cm(jump)) : tr("{0} cm bis zur Hecköffnung, Sprunghöhe {1} cm.", cm(d), cm(jump))) + (jump > 750 ? tr(" Rampe oder Trittstufe einplanen.") : ""),
      ),
    );
  }
  const air = p.nodes.some((n) => n.type === "part" && (productKind(n) === "vent" || productKind(n) === "window"));
  checks.push(check("dogAir", tr("Frische Luft für {0}", dog.name), air ? "ok" : "warn", air ? tr("Fenster oder Dachhaube vorhanden.") : tr("Kein Ausstellfenster und keine Dachhaube – im Sommer wird es für {0} warm.", dog.name)));
  const gear = p.nodes.some((n) => /napf|futter/i.test(n.name));
  checks.push(check("dogGear", tr("Napf und Futter"), gear ? "ok" : "warn", gear ? tr("Platz für Napf/Futter eingeplant.") : tr("Kein Teil „Napf“ oder „Futter“ – Platz für Futterbox und Wassernapf einplanen.")));
  return { scenario: "dog", mode: "day", doors, joints: {}, figures, checks };
}

/** Runs one scenario of the everyday test on the project. */
export function runScenario(project: Project, geom: VehicleGeometry, profile: EverydayProfile, scenario: Scenario, sillMm = 560): ScenarioResult {
  const I = interiorOf(geom);
  const c: Ctx = { geom, profile, sillMm, ceiling: I.z1, floorZ: I.z0, doors: doorsOf(geom) };
  if (scenario === "night") return nightScenario(project, c);
  if (scenario === "cooking") return cookingScenario(project, c);
  if (scenario === "dog") return dogScenario(project, c);
  return dayScenario(project, c);
}

/** Summary over all checks of a scenario: the worst state and counts. */
export function scenarioSummary(r: ScenarioResult): { state: CheckState; ok: number; warn: number; fail: number } {
  const ok = r.checks.filter((c) => c.state === "ok").length;
  const warn = r.checks.filter((c) => c.state === "warn").length;
  const fail = r.checks.filter((c) => c.state === "fail").length;
  return { state: fail ? "fail" : warn ? "warn" : "ok", ok, warn, fail };
}
