import { describe, expect, it } from "vitest";
import { computeCutPlan, cutTemplates } from "../src/core/cutlist";
import { computeBom } from "../src/core/bom";
import { analyzeStatic } from "../src/core/analysis";
import { glueToSurface } from "../src/core/glue";
import type { Project } from "../src/core/model";
import { cutAreaMm2, cutBoxes, describeCut, flattenOutline, rectOutline, templateCut, templatesToDxf, templatesToSvg, validateCut } from "../src/core/panelCut";
import { addPanel, createProject, mirrorAcrossCenter, resizePart, setPanelCut } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { buildWallCladding, wallFields } from "../src/core/wallCladding";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";
import { cutPlanPdf } from "../src/io/pdf";

const ms = (p: Project) => resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
const geom = (p: Project) => buildVehicleGeometry(ms(p), p.layers);

describe("Free panel cut", () => {
  it("rounded rectangle: area = w·h − (4 − π)·r²", () => {
    const c = { outline: rectOutline(600, 400, 50) };
    expect(cutAreaMm2(c)).toBeCloseTo(600 * 400 - (4 - Math.PI) * 2500, -2);
    expect(flattenOutline(c.outline).length).toBeGreaterThan(40);
  });
  it("cut-outs reduce the area; cut-outs outside give a warning", () => {
    const c = { outline: rectOutline(600, 400), holes: [{ id: "h", kind: "circle" as const, u: 300, v: 200, w: 68, h: 68 }] };
    expect(cutAreaMm2(c)).toBeCloseTo(240000 - Math.PI * 34 * 34, -2);
    expect(validateCut(c)).toEqual([]);
    expect(validateCut({ ...c, holes: [{ ...c.holes[0]!, u: 590 }] })).toHaveLength(1);
    expect(validateCut({ outline: [{ u: 0, v: 0 }, { u: 100, v: 100 }, { u: 100, v: 0 }, { u: 0, v: 100 }] })[0]).toMatch(/überkreuzt/);
  });
  it("setPanelCut normalises the outline, adjusts size and keeps the world position", () => {
    const p = createProject();
    const n = addPanel(p, { size: { x: 15, y: 800, z: 600 }, thicknessAxis: "x", position: { x: -700, y: 500, z: 100 } });
    setPanelCut(n, { outline: [{ u: 100, v: 50 }, { u: 500, v: 50 }, { u: 500, v: 450 }, { u: 100, v: 450, r: 40 }] });
    expect(n.size).toEqual({ x: 15, y: 400, z: 400 });
    expect(n.transform.position).toEqual({ x: -700, y: 600, z: 150 });
    expect(n.cut!.outline[0]).toEqual({ u: 0, v: 0 });
    // volles Rechteck = kein Zuschnitt
    setPanelCut(n, { outline: rectOutline(400, 400) });
    expect(n.cut).toBeUndefined();
  });
  it("resizing scales the outline, mirroring mirrors it", () => {
    const p = createProject();
    const n = addPanel(p, { size: { x: 600, y: 400, z: 15 }, cut: templateCut("notch", 600, 400, { a: 200, b: 100 }) });
    resizePart(n, "x", 1200);
    expect(Math.max(...n.cut!.outline.map((q) => q.u))).toBe(1200);
    expect(n.cut!.outline.some((q) => q.u === 800)).toBe(true);
    mirrorAcrossCenter(p, n.id);
    expect(n.cut!.outline.some((q) => q.u === 400)).toBe(true);
  });
  it("is saved and loaded (older files without cut stay valid)", () => {
    const p = createProject();
    addPanel(p, { size: { x: 600, y: 400, z: 15 }, cut: { outline: rectOutline(600, 400, 30), holes: [{ id: "h1", kind: "rect", u: 300, v: 200, w: 100, h: 60, r: 5 }] }, mount: "body" });
    const back = parseProjectFile(serializeProject(p));
    const n = back.nodes[0]!;
    expect(n.type === "part" && n.cut?.holes?.[0]?.w).toBe(100);
    expect(n.type === "part" && n.mount).toBe("body");
  });
  it("BOM, weight and cut list know the outline", () => {
    const p = createProject();
    const n = addPanel(p, { name: "Feld", size: { x: 15, y: 1000, z: 500 }, thicknessAxis: "x", cut: templateCut("rounded", 1000, 500, { r: 80 }) });
    const plain = addPanel(p, { name: "Rechteck", size: { x: 15, y: 1000, z: 500 }, thicknessAxis: "x" });
    const bom = computeBom(p);
    const rCut = bom.rows.find((r) => r.partNos.includes(n.partNo))!;
    const rPlain = bom.rows.find((r) => r.partNos.includes(plain.partNo))!;
    expect(rCut.shape).toMatch(/R 80/);
    expect(rCut.weightKgEstimated).toBeLessThan(rPlain.weightKgEstimated);
    const plan = computeCutPlan(p);
    const piece = plan.groups[0]!.pieces.find((x) => x.partNo === n.partNo)!;
    expect(piece.cut).toBeDefined();
    expect(piece.length).toBe(1000);
    const t = cutTemplates(plan);
    expect(t).toHaveLength(1);
    expect(templatesToSvg(t, "T")).toContain("<path");
    expect(templatesToDxf(t)).toContain("POLYLINE");
    expect(cutPlanPdf(plan, "Test").size).toBeGreaterThan(1000);
    expect(describeCut(undefined)).toBe("Rechteck");
  });
  it("collision uses the outline: notch above the wheel arch is clear", () => {
    const p = createProject();
    const g = geom(p);
    const arch = g.solids.find((s) => s.id === "arch-left")!;
    const [ay0, az1] = [arch.matrix.elements[13]!, arch.matrix.elements[14]! + arch.size.z];
    const ay1 = ay0 + arch.size.y;
    // wall sheet from y 100 to 1600 with a notch over the arch (10 mm gap)
    const [ys, w, h] = [100, 1500, 900];
    const a = ay0 - 10 - ys;
    const b = ay1 + 10 - ys;
    const nv = az1 + 10;
    const cut = { outline: [{ u: 0, v: 0 }, { u: a, v: 0 }, { u: a, v: nv }, { u: b, v: nv }, { u: b, v: 0 }, { u: w, v: 0 }, { u: w, v: h }, { u: 0, v: h }] };
    expect(validateCut(cut)).toEqual([]);
    const n = addPanel(p, { name: "Wand", size: { x: 4, y: w, z: h }, thicknessAxis: "x", position: { x: -g.dims.W / 2, y: ys, z: 0 }, cut, mount: "body" });
    expect(analyzeStatic(p, g).filter((i) => i.nodeId === n.id && i.severity === "error")).toEqual([]);
    // without the cut (full rectangle) it overlaps the wheel arch
    delete n.cut;
    expect(analyzeStatic(p, g).some((i) => i.nodeId === n.id && i.otherSolidId === "arch-left")).toBe(true);
    expect(cutBoxes({ size: { x: 4, y: w, z: h }, thicknessAxis: "x", cut }).length).toBeGreaterThan(1);
  });
  it("wall fields: panels with rounded corners, right side only behind the sliding door", () => {
    const p = createProject();
    const g = geom(p);
    const f = wallFields(g, ms(p));
    expect(f.filter((x) => x.side === "left").length).toBeGreaterThanOrEqual(2);
    const panels = buildWallCladding(g, ms(p), "fields", 4);
    expect(panels).toHaveLength(f.length + f.filter((x) => x.split).length);
    expect(panels.every((x) => x.cut && x.cut.outline.some((q) => (q.r ?? 0) > 0))).toBe(true);
    const side = g.solids.find((s) => s.id === "opening-side")!;
    expect(panels.filter((x) => x.side === "right").every((x) => x.y + x.w <= side.matrix.elements[13]!)).toBe(true);
  });
  it("gluing Armaflex: lies flat on the sheet metal, no clearance warning", () => {
    const p = createProject();
    const g = geom(p);
    const n = addPanel(p, { size: { x: 300, y: 500, z: 19 }, materialId: "armaflex-sk", position: { x: 0, y: 800, z: 1000 } });
    glueToSurface(n, g, "wallRight");
    expect(n.thicknessAxis).toBe("x");
    expect(n.size).toEqual({ x: 19, y: 500, z: 300 });
    expect(n.transform.position.x).toBe(g.dims.W / 2 - 19);
    glueToSurface(n, g, "roof");
    expect(n.transform.position.z).toBe(g.dims.H - 19);
    expect(analyzeStatic(p, g).filter((i) => i.nodeId === n.id)).toEqual([]);
    expect(computeCutPlan(p).groups.find((x) => x.materialId === "armaflex-sk")?.sheetLength).toBe(2000);
  });
});

describe("Armaflex consumption", () => {
  it("split by thickness, net cut pieces", async () => {
    const { armaflexUsage } = await import("../src/core/insulation");
    const p = createProject();
    const g = geom(p);
    addPanel(p, { size: { x: 19, y: 1000, z: 500 }, thicknessAxis: "x", materialId: "armaflex-sk" });
    addPanel(p, { size: { x: 6, y: 1000, z: 1000 }, thicknessAxis: "x", materialId: "armaflex-sk", cut: { outline: rectOutline(1000, 1000), holes: [{ id: "h", kind: "rect", u: 500, v: 500, w: 500, h: 500 }] } });
    const u = armaflexUsage(p, g);
    expect(u.rows.map((r) => r.thickness)).toEqual([6, 19]);
    expect(u.rows[0]!.totalM2).toBeCloseTo(0.75, 5);
    expect(u.rows[1]!.totalM2).toBeCloseTo(0.5, 5);
    // Dämmschicht aus Armaflex zählt mit
    p.layers.find((l) => l.id === "subfloor")!.enabled = true;
    const u2 = armaflexUsage(p, buildVehicleGeometry(ms(p), p.layers));
    expect(u2.rows.find((r) => r.thickness === 20)!.layersM2).toBeGreaterThan(1);
  });
});
