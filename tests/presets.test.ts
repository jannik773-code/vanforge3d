import { describe, expect, it } from "vitest";
import { analyzeStatic, motionIssues } from "../src/core/analysis";
import { computeBom } from "../src/core/bom";
import { applyMode } from "../src/core/modes";
import type { GroupNode, LivingMode, PartNode, Project } from "../src/core/model";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { BED_TOP_MAX, NO_BODY_HOLES, NO_ROOF_VENT, PRESETS, STORAGE_PRESETS, SUMMER_PRESETS, buildPresetProject, presetCosts } from "../src/examples/presets";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";
import { indexNodes, worldMatrix } from "../src/core/transforms";
import { Box3, Vector3 } from "three";
import { hasLivingModes, isActiveInMode } from "../src/core/modes";

const geom = (p: Project) => buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);

/** World AABB of all active parts whose name matches the pattern. */
function bounds(p: Project, re: RegExp, mode: LivingMode): Box3 {
  const idx = indexNodes(p.nodes);
  const b = new Box3();
  for (const n of p.nodes) {
    if (n.type !== "part" || !re.test(n.name) || !isActiveInMode(n, idx, mode)) continue;
    const m = worldMatrix(n.id, idx);
    for (const c of [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => new Vector3(x * n.size.x, y * n.size.y, z * n.size.z))))) b.expandByPoint(c.applyMatrix4(m));
  }
  return b;
}

describe.each(PRESETS.map((x) => x.id))("Preset %s", (id) => {
  for (const mode of ["day", "night"] as const) {
    it(`${mode}: no overlaps, no parts in door openings, motion paths clear`, () => {
      const p = buildPresetProject(id, mode);
      const g = geom(p);
      const errors = analyzeStatic(p, g).filter((i) => i.severity === "error");
      expect(errors.map((e) => e.message)).toEqual([]);
      const mot = motionIssues(p, g);
      expect(mot.issues.map((e) => e.message)).toEqual([]);
    });
  }

  it("night: sleeping area at least 1,800 mm long; day: bed retracted", () => {
    const night = buildPresetProject(id, "night");
    const mat = bounds(night, /^Matratze|Rückenpolster \(nachts|Füllpolster|Polster Tischfeld|Sitzpolster$/, "night");
    expect(mat.max.y - mat.min.y).toBeGreaterThanOrEqual(1800);
    // Raised bed (13) and roof tent (15) sleep higher on purpose
    expect(mat.max.z).toBeLessThan(BED_TOP_MAX[id] ?? 560);
  });

  it("mandatory equipment present (induction hob, sink, 10 l water, power station, roof vent, 2 windows)", () => {
    const p = buildPresetProject(id);
    const prod = p.nodes.filter((n): n is PartNode => n.type === "part" && !!n.productId).map((n) => n.productId);
    for (const need of ["induction-1zone-1000", "sink-round-260", "canister-10l", "berger-beps-1200"]) expect(prod).toContain(need);
    // Presets 5 and 11 deliberately need no cut-out in the body (no roof vent, no windows); 15 carries a tent on the roof
    const holes = !NO_BODY_HOLES.includes(id);
    expect(prod.includes("berger-plus-fan-40")).toBe(!NO_ROOF_VENT.includes(id));
    expect(prod.filter((x) => x === "reimo-rw-style-500x300")).toHaveLength(holes ? 2 : 0);
    expect(p.layers.filter((l) => l.enabled).map((l) => l.materialId)).toEqual(expect.arrayContaining(["alubutyl", "armaflex", "felt-light"]));
    expect(p.nodes.some((n) => n.type === "part" && n.materialId === "oak" && /Deckenlamelle/.test(n.name))).toBe(true);
  });

  it("power station sits on a slide (removable, reachable)", () => {
    const p = buildPresetProject(id);
    const ps = p.nodes.find((n) => n.type === "part" && n.productId === "berger-beps-1200")!;
    const parent = p.nodes.find((n) => n.id === ps.parentId) as GroupNode;
    expect(parent.joint?.type).toBe("prismatic");
  });

  it("day/night switches joints; save and open keeps modes", () => {
    const p = buildPresetProject(id, "day");
    const modal = p.nodes.filter((n): n is GroupNode => n.type === "group" && !!n.joint?.modes);
    // Conversion via joints (pull-out, folding backrest) or via relocated parts (cushions, infill boards)
    expect(hasLivingModes(p)).toBe(true);
    const moved = p.nodes.filter((n) => n.modeTransforms);
    applyMode(p, "night");
    for (const n of moved) expect(n.transform).toEqual(n.modeTransforms!.night);
    for (const n of modal) expect(n.joint!.value).toBe(n.joint!.modes!.night);
    const back = parseProjectFile(serializeProject(p));
    expect(back.mode).toBe("night");
    expect(back.nodes.filter((n) => n.modeOnly).length).toBe(p.nodes.filter((n) => n.modeOnly).length);
  });

  it("budget: sum of guide prices ≤ 4,500 € (storage ≤ 4,850 €, summer ≤ 5,400 €, roof tent ≤ 6,600 €); BOM counts cushions only once", () => {
    const cap = id === "dachzelt" ? 6600 : SUMMER_PRESETS.includes(id) ? 5400 : STORAGE_PRESETS.includes(id) ? 4850 : 4500;
    expect(presetCosts(id).total).toBeLessThanOrEqual(cap);
    const bom = computeBom(buildPresetProject(id));
    expect(bom.rows.some((r) => /Sitzpolster Sofa|Rückenpolster vorne/.test(r.name))).toBe(false);
  });
});

describe("Dog", () => {
  it("preset 1: front floor is free during the day (≥ 1,000 mm to the cargo boundary)", () => {
    const p = buildPresetProject("klappsofa", "day");
    const idx = indexNodes(p.nodes);
    let maxY = 0;
    for (const n of p.nodes) {
      if (n.type !== "part" || /Hundematte|Tisch|Deckenlamelle|LED|Dachhaube|Fliegengitter|Fenster|Ausstellfenster/.test(n.name) || !isActiveInMode(n, idx, "day")) continue;
      const m = worldMatrix(n.id, idx);
      const b = new Box3().setFromPoints([new Vector3(0, 0, 0).applyMatrix4(m), new Vector3(n.size.x, n.size.y, n.size.z).applyMatrix4(m)]);
      if (b.min.z < 300) maxY = Math.max(maxY, b.max.y);
    }
    expect(2167 - maxY).toBeGreaterThanOrEqual(1000);
  });
});

describe("New presets 4–6", () => {
  it("preset 4: fixed bed for two (same mattress in both modes, at least 1.29 m wide), cool box present", () => {
    const day = buildPresetProject("festbett", "day");
    const night = buildPresetProject("festbett", "night");
    const md = bounds(day, /^Matratze/, "day");
    const mn = bounds(night, /^Matratze/, "night");
    expect(md.equals(mn)).toBe(true);
    expect(mn.max.x - mn.min.x).toBeGreaterThanOrEqual(1290);
    expect(day.nodes.some((n) => n.type === "part" && n.productId === "dometic-cff-12")).toBe(true);
  });

  it("preset 5: total clearly below the fixed builds", () => {
    expect(presetCosts("boxen").total).toBeLessThan(presetCosts("klappsofa").total - 800);
  });

  it("preset 6: table top becomes infill board at night (same board, different position)", () => {
    const p = buildPresetProject("baenke", "day");
    const t = p.nodes.find((n) => n.name.startsWith("Tischplatte Eiche = Einlegeplatte"))!;
    const zDay = t.transform.position.z;
    applyMode(p, "night");
    expect(t.transform.position.z).toBeLessThan(zDay - 250);
  });
});

describe("Day/night for custom builds", () => {
  it("remembers position per mode and restores it on switching", () => {
    const p = buildPresetProject("klappsofa", "day");
    const part = p.nodes.find((n) => n.type === "part" && !n.modeOnly)!;
    part.modeTransforms = { day: structuredClone(part.transform), night: structuredClone(part.transform) };
    const dayPos = { ...part.transform.position };
    applyMode(p, "night");
    part.transform.position.z += 100;
    applyMode(p, "day");
    expect(part.transform.position).toEqual(dayPos);
    applyMode(p, "night");
    expect(part.transform.position.z).toBeCloseTo(dayPos.z + 100);
  });
});

/** Names of active parts in `mode` that reach into the space above a mat (its footprint, from its top up to `clear` mm). */
function intrudersAbove(p: Project, mat: Box3, clear: number, mode: LivingMode): string[] {
  const idx = indexNodes(p.nodes);
  const space = new Box3(new Vector3(mat.min.x + 1, mat.min.y + 1, mat.max.z + 1), new Vector3(mat.max.x - 1, mat.max.y - 1, mat.max.z + clear));
  const out: string[] = [];
  for (const n of p.nodes) {
    if (n.type !== "part" || /^Hundeplatz/.test(n.name) || !isActiveInMode(n, idx, mode)) continue;
    const m = worldMatrix(n.id, idx);
    const b = new Box3().setFromPoints([new Vector3(0, 0, 0).applyMatrix4(m), new Vector3(n.size.x, n.size.y, n.size.z).applyMatrix4(m)]);
    if (b.intersectsBox(space)) out.push(n.name);
  }
  return out;
}

describe.each([...STORAGE_PRESETS, ...SUMMER_PRESETS])("Dog places in layout %s", (id) => {
  it("day: a mat of at least 0.35 m² (shortest side ≥ 450 mm) with ≥ 600 mm free above it", () => {
    const p = buildPresetProject(id, "day");
    const mat = bounds(p, /^Hundeplatz Tag/, "day");
    expect(mat.isEmpty()).toBe(false);
    const w = mat.max.x - mat.min.x;
    const l = mat.max.y - mat.min.y;
    expect(Math.min(w, l)).toBeGreaterThanOrEqual(450);
    expect(w * l).toBeGreaterThanOrEqual(350_000);
    expect(intrudersAbove(p, mat, 600, "day")).toEqual([]);
    expect(bounds(p, /^Hundeplatz Nacht/, "day").isEmpty()).toBe(true);
  });

  it("night: a dog bed of at least 450 × 450 mm with ≥ 450 mm free above it", () => {
    const p = buildPresetProject(id, "night");
    const bed = bounds(p, /^Hundeplatz Nacht/, "night");
    expect(bed.isEmpty()).toBe(false);
    expect(Math.min(bed.max.x - bed.min.x, bed.max.y - bed.min.y)).toBeGreaterThanOrEqual(450);
    expect(intrudersAbove(p, bed, 450, "night")).toEqual([]);
    expect(bounds(p, /^Hundeplatz Tag/, "night").isEmpty()).toBe(true);
  });

  it("adds storage: cab net always", () => {
    const p = buildPresetProject(id);
    expect(p.nodes.some((n) => n.type === "group" && /Gepäcknetz im Fahrerhaus/.test(n.name))).toBe(true);
  });
});

describe.each([...STORAGE_PRESETS])("Storage preset %s", (id) => {
  it("taper lockers only where the body may be drilled", () => {
    const p = buildPresetProject(id);
    expect(p.nodes.some((n) => n.type === "group" && /^Dachkantenschrank/.test(n.name))).toBe(!NO_BODY_HOLES.includes(id));
  });
});

describe.each([...SUMMER_PRESETS])("Summer preset %s", (id) => {
  for (const mode of ["day", "night"] as const) {
    it(`${mode}: compressor cooler box reachable (lid free or on a pull-out)`, () => {
      const p = buildPresetProject(id, mode);
      const idx = indexNodes(p.nodes);
      const cool = p.nodes.find((n): n is PartNode => n.type === "part" && n.productId === "dometic-cff-12" && isActiveInMode(n, idx, mode));
      expect(cool).toBeDefined();
      const parent = idx.get(cool!.parentId!) as GroupNode;
      if (parent.joint?.type === "prismatic") return; // pull-out: its path is covered by the motion check
      const box = bounds(p, /^Kühlbox Dometic CFF 12/, mode);
      expect(intrudersAbove(p, box, 350, mode)).toEqual([]);
    });
  }

  it("sleeps two adults: night bed at least 1,270 mm wide over its whole length", () => {
    const p = buildPresetProject(id, "night");
    const mat = bounds(p, /^Matratze/, "night");
    expect(mat.max.x - mat.min.x).toBeGreaterThanOrEqual(1270);
  });
});
