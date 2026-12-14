import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { addCabinet, addFastener, addPanel, changeFastener, createProject, fastenerAnchor, fastenerRow, findNode, regenerate } from "../src/core/project";
import { FASTENERS, fastenerEmbed, fastenerGrams, fastenerSize, findFastener, packsFor } from "../src/core/fasteners";
import { defaultCabinetParams } from "../src/core/generators";
import { indexNodes, worldMatrix } from "../src/core/transforms";
import { computeBom, bomToCsv } from "../src/core/bom";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { analyzeStatic } from "../src/core/analysis";
import { buildInstructions } from "../src/core/instructions";
import type { PartNode, Project } from "../src/core/model";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { getDefinition, resolveMeasurements } from "../src/vehicle/resolve";

/** Achspunkt auf Oberflächenhöhe in Fahrzeugkoordinaten */
function worldAnchor(p: Project, id: string) {
  const n = findNode(p, id) as PartNode;
  const a = fastenerAnchor(n)!;
  const idx = indexNodes(p.nodes);
  const m = n.parentId ? worldMatrix(n.parentId, idx) : undefined;
  const v = new Vector3(a.at.x, a.at.y, a.at.z);
  if (m) v.applyMatrix4(m);
  return v;
}

describe("Befestiger", () => {
  it("Katalog: eindeutige IDs, plausible Normmaße und Gewichte", () => {
    expect(new Set(FASTENERS.map((f) => f.id)).size).toBe(FASTENERS.length);
    for (const f of FASTENERS) {
      expect(f.headD).toBeGreaterThan(f.d);
      const g = fastenerGrams(f);
      expect(g).toBeGreaterThan(0.05);
      expect(g).toBeLessThan(40);
      const s = fastenerSize(f);
      expect(s.z).toBeGreaterThanOrEqual(fastenerEmbed(f));
    }
    // Spanplattenschraube 4 × 35 wiegt real ca. 2–3 g
    expect(fastenerGrams(findFastener("spax-4x35")!)).toBeGreaterThan(1.5);
    expect(fastenerGrams(findFastener("spax-4x35")!)).toBeLessThan(4);
  });

  it("sitzt mit dem Kopf auf der getroffenen Fläche, Achse entlang der Normale", () => {
    const p = createProject();
    const f = addFastener(p, "iso7380-m6x20", { parentId: null, at: { x: -700, y: 900, z: 600 }, normal: { x: 1, y: 0, z: 0 } })!;
    const a = worldAnchor(p, f.id);
    expect(a.x).toBeCloseTo(-700, 6);
    expect(a.y).toBeCloseTo(900, 6);
    expect(a.z).toBeCloseTo(600, 6);
    expect(fastenerAnchor(f)!.normal.x).toBeCloseTo(1, 6);
    expect(f.category).toBe("hardware");
  });

  it("auf einem Bauteil: bewegt sich mit dem Bauteil", () => {
    const p = createProject();
    const panel = addPanel(p, { position: { x: 0, y: 500, z: 100 } });
    const f = addFastener(p, "spax-4x30", { parentId: panel.id, at: { x: 100, y: 600, z: 115 }, normal: { x: 0, y: 0, z: 1 } })!;
    expect(f.parentId).toBe(panel.id);
    expect(worldAnchor(p, f.id).z).toBeCloseTo(115, 6);
    panel.transform.position.z = 300;
    expect(worldAnchor(p, f.id).z).toBeCloseTo(315, 6);
    expect(worldAnchor(p, f.id).x).toBeCloseTo(100, 6);
  });

  it("bleibt bei Neuberechnung des Möbels erhalten", () => {
    const p = createProject();
    const c = addCabinet(p, defaultCabinetParams(), { position: { x: -200, y: 800, z: 0 } });
    const side = p.nodes.find((n) => n.parentId === c.id && n.type === "part") as PartNode;
    const f = addFastener(p, "spax-4x35", { parentId: side.id, at: { x: -190, y: 850, z: 100 }, normal: { x: -1, y: 0, z: 0 } })!;
    const before = worldAnchor(p, f.id);
    c.generator!.height += 50;
    regenerate(p, c.id);
    const still = findNode(p, f.id) as PartNode;
    expect(still).toBeTruthy();
    expect(worldAnchor(p, f.id).distanceTo(before)).toBeLessThan(1e-6);
  });

  it("Typ tauschen behält den Sitz, Reihe setzt Kopien im Abstand", () => {
    const p = createProject();
    const f = addFastener(p, "rivnut-m6", { parentId: null, at: { x: 0, y: 1000, z: 0 }, normal: { x: 0, y: 0, z: 1 } })!;
    changeFastener(p, f.id, "rivnut-m8");
    expect(worldAnchor(p, f.id).z).toBeCloseTo(0, 6);
    expect((findNode(p, f.id) as PartNode).fastenerId).toBe("rivnut-m8");
    const ids = fastenerRow(p, f.id, 5, 100, "v");
    expect(ids).toHaveLength(4);
    expect(worldAnchor(p, ids[3]!).y).toBeCloseTo(1400, 6);
  });

  it("Stückliste zählt je Typ, Packungsempfehlung, CSV, Gewicht", () => {
    const p = createProject();
    for (let i = 0; i < 12; i++) addFastener(p, "spax-4x30", { parentId: null, at: { x: i * 10, y: 500, z: 0 }, normal: { x: 0, y: 0, z: 1 } });
    addFastener(p, "rivnut-m6", { parentId: null, at: { x: 0, y: 900, z: 0 }, normal: { x: 0, y: 0, z: 1 } });
    const bom = computeBom(p);
    expect(bom.rows).toHaveLength(0);
    expect(bom.fasteners.map((f) => [f.spec.id, f.count])).toEqual([
      ["spax-4x30", 12],
      ["rivnut-m6", 1],
    ]);
    expect(bom.fasteners[0]!.pieces).toBe(200);
    expect(packsFor(findFastener("rivnut-m6")!, 60).packs).toBe(2);
    expect(bom.totalWeightKgEstimated).toBeGreaterThan(0);
    expect(bomToCsv(bom, "T")).toContain("Spanplattenschraube 4 × 30");
  });

  it("Datei speichern/laden behält Befestiger", () => {
    const p = createProject();
    const panel = addPanel(p);
    addFastener(p, "rivet-4.8x12-alu", { parentId: panel.id, at: { x: 10, y: 510, z: 15 }, normal: { x: 0, y: 0, z: 1 } });
    const back = parseProjectFile(serializeProject(p));
    const f = back.nodes.find((n) => n.type === "part" && n.fastenerId) as PartNode;
    expect(f.fastenerId).toBe("rivet-4.8x12-alu");
    expect(f.parentId).toBe(panel.id);
  });

  it("keine Kollisionsmeldung für Befestiger im Blech; Bauanleitung listet sie", () => {
    const p = createProject();
    addFastener(p, "rivnut-m6", { parentId: null, at: { x: 0, y: 1000, z: 0 }, normal: { x: 0, y: 0, z: 1 } });
    const def = getDefinition(p.vehicle.definitionId)!;
    const geom = buildVehicleGeometry(resolveMeasurements(def, p.vehicle.variant, p.vehicle.overrides), p.layers);
    expect(analyzeStatic(p, geom).filter((i) => i.nodeId.startsWith("f"))).toHaveLength(0);
    const steps = buildInstructions(p);
    const s = steps.find((x) => x.title.includes("Befestigungspunkte"));
    expect(s?.hardware[0]?.qty).toContain("1 Stück");
  });
});
