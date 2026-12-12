import { describe, expect, it } from "vitest";
import { buildPresetProject, PRESETS } from "../src/examples/presets";
import { animationLength, generateModeAnimation, modeAnimationOutdated } from "../src/core/modeAnimation";
import { applyMode, splitModeEdit } from "../src/core/modes";
import { createProject } from "../src/core/project";
import type { PartNode, Project } from "../src/core/model";

const name = (p: Project, id: string) => p.nodes.find((n) => n.id === id)?.name;

describe("Umbau-Animation", () => {
  it("alle Presets haben eine Animation in beiden Richtungen", () => {
    for (const info of PRESETS) {
      const p = buildPresetProject(info.id);
      expect(p.modeAnimation, info.id).toBeTruthy();
      expect(p.modeAnimation!.dayToNight.length, info.id).toBeGreaterThan(0);
      expect(p.modeAnimation!.nightToDay.length, info.id).toBeGreaterThan(0);
      expect(modeAnimationOutdated(p), info.id).toBe(false);
      if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.VF_PRINT)
        for (const dir of ["dayToNight", "nightToDay"] as const) {
          console.log(`\n${info.id} ${dir} ${animationLength(p.modeAnimation![dir])} ms`);
          for (const s of p.modeAnimation![dir]) console.log(`  ${s.start}+${s.duration} ${s.kind}${s.lift ? ` lift ${s.lift}` : ""} ${name(p, s.nodeId)}`);
        }
    }
  });

  it("Phasen: erst ausblenden, dann bewegen, dann einblenden", () => {
    const p = buildPresetProject("baenke");
    const st = p.modeAnimation!.dayToNight;
    const outEnd = Math.max(...st.filter((s) => s.kind === "out").map((s) => s.start));
    const move = st.find((s) => s.kind === "move")!;
    const firstIn = Math.min(...st.filter((s) => s.kind === "in").map((s) => s.start));
    expect(move.start).toBeGreaterThan(outEnd);
    expect(firstIn).toBeGreaterThanOrEqual(move.start + move.duration - 100);
  });

  it("Stapel: im Preset Boxen wird Klappteil 2 vor Klappteil 1 heruntergenommen und danach zuerst Klappteil 1 gestapelt", () => {
    const p = buildPresetProject("boxen");
    const id = (needle: string) => p.nodes.find((n) => n.name.startsWith(needle))!.id;
    const k1 = id("Klappteil 1");
    const k2 = id("Klappteil 2");
    const at = (dir: "dayToNight" | "nightToDay", nid: string) => p.modeAnimation![dir].find((s) => s.nodeId === nid)!.start;
    expect(at("dayToNight", k2)).toBeLessThan(at("dayToNight", k1));
    expect(at("nightToDay", k1)).toBeLessThan(at("nightToDay", k2));
  });
});

describe("Tag und Nacht getrennt bearbeiten", () => {
  const base = () => {
    const p = createProject("t");
    const part: PartNode = {
      id: "p1", type: "part", name: "Platte", parentId: null, partNo: "P-1", category: "panel",
      transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, size: { x: 500, y: 400, z: 18 },
      thicknessAxis: "z", materialId: "birch", grain: "length", edges: { front: false, back: false, left: false, right: false }, visible: true, locked: false,
    };
    p.nodes.push(part);
    p.mode = "night";
    return p;
  };
  it("verschieben gilt nur im aktuellen Modus", () => {
    const before = base();
    const after = structuredClone(before);
    after.nodes[0]!.transform.position.z = 400;
    splitModeEdit(before, after);
    const n = after.nodes[0]!;
    expect(n.modeTransforms?.day?.position.z).toBe(0);
    expect(n.modeTransforms?.night?.position.z).toBe(400);
    applyMode(after, "day");
    expect(after.nodes[0]!.transform.position.z).toBe(0);
    const anim = generateModeAnimation(after);
    expect(anim.dayToNight.map((s) => s.kind)).toEqual(["move"]);
  });
  it("neu = nur in diesem Modus, löschen = bleibt im anderen", () => {
    const before = base();
    const after = structuredClone(before);
    after.nodes.push({ ...structuredClone(after.nodes[0]!), id: "p2", name: "Neu" });
    after.nodes.splice(0, 1);
    splitModeEdit(before, after);
    expect(after.nodes.find((n) => n.id === "p2")?.modeOnly).toBe("night");
    expect(after.nodes.find((n) => n.id === "p1")?.modeOnly).toBe("day");
    const anim = generateModeAnimation(after);
    expect(anim.dayToNight.map((s) => s.kind).sort()).toEqual(["in", "out"]);
  });
});
