import { describe, expect, it } from "vitest";
import {
  CRITERIA,
  defaultRequirements,
  dogFit,
  generateConcepts,
  measureConcept,
  normalizeRequirements,
  scoreConcept,
  spaceAnalysis,
  weightedTotal,
  type BuildRequirements,
  type ConceptMetrics,
} from "../src/core/buildGenerator";
import { createProject } from "../src/core/project";
import type { GroupNode, PartNode, Project } from "../src/core/model";
import { conceptGeometry, presetCandidates, PRESET_BED_SYSTEM } from "../src/examples/concepts";
import { PRESETS } from "../src/examples/presets";

const candidates = presetCandidates();
const geom = conceptGeometry();
const byId = (id: string) => candidates.find((c) => c.id === id)!;
const cache = new Map<string, ConceptMetrics>();
const req = (patch: Partial<BuildRequirements> = {}): BuildRequirements => ({ ...defaultRequirements(), dog: { enabled: true, name: "Mika", lengthCm: 80 }, ...patch });

function part(p: Project, parentId: string | null, name: string, min: [number, number, number], size: [number, number, number]): PartNode {
  const n: PartNode = {
    id: `p${p.nodes.length}`,
    type: "part",
    name,
    parentId,
    partNo: `P-${p.nodes.length}`,
    category: "panel",
    size: { x: size[0], y: size[1], z: size[2] },
    thicknessAxis: "z",
    materialId: "poplar",
    grain: "none",
    edges: { front: false, back: false, left: false, right: false },
    transform: { position: { x: min[0], y: min[1], z: min[2] }, rotation: { x: 0, y: 0, z: 0 } },
    visible: true,
    locked: false,
  };
  p.nodes.push(n);
  return n;
}

function group(p: Project, name: string): GroupNode {
  const g: GroupNode = { id: `g${p.nodes.length}`, type: "group", name, parentId: null, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, visible: true, locked: false };
  p.nodes.push(g);
  return g;
}

describe("requirements", () => {
  it("defaults are neutral (no dog) and survive a round trip", () => {
    const d = defaultRequirements();
    expect(d.persons).toBe(2);
    expect(d.dog).toEqual({ enabled: false, name: "Hund", lengthCm: 80 });
    expect(normalizeRequirements(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  it("normalising repairs missing and out-of-range values", () => {
    const r = normalizeRequirements({ persons: 7, sleeperHeightCm: 999, bedSystem: "hammock", weights: { storage: 9 }, dog: { name: "  " } });
    expect(r.persons).toBe(2);
    expect(r.sleeperHeightCm).toBe(210);
    expect(r.bedSystem).toBe("any");
    expect(r.weights.storage).toBe(5);
    expect(r.weights.cost).toBe(defaultRequirements().weights.cost);
    expect(r.dog.name).toBe("Hund");
    expect(normalizeRequirements(null)).toEqual(defaultRequirements());
  });
});

describe("space analysis", () => {
  it("counts the empty volume inside a closed box as storage, not the air under a high shelf", () => {
    const p = createProject();
    const z0 = geom.usable.finishedFloorZ;
    // closed box 800 × 500 × 400 (15 mm panels) on the floor
    const g = group(p, "Box");
    part(p, g.id, "Boden", [-400, 600, z0], [800, 500, 15]);
    part(p, g.id, "Deckel", [-400, 600, z0 + 385], [800, 500, 15]);
    part(p, g.id, "Seite links", [-400, 600, z0 + 15], [15, 500, 370]);
    part(p, g.id, "Seite rechts", [385, 600, z0 + 15], [15, 500, 370]);
    const inner = (770 * 500 * 370) / 1e6;
    const a = spaceAnalysis(p, geom);
    expect(a.storageL).toBeGreaterThan(inner * 0.6);
    expect(a.storageL).toBeLessThan(inner * 1.25);
    // a shelf high up adds only its own small volume
    const s = group(p, "Regal");
    part(p, s.id, "Regalboden", [-400, 1500, 1000], [800, 300, 15]);
    expect(spaceAnalysis(p, geom).storageL - a.storageL).toBeLessThan(5);
  });

  it("free floor shrinks when a tall cabinet stands on it; thin floor mats do not count", () => {
    const p = createProject();
    const z0 = geom.usable.finishedFloorZ;
    const empty = spaceAnalysis(p, geom).freeFloorM2;
    part(p, null, "Mika-Platz Tag: Matte", [-300, 1500, z0], [600, 800, 20]);
    expect(spaceAnalysis(p, geom).freeFloorM2).toBe(empty);
    part(p, null, "Schrank", [-781, 1000, z0], [500, 1000, 1000]);
    expect(empty - spaceAnalysis(p, geom).freeFloorM2).toBeCloseTo(0.5, 1);
  });
});

describe("scoring", () => {
  it("dog fit: stretched out, curled up, too small, too low", () => {
    expect(dogFit({ l: 900, w: 450, free: 700 }, 80, 600)).toBe(1);
    expect(dogFit({ l: 760, w: 460, free: 570 }, 80, 450)).toBe(0.6);
    expect(dogFit({ l: 480, w: 455, free: 600 }, 80, 450)).toBe(0);
    expect(dogFit({ l: 900, w: 450, free: 300 }, 80, 450)).toBe(0);
    expect(dogFit(null, 80, 450)).toBe(0);
  });

  it("weights decide: storage-only ranks the most storage first, ignoring a criterion removes it", () => {
    const m = measureConcept(byId("hochbett"), geom);
    const s = scoreConcept(m, req());
    for (const c of CRITERIA) expect(s[c]).toBeGreaterThanOrEqual(0), expect(s[c]).toBeLessThanOrEqual(100);
    const only = (c: (typeof CRITERIA)[number]) => req({ weights: Object.fromEntries(CRITERIA.map((k) => [k, k === c ? 5 : 0])) as BuildRequirements["weights"] });
    expect(weightedTotal(s, only("storage"))).toBe(s.storage);
    expect(weightedTotal(s, req({ dog: { enabled: false, name: "Mika", lengthCm: 80 } }))).not.toBeNaN();
  });
});

describe("generator", () => {
  it("every preset has a bed system", () => {
    for (const p of PRESETS) expect(PRESET_BED_SYSTEM[p.id]).toBeDefined();
  });

  it("measures real values on the presets", () => {
    const hoch = measureConcept(byId("hochbett"), geom);
    const klapp = measureConcept(byId("klappsofa"), geom);
    // the raised bed's garage holds far more than the pull-out bed's rear module
    expect(hoch.storageL).toBeGreaterThan(klapp.storageL + 150);
    expect(hoch.headroomMm!).toBeLessThan(klapp.headroomMm!);
    expect(hoch.cooler).toEqual({ day: true, night: true });
    expect(klapp.bed!.length).toBeGreaterThanOrEqual(1800);
    // the dog's bed in the cab is not part of the people's bed
    const quer = measureConcept(byId("querstau"), geom);
    expect(quer.bed!.length).toBeLessThan(2200);
    expect(quer.dogNight).not.toBeNull();
    const zelt = measureConcept(byId("dachzelt"), geom);
    expect(zelt.headroomMm).toBeNull();
  });

  it("default requirements: three concepts with different bed systems, all geometry checks pass", () => {
    const r = generateConcepts(req(), candidates, geom, { cache });
    expect(r.concepts).toHaveLength(3);
    expect(new Set(r.concepts.map((c) => c.candidate.bedSystem)).size).toBe(3);
    for (const c of r.concepts) {
      for (const id of ["collision", "motion", "doors"]) expect(c.checks.find((x) => x.id === id)?.state).toBe("ok");
      expect(c.checks.find((x) => x.id === "dogNight")?.state).not.toBe("fail");
      expect(c.total).toBeGreaterThan(0);
    }
    // the roof tent is far over the default budget
    expect(r.excluded.map((e) => e.id)).toContain("dachzelt");
  }, 60_000);

  it("hard requirements filter: no holes in the body leaves only the modular boxes", () => {
    const r = generateConcepts(req({ bodyHoles: false }), candidates, geom, { cache, geometryChecks: false });
    expect(r.concepts.map((c) => c.candidate.id).sort()).toEqual(["boxen", "boxenstau"]);
    expect(r.excluded.length).toBe(candidates.length - 2);
  });

  it("a preferred bed system comes first; the alternatives differ", () => {
    const r = generateConcepts(req({ bedSystem: "raised" }), candidates, geom, { cache, geometryChecks: false });
    expect(r.concepts[0]!.candidate.id).toBe("hochbett");
    expect(r.concepts.slice(1).every((c) => c.candidate.bedSystem !== "raised")).toBe(true);
  });

  it("weights change the ranking", () => {
    const storage = generateConcepts(req({ weights: { storage: 5, sleep: 0, dog: 0, space: 0, weight: 0, simplicity: 0, cost: 0 } }), candidates, geom, { cache, geometryChecks: false });
    const cheap = generateConcepts(req({ weights: { storage: 0, sleep: 0, dog: 0, space: 0, weight: 0, simplicity: 0, cost: 5 } }), candidates, geom, { cache, geometryChecks: false });
    expect(storage.concepts[0]!.candidate.id).not.toBe(cheap.concepts[0]!.candidate.id);
    expect(cheap.concepts[0]!.candidate.bedSystem).toBe("modular");
    const best = Math.max(...storage.concepts.map((c) => c.metrics.storageL));
    expect(storage.concepts[0]!.metrics.storageL).toBe(best);
  });

  it("a big dog that does not fit any night place shows up as failed check", () => {
    const r = generateConcepts(req({ dog: { enabled: true, name: "Bruno", lengthCm: 120 } }), candidates, geom, { cache, geometryChecks: false });
    for (const c of r.concepts) expect(c.checks.find((x) => x.id === "dogNight")?.state).toBe("fail");
    expect(r.concepts[0]!.checks.find((x) => x.id === "dogNight")?.title).toContain("Bruno");
  });
});
