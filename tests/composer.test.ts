import { describe, expect, it } from "vitest";
import { defaultRequirements, generateConcepts, geometryChecks, measureConcept, type BuildRequirements, type ConceptMetrics } from "../src/core/buildGenerator";
import { bedLengthFor, buildComposed, composedCandidates, composedSpecs, minSofaDepth } from "../src/examples/composer";
import { conceptGeometry, presetCandidates } from "../src/examples/concepts";
import type { GroupNode } from "../src/core/model";

const geom = conceptGeometry();
const req = (patch: Partial<BuildRequirements> = {}): BuildRequirements => ({ ...defaultRequirements(), dog: { enabled: true, name: "Mika", lengthCm: 80 }, ...patch });
/** The owner's settings from the report: 3,500 € budget, pull-out bed wanted, no roof tent. */
const owner = req({ budgetEur: 3500, bedSystem: "pullout", roofTent: false, weights: { storage: 4, sleep: 4, dog: 4, space: 2, weight: 1, simplicity: 3, cost: 3 } });
const cache = new Map<string, ConceptMetrics>();

describe("layout composer", () => {
  it("derives the sizes from the requirements", () => {
    expect(bedLengthFor(req())).toBe(1880);
    expect(bedLengthFor(req({ sleeperHeightCm: 160 }))).toBe(1800);
    expect(minSofaDepth(1880)).toBe(1040);
    const tall = composedSpecs(req({ sleeperHeightCm: 192 }));
    expect(tall.every((s) => s.bedLength === 2020)).toBe(true);
    // a different dog or sleeper gives different candidates (the metrics cache is keyed by id)
    const ids = (r: BuildRequirements) => composedCandidates(r).map((c) => c.id);
    expect(ids(req({ sleeperHeightCm: 192 }))).not.toEqual(ids(req()));
    expect(ids(req({ dog: { enabled: true, name: "Mika", lengthCm: 95 } }))).not.toEqual(ids(req()));
  });

  it("is deterministic: same requirements, same candidates, costs and part sizes", () => {
    const a = composedCandidates(req());
    const b = composedCandidates(req());
    expect(a.map((c) => [c.id, c.costEur])).toEqual(b.map((c) => [c.id, c.costEur]));
    const size = (s: (typeof a)[number]) => s.build("night").nodes.flatMap((n) => (n.type === "part" ? [`${n.name}|${n.size.x}|${n.size.y}|${n.size.z}`] : [])).sort();
    expect(size(a[0]!)).toEqual(size(b[0]!));
  });

  it("builds with kit furniture: the parts regenerate from their parameters", () => {
    const p = buildComposed(composedSpecs(req())[0]!);
    const kits = p.nodes.filter((n): n is GroupNode => n.type === "group" && !!n.furniture).map((g) => g.furniture!.type);
    expect(kits.sort()).toEqual(["rearKitchen", "slatBed"]);
    const bench = buildComposed(composedSpecs(req()).find((s) => s.plan === "querbank")!);
    expect(bench.nodes.some((n) => n.type === "group" && n.furniture?.type === "storageBench")).toBe(true);
    expect(p.meta.notes).toContain("Werkbank");
  });

  for (const [name, r] of [
    ["default", req()],
    ["tall sleeper, big dog", req({ sleeperHeightCm: 192, dog: { enabled: true, name: "Bruno", lengthCm: 95 } })],
    ["short sleeper, no dog, no holes", req({ sleeperHeightCm: 160, dog: { enabled: false, name: "Mika", lengthCm: 80 }, bodyHoles: false })],
  ] as const)
    it(`every composed layout passes collision, motion and door checks (${name})`, () => {
      const cands = composedCandidates(r);
      expect(cands.length).toBeGreaterThanOrEqual(6);
      for (const c of cands) {
        for (const ch of geometryChecks(c, geom)) expect(ch.state, `${c.id}: ${ch.detail}`).toBe("ok");
        const m = measureConcept(c, geom);
        expect(m.bed!.length, c.id).toBeGreaterThanOrEqual(bedLengthFor(r) - 1);
        expect(m.bed!.width, c.id).toBeGreaterThan(1500);
        expect(m.seating, c.id).toBe(true);
        if (r.dog.enabled) expect(m.dogNight, c.id).not.toBeNull();
        if (!r.bodyHoles) expect(c.bodyHoles).toBe(false);
      }
    }, 60_000);

  it("owner's settings: new layouts instead of only presets 5 and 11, three different concepts", () => {
    const r = generateConcepts(owner, [...presetCandidates(), ...composedCandidates(owner)], geom, { cache });
    expect(r.concepts).toHaveLength(3);
    const ids = r.concepts.map((c) => c.candidate.id);
    expect(ids.filter((id) => id === "boxen" || id === "boxenstau").length).toBeLessThanOrEqual(1);
    expect(r.concepts.filter((c) => c.candidate.composed).length).toBeGreaterThanOrEqual(1);
    // the preferred bed system comes first, the alternatives use other bed systems
    expect(r.concepts[0]!.candidate.bedSystem).toBe("pullout");
    expect(new Set(r.concepts.map((c) => c.candidate.bedSystem)).size).toBe(3);
    for (const c of r.concepts) for (const id of ["collision", "motion", "doors"]) expect(c.checks.find((x) => x.id === id)?.state, `${c.candidate.id} ${id}`).toBe("ok");
  }, 60_000);
});
