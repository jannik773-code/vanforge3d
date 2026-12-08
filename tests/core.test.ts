import { describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "three";
import { formatMm, mmToM, mToMm, snap } from "../src/core/units";
import { clampJointValue, indexNodes, jointToMatrix, matrixToTransform, transformToMatrix, worldMatrix, applyMatrixToPoint } from "../src/core/transforms";
import { obbFromBox, obbFromMinMax, satObb } from "../src/core/collision";
import { addCabinet, addPanel, createProject, deleteNodes, duplicateNode, findNode, groupNodes, mirrorAcrossCenter, regenerate, ungroup } from "../src/core/project";
import { defaultCabinetParams } from "../src/core/generators";
import type { GroupNode, PartNode, Project } from "../src/core/model";
import { parseProjectFile, serializeProject, ProjectFileError } from "../src/core/serialization";
import { bomToCsv, computeBom } from "../src/core/bom";

const part = (p: Project, id: string) => findNode(p, id) as PartNode;

describe("Einheiten", () => {
  it("rechnet mm <-> m verlustfrei für typische Werte", () => {
    expect(mmToM(1229)).toBeCloseTo(1.229, 12);
    expect(mToMm(mmToM(2167))).toBeCloseTo(2167, 9);
  });
  it("rastet ohne Fließkommareste ein", () => {
    expect(snap(0.1 + 0.2, 0.1)).toBe(0.3);
    expect(snap(1234.4, 10)).toBe(1230);
    expect(snap(1235, 10)).toBe(1240);
    expect(snap(17, 0)).toBe(17);
  });
  it("formatiert deutsch", () => {
    expect(formatMm(1234.5)).toBe("1.234,5 mm");
  });
});

describe("Transformationen", () => {
  it("Rotation 90° um Z dreht +X nach +Y", () => {
    const m = transformToMatrix({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 90 } });
    const p = applyMatrixToPoint(m, { x: 100, y: 0, z: 0 });
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(100, 9);
  });
  it("Matrix <-> Transform ist umkehrbar", () => {
    const t = { position: { x: 12.5, y: -300, z: 42 }, rotation: { x: 10, y: -20, z: 135 } };
    const back = matrixToTransform(transformToMatrix(t));
    expect(back.position).toEqual(t.position);
    expect(back.rotation.x).toBeCloseTo(10, 5);
    expect(back.rotation.y).toBeCloseTo(-20, 5);
    expect(back.rotation.z).toBeCloseTo(135, 5);
  });
  it("Gelenk: Linearführung wird begrenzt", () => {
    const j = { type: "prismatic" as const, axis: { x: 0, y: -2, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: 400, value: 0 };
    expect(clampJointValue(j, 500)).toBe(400);
    expect(clampJointValue(j, -5)).toBe(0);
    expect(clampJointValue(j, Number.NaN)).toBe(0);
    const p = new Vector3().applyMatrix4(jointToMatrix(j, 999));
    expect(p.y).toBeCloseTo(-400, 9); // Achse wird normiert, Wert begrenzt
  });
  it("Gelenk: Scharnier dreht um Drehpunkt", () => {
    const j = { type: "revolute" as const, axis: { x: 0, y: 0, z: 1 }, pivot: { x: 100, y: 0, z: 0 }, min: 0, max: 90, value: 90 };
    const p = new Vector3(200, 0, 0).applyMatrix4(jointToMatrix(j));
    expect(p.x).toBeCloseTo(100, 9);
    expect(p.y).toBeCloseTo(100, 9);
  });
});

describe("Kollision (SAT)", () => {
  it("berechnet die Eindringtiefe exakt für achsparallele Quader", () => {
    const a = obbFromMinMax({ x: 0, y: 0, z: 0 }, { x: 100, y: 100, z: 100 });
    const b = obbFromMinMax({ x: 92, y: 10, z: 10 }, { x: 200, y: 50, z: 50 });
    const r = satObb(a, b);
    expect(r.intersects).toBe(true);
    expect(r.depth).toBeCloseTo(8, 9);
  });
  it("Berührung ist keine Kollision, Spalt wird gemessen", () => {
    const a = obbFromMinMax({ x: 0, y: 0, z: 0 }, { x: 100, y: 100, z: 100 });
    const touch = obbFromMinMax({ x: 100, y: 0, z: 0 }, { x: 150, y: 100, z: 100 });
    expect(satObb(a, touch).intersects).toBe(false);
    const gap = obbFromMinMax({ x: 103, y: 0, z: 0 }, { x: 150, y: 100, z: 100 });
    const r = satObb(a, gap);
    expect(r.intersects).toBe(false);
    expect(r.gap).toBeCloseTo(3, 9);
  });
  it("erkennt bei gedrehten Quadern Trennung, die AABBs nicht sehen", () => {
    const a = obbFromMinMax({ x: 0, y: 0, z: 0 }, { x: 100, y: 100, z: 100 });
    // 45° gedrehter Würfel nahe der Ecke: AABB überlappt, OBB nicht
    const m = new Matrix4().makeRotationZ(Math.PI / 4).setPosition(100 + 72, 100 + 2, 0);
    const b = obbFromBox(m, { x: 50, y: 50, z: 100 });
    const r = satObb(a, b);
    expect(r.intersects).toBe(false);
  });
});

describe("Projekt & Hierarchie", () => {
  it("Baugruppe verschieben bewegt alle Teile, Einzelteil bleibt editierbar", () => {
    const p = createProject();
    const a = addPanel(p, { size: { x: 500, y: 300, z: 18 }, position: { x: 0, y: 0, z: 0 } });
    const b = addPanel(p, { size: { x: 18, y: 300, z: 400 }, position: { x: 482, y: 0, z: 18 } });
    const gid = groupNodes(p, [a.id, b.id], "Schrank")!;
    const g = findNode(p, gid)!;
    g.transform.position = { x: -600, y: 1000, z: 0 };
    const idx = indexNodes(p.nodes);
    const wb = applyMatrixToPoint(worldMatrix(b.id, idx), { x: 0, y: 0, z: 0 });
    expect(wb).toEqual({ x: -600 + 482, y: 1000, z: 18 });
    part(p, b.id).size.z = 380;
    expect(part(p, a.id).size).toEqual({ x: 500, y: 300, z: 18 });
    // Auflösen erhält Weltlage
    ungroup(p, gid);
    expect(part(p, b.id).transform.position).toEqual({ x: -118, y: 1000, z: 18 });
    expect(part(p, b.id).parentId).toBeNull();
  });
  it("Bauteilnummern sind eindeutig, auch nach Duplizieren", () => {
    const p = createProject();
    const c = addCabinet(p, defaultCabinetParams());
    const copy = duplicateNode(p, c.id)!;
    const nos = p.nodes.filter((n): n is PartNode => n.type === "part").map((n) => n.partNo);
    expect(new Set(nos).size).toBe(nos.length);
    expect(p.nodes.filter((n) => n.parentId === copy).length).toBeGreaterThan(0);
    deleteNodes(p, [copy]);
    expect(p.nodes.some((n) => n.id.startsWith(copy))).toBe(false);
  });
  it("Spiegeln an der Fahrzeugmitte", () => {
    const p = createProject();
    const c = addCabinet(p, { ...defaultCabinetParams(), width: 600 }, { position: { x: -800, y: 500, z: 0 } });
    expect(mirrorAcrossCenter(p, c.id)).toBe(true);
    expect(c.transform.position.x).toBe(200);
  });
});

describe("Parametrischer Korpus", () => {
  const outer = (p: Project, gid: string) => {
    const kids = p.nodes.filter((n): n is PartNode => n.type === "part" && n.parentId === gid && n.category === "panel");
    const xs = kids.flatMap((k) => [k.transform.position.x, k.transform.position.x + k.size.x]);
    const ys = kids.flatMap((k) => [k.transform.position.y, k.transform.position.y + k.size.y]);
    const zs = kids.flatMap((k) => [k.transform.position.z, k.transform.position.z + k.size.z]);
    return { w: Math.max(...xs) - Math.min(...xs), d: Math.max(...ys) - Math.min(...ys), h: Math.max(...zs) - Math.min(...zs) };
  };
  it("Plattenstärke ändern verändert die fixierten Außenmaße nicht", () => {
    const p = createProject();
    const c = addCabinet(p, defaultCabinetParams());
    expect(outer(p, c.id)).toEqual({ w: 600, d: 500, h: 450 });
    const sideBefore = part(p, `${c.id}:side-left`).partNo;
    (findNode(p, c.id) as GroupNode).generator!.thickness = 18;
    regenerate(p, c.id);
    expect(outer(p, c.id)).toEqual({ w: 600, d: 500, h: 450 });
    expect(part(p, `${c.id}:bottom`).size.x).toBe(600 - 36);
    expect(part(p, `${c.id}:side-left`).partNo).toBe(sideBefore);
  });
  it("Schublade: Breite ergibt sich aus Innenmaß minus Führungsspiel, Auszug begrenzt", () => {
    const p = createProject();
    const c = addCabinet(p, { ...defaultCabinetParams(), width: 530, thickness: 15, runnerClearance: 12.5, extension: 400 });
    const l = part(p, `${c.id}:drawer1:box-left`);
    const r = part(p, `${c.id}:drawer1:box-right`);
    expect(r.transform.position.x + r.size.x - l.transform.position.x).toBe(530 - 30 - 25);
    const d = findNode(p, `${c.id}:drawer1`) as GroupNode;
    expect(d.joint!.max).toBe(400);
  });
  it("Gelenkwert bleibt beim Neuberechnen erhalten (begrenzt auf neuen Auszug)", () => {
    const p = createProject();
    const c = addCabinet(p, defaultCabinetParams());
    (findNode(p, `${c.id}:drawer1`) as GroupNode).joint!.value = 350;
    (findNode(p, c.id) as GroupNode).generator!.extension = 300;
    regenerate(p, c.id);
    expect((findNode(p, `${c.id}:drawer1`) as GroupNode).joint!.value).toBe(300);
  });
});

describe("Speichern & Laden", () => {
  it("Rundreise erhält alle konstruktiven Daten (Akzeptanztest A)", () => {
    const p = createProject("Test A");
    const plate = addPanel(p, { size: { x: 812.5, y: 433, z: 12 }, position: { x: -400.25, y: 120, z: 35 }, materialId: "poplar" });
    plate.transform.rotation.z = 12.5;
    addCabinet(p, defaultCabinetParams());
    p.vehicle.overrides["arch.length"] = { value: 812, status: "GEMESSEN", verifiedAt: "2026-12-08T10:00:00Z", tolerance: 2 };
    const text = serializeProject(p);
    const back = parseProjectFile(text);
    expect(back.nodes).toEqual(p.nodes);
    expect(back.vehicle).toEqual(p.vehicle);
    expect(back.counters).toEqual(p.counters);
  });
  it("lehnt beschädigte Dateien mit verständlicher Meldung ab", () => {
    expect(() => parseProjectFile("{kaputt")).toThrow(ProjectFileError);
    expect(() => parseProjectFile(JSON.stringify({ foo: 1 }))).toThrow(/keine VanForge/);
    const p = createProject();
    const f = JSON.parse(serializeProject(p));
    f.project.nodes = [{ id: "x", type: "part" }];
    expect(() => parseProjectFile(JSON.stringify(f))).toThrow(/beschädigt/);
  });
  it("migriert Schema 0 (ohne Hülle und Zähler)", () => {
    const p = createProject();
    addPanel(p);
    const raw = structuredClone(p) as unknown as Record<string, unknown>;
    delete raw.counters;
    raw.schemaVersion = 0;
    const back = parseProjectFile(JSON.stringify(raw));
    expect(back.counters.part).toBe(1);
  });
  it("lehnt neuere Schemaversion ab", () => {
    const f = JSON.parse(serializeProject(createProject()));
    f.project.schemaVersion = 99;
    expect(() => parseProjectFile(JSON.stringify(f))).toThrow(/neueren/);
  });
});

describe("Stückliste (Akzeptanztest F)", () => {
  it("aktualisiert sich mit den Plattenmaßen und exportiert CSV", () => {
    const p = createProject();
    const c = addCabinet(p, { ...defaultCabinetParams(), drawerCount: 0 });
    let bom = computeBom(p);
    const sides = bom.rows.find((r) => r.name === "Seitenwand links")!;
    expect([sides.length, sides.width, sides.thickness]).toEqual([500, 450, 15]);
    (findNode(p, c.id) as GroupNode).generator!.height = 520;
    regenerate(p, c.id);
    bom = computeBom(p);
    expect(bom.rows.find((r) => r.name === "Seitenwand links")!.width).toBe(500);
    expect(bom.rows.find((r) => r.name === "Seitenwand links")!.length).toBe(520);
    const csv = bomToCsv(bom, "X");
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain("Seitenwand links;520;500;15;Birke Multiplex;1");
    expect(bom.totalWeightKgEstimated).toBeGreaterThan(0);
  });
});

describe("Kaufteile (Kühlboxen, Powerstations)", () => {
  it("haben Quelle, Status und plausible Herstellermaße", async () => {
    const { PRODUCTS } = await import("../src/core/products");
    expect(PRODUCTS.filter((p) => p.kind === "fridge").length).toBeGreaterThanOrEqual(3);
    expect(PRODUCTS.some((p) => p.kind === "power" && /1\.200 W/.test(p.spec))).toBe(true);
    for (const p of PRODUCTS) {
      expect(p.sourceUrl).toMatch(/^https:\/\//);
      expect(p.weightKg).toBeGreaterThan(0);
      expect(p.size.x).toBeGreaterThanOrEqual(p.size.y);
    }
    const cfx = PRODUCTS.find((p) => p.id === "dometic-cfx3-35")!;
    expect(cfx.size).toEqual({ x: 694, y: 398, z: 407 });
  });
  it("Stückliste nutzt das Herstellergewicht; Produktbezug übersteht Speichern/Laden", async () => {
    const { addSolid } = await import("../src/core/project");
    const p = createProject();
    addSolid(p, { name: "Berger Energy BEPS 1200", size: { x: 329, y: 209, z: 262 }, productId: "berger-beps-1200" });
    const bom = computeBom(p);
    const row = bom.rows.find((r) => r.name === "Berger Energy BEPS 1200")!;
    expect(row.weightKgEstimated).toBe(12);
    expect(row.materialName).toContain("Kaufteil");
    const back = parseProjectFile(serializeProject(p));
    expect((back.nodes.find((n) => n.name === "Berger Energy BEPS 1200") as PartNode).productId).toBe("berger-beps-1200");
  });
});
