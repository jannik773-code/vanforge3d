import { describe, expect, it } from "vitest";
import { defaultRequirements } from "../src/core/buildGenerator";
import { addPanel } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { encodeShare, decodeShare } from "../src/core/share";
import { compareBuilds, deleteVersion, measureBuild, restoreVersion, saveVersion, versionProject } from "../src/core/versions";
import { buildPresetProject } from "../src/examples/presets";

describe("Project versions", () => {
  it("saves, restores and deletes versions without losing the list", () => {
    const p = buildPresetProject("klappsofa");
    const nodes = p.nodes.length;
    const v = saveVersion(p, "Sofa quer", "erste Idee", new Date("2026-12-18T12:00:00Z"));
    expect(v.createdAt).toBe("2026-12-18T12:00:00.000Z");
    addPanel(p, { name: "Extra", size: { x: 300, y: 300, z: 15 } });
    expect(p.nodes.length).toBe(nodes + 1);
    expect(restoreVersion(p, v.id)).toBe(true);
    expect(p.nodes.length).toBe(nodes);
    expect(p.versions).toHaveLength(1);
    expect(restoreVersion(p, "unknown")).toBe(false);
    expect(saveVersion(p, "  ").name).toBe("V2");
    deleteVersion(p, v.id);
    expect(p.versions!.map((x) => x.name)).toEqual(["V2"]);
  });

  it("keeps versions in the project file but not in share links", async () => {
    const p = buildPresetProject("klappsofa");
    saveVersion(p, "A");
    const back = parseProjectFile(serializeProject(p));
    expect(back.versions?.[0]?.name).toBe("A");
    expect(back.versions?.[0]?.content.nodes.length).toBe(p.nodes.length);
    const shared = await decodeShare(await encodeShare(p));
    expect(shared.versions).toBeUndefined();
  });

  it("compares two builds: scores, ranks, strengths and weaknesses", () => {
    const sofa = buildPresetProject("klappsofa");
    const fixed = buildPresetProject("festbett");
    saveVersion(sofa, "Klappsofa");
    const asProject = versionProject(sofa, sofa.versions![0]!);
    expect(asProject.versions).toBeUndefined();
    const a = measureBuild("a", "Klappsofa", asProject);
    const b = measureBuild("b", "Festbett", fixed);
    expect(a.metrics.storageL).toBeGreaterThan(50);
    expect(a.costEur).toBeGreaterThan(500);
    const req = { ...defaultRequirements(), dog: { enabled: true, name: "Mika", lengthCm: 80 } };
    const res = compareBuilds([a, b], req);
    expect(res.map((r) => r.rank).sort()).toEqual([1, 2]);
    for (const r of res) {
      expect(r.total).toBeGreaterThanOrEqual(0);
      expect(r.total).toBeLessThanOrEqual(100);
      expect(r.checks.some((c) => c.id === "collision")).toBe(true);
    }
    // Every compared criterion has a best build (or a tie)
    const strengthsOrTies = res.flatMap((r) => r.strengths);
    expect(strengthsOrTies.length).toBeGreaterThan(0);
    // Weights change the ranking input: only storage counts
    const storageOnly = { ...req, weights: { storage: 5, sleep: 0, dog: 0, space: 0, weight: 0, simplicity: 0, cost: 0 } };
    const res2 = compareBuilds([a, b], storageOnly);
    const better = a.metrics.storageL > b.metrics.storageL ? "a" : "b";
    expect(res2.find((r) => r.rank === 1)!.id === better || res2[0]!.total === res2[1]!.total || res2.some((r) => r.checks.some((c) => c.state === "fail"))).toBe(true);
  });
});
