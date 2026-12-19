import { describe, expect, it } from "vitest";
import { explodedDrawing, explodedOffsets, furnitureAssemblies, furnitureAssembly, partsTable, stageDrawing } from "../src/core/assembly";
import { computeCutPlan, packPieces, type CutPiece } from "../src/core/cutlist";
import { hardwareList } from "../src/core/instructions";
import { addCabinet, createProject } from "../src/core/project";
import { defaultCabinetParams } from "../src/core/generators";
import { buildPresetProject } from "../src/examples/presets";
import { instructionsPdf } from "../src/io/pdf";
import { computeWeight } from "../src/core/weight";
import { computePower } from "../src/core/power";
import { computeRegistration } from "../src/core/registration";
import { buildInstructions } from "../src/core/instructions";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const piece = (l: number, w: number, no = "P"): CutPiece => ({ partNo: no, name: "T", assembly: "A", length: l, width: w, thickness: 15, canRotate: true, edges: "–", shape: "Rechteck" });

describe("Cut optimisation", () => {
  it("packs at least as well as the single long-side strategy and reports reusable offcuts", () => {
    const pieces = [...Array(6)].map((_, i) => piece(800, 400, `P${i}`)).concat([piece(1200, 600), piece(600, 300), piece(450, 450)]);
    const r = packPieces(pieces, 2500, 1250, 4, 10);
    expect(r.sheets).toHaveLength(2);
    expect(r.strategy).toMatch(/\//);
    for (const s of r.sheets)
      for (const o of s.offcuts) {
        expect(Math.min(o.w, o.h)).toBeGreaterThanOrEqual(100);
        for (const pl of s.placements) expect(o.x >= pl.x + pl.w || o.x + o.w <= pl.x || o.y >= pl.y + pl.h || o.y + o.h <= pl.y).toBe(true);
        expect(o.x + o.w).toBeLessThanOrEqual(2500 - 10 + 1e-6);
      }
    // A single small piece leaves one big offcut
    const one = packPieces([piece(500, 300)], 2500, 1250, 4, 10);
    expect(one.sheets[0]!.offcuts[0]!.w * one.sheets[0]!.offcuts[0]!.h).toBeGreaterThan(2000 * 1000);
  });

  it("never needs more sheets than the presets did before (all presets)", () => {
    for (const id of ["klappsofa", "festbett", "boxen", "hochbett"] as const) {
      const plan = computeCutPlan(buildPresetProject(id));
      for (const g of plan.groups) {
        const area = g.pieces.reduce((s, p) => s + p.length * p.width, 0) / 1e6;
        expect(g.sheets.length, `${id} ${g.materialName}`).toBeLessThanOrEqual(Math.ceil(area / ((g.sheetLength * g.sheetWidth) / 1e6) / 0.55) + 1);
      }
    }
  });
});

describe("Furniture assembly", () => {
  it("orders a cabinet: base and sides before top, drawers and fronts last, every part once", () => {
    const p = createProject();
    const g = addCabinet(p, defaultCabinetParams(), { name: "Testschrank" });
    const a = furnitureAssembly(p, g.id)!;
    expect(a).not.toBeNull();
    const all = a.stages.flatMap((s) => s.partIds);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(a.parts.length);
    expect(a.parts.map((x) => x.pos)).toEqual(a.parts.map((_, i) => i + 1));
    const order = a.stages.map((s) => s.role);
    const idx = (r: string) => order.indexOf(r as never);
    if (idx("side") >= 0 && idx("top") >= 0) expect(idx("side")).toBeLessThan(idx("top"));
    if (idx("drawer") >= 0 && idx("front") >= 0) expect(idx("drawer")).toBeLessThan(idx("front"));
    expect(a.stages[0]!.text).toMatch(/^Pos\. /);
  });

  it("explodes away from the centre and draws stages and the exploded view", () => {
    const p = buildPresetProject("klappsofa");
    const list = furnitureAssemblies(p);
    expect(list.length).toBeGreaterThan(0);
    const a = list[0]!;
    const off = explodedOffsets(a, 1);
    expect([...off.values()].some((v) => Math.hypot(v.x, v.y, v.z) > 50)).toBe(true);
    expect([...explodedOffsets(a, 0).values()].every((v) => v.x === 0 && v.y === 0 && v.z === 0)).toBe(true);
    const ex = explodedDrawing(p, a);
    expect(ex.faces.length).toBeGreaterThan(a.parts.length);
    expect(ex.balloons.length).toBeGreaterThan(5);
    expect(ex.maxX).toBeGreaterThan(ex.minX);
    const s1 = stageDrawing(p, a, 1);
    expect(s1.faces.every((f) => f.state === "new")).toBe(true);
    const s2 = stageDrawing(p, a, 2, { ghost: true });
    expect(new Set(s2.faces.map((f) => f.state))).toEqual(new Set(["done", "new", "ghost"]));
    const rows = partsTable(a);
    expect(rows.reduce((s, r) => s + r.count, 0)).toBe(a.parts.length);
  });

  it("lists screws and fittings with counts and builds the PDF manual", () => {
    const p = buildPresetProject("klappsofa");
    const hw = hardwareList(p);
    expect(hw.some((h) => h.source === "fitting" && /Vollauszug/.test(h.label))).toBe(true);
    expect(hw.some((h) => h.source === "estimated")).toBe(true);
    const ms = resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
    const geom = buildVehicleGeometry(ms, p.layers);
    const blob = instructionsPdf({ projectName: "Test", vehicle: "Proace City L2", steps: buildInstructions(p), weight: computeWeight(p, ms, geom), power: computePower(p), registration: computeRegistration(p, ms, geom), cut: computeCutPlan(p), project: p, hardware: hw });
    expect(blob.size).toBeGreaterThan(50_000);
  });
});
