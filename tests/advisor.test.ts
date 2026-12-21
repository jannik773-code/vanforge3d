import { describe, expect, it } from "vitest";
import { advisorInstructions, applyProposal, compareBuilds, measureBuild, parseProposal, planningReview, stripProposal } from "../src/core/advisor";
import { buildAiContext } from "../src/core/aiContext";
import { defaultRequirements } from "../src/core/buildGenerator";
import { defaultEverydaySettings, profileFrom } from "../src/core/everydayTest";
import type { GroupNode } from "../src/core/model";
import { conceptGeometry } from "../src/examples/concepts";
import { buildPresetProject } from "../src/examples/presets";

const geom = conceptGeometry();
const profile = profileFrom({ ...defaultRequirements(), dog: { enabled: true, name: "Mika", lengthCm: 80 } }, defaultEverydaySettings());
const block = (json: unknown) => "Hier mein Vorschlag.\n\n```vanforge\n" + JSON.stringify(json) + "\n```\n";

describe("AI build advisor", () => {
  it("parses the proposal block and strips it from the answer", () => {
    const text = block({ title: "Bett breiter", ops: [{ op: "move", id: "a", dy: -100 }] });
    const r = parseProposal(text);
    expect(r.error).toBeNull();
    expect(r.proposal).toEqual({ title: "Bett breiter", ops: [{ op: "move", id: "a", dy: -100 }] });
    expect(stripProposal(text)).toBe("Hier mein Vorschlag.");
    expect(parseProposal("Nur Text.")).toEqual({ proposal: null, error: null });
    expect(parseProposal("```vanforge\n{oops\n```").error).toMatch(/JSON/);
    expect(parseProposal(block({ ops: [{ op: "explode", id: "a" }] })).error).toMatch(/Format/);
  });

  it("applies kit operations on a copy: add a bed, change its parameters, clamp to the ranges", () => {
    const base = buildPresetProject("klappsofa", "day");
    const before = structuredClone(base);
    const added = applyProposal(base, { title: "t", ops: [{ op: "addFurniture", type: "slatBed", values: { length: 1900 } }] }, geom);
    expect(base).toEqual(before); // the original stays untouched
    expect(added.results.every((r) => r.ok)).toBe(true);
    const bed = added.project.nodes.find((n): n is GroupNode => n.type === "group" && n.furniture?.type === "slatBed")!;
    const parts = added.project.nodes.filter((n) => n.parentId === bed.id).length;
    expect(parts).toBeGreaterThan(0);
    const changed = applyProposal(added.project, { title: "t", ops: [{ op: "setParams", id: bed.id, values: { width: 99999, nonsense: 1 } }] }, geom);
    const bed2 = changed.project.nodes.find((n) => n.id === bed.id) as GroupNode;
    expect(bed2.furniture!.values.width).toBe(2000);
    expect(changed.results[0]!.text).toMatch(/begrenzt/);
    expect(changed.results[0]!.text).toMatch(/nonsense/);
  });

  it("refuses what the engine owns: unknown ids, resizing or deleting generated parts", () => {
    const base = buildPresetProject("klappsofa", "day");
    const added = applyProposal(base, { title: "t", ops: [{ op: "addFurniture", type: "storageBench" }] }, geom).project;
    const bench = added.nodes.find((n) => n.type === "group" && n.furniture)!;
    const child = added.nodes.find((n) => n.parentId === bench.id && n.type === "part")!;
    const r = applyProposal(
      added,
      {
        title: "t",
        ops: [
          { op: "move", id: "missing", dx: 10 },
          { op: "resize", id: child.id, axis: "x", value: 300 },
          { op: "delete", id: child.id },
          { op: "setMaterial", id: bench.id, materialId: "no-such-material" },
          { op: "move", id: bench.id, dy: 100 },
        ],
      },
      geom,
    );
    expect(r.results.map((x) => x.ok)).toEqual([false, false, false, false, true]);
    const moved = r.project.nodes.find((n) => n.id === bench.id)!;
    expect(moved.transform.position.y).toBe(bench.transform.position.y + 100);
  });

  it("measures before and after with the engine", () => {
    const base = buildPresetProject("boxenstau", "day");
    const top = base.nodes.find((n) => n.parentId === null && n.type === "group" && /Box/i.test(n.name))!;
    const after = applyProposal(base, { title: "t", ops: [{ op: "delete", id: top.id }] }, geom).project;
    const d = compareBuilds(measureBuild(base, geom, profile), measureBuild(after, geom, profile));
    expect(d.map((x) => x.id)).toEqual(["conflicts", "storage", "floor", "weight", "bed", "everydayFail", "everydayWarn"]);
    expect(d.find((x) => x.id === "weight")!.trend).toBe(1); // lighter
  });

  it("gives the model ids, kit parameters and materials; reviews offline", () => {
    const p = buildPresetProject("klappsofa", "day");
    const ctx = buildAiContext({ project: p, measurements: new Map(), geometry: geom, issues: [], selection: [] });
    expect(ctx).toMatch(/\[id [^\]]+\]/);
    const instr = advisorInstructions(p);
    expect(instr).toContain("slatBed");
    expect(instr).toContain("```vanforge");
    expect(instr).toContain(p.materials[0]!.id);
    const review = planningReview(p, geom, profile);
    expect(review).toContain("Planungsprüfung");
    expect(review).toContain("Nacht");
  });
});
