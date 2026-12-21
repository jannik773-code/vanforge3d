import { describe, expect, it } from "vitest";
import { addCabinet, addPanel, createProject, findNode } from "../src/core/project";
import { defaultCabinetParams } from "../src/core/generators";
import { analyzeMotion, analyzeStatic } from "../src/core/analysis";
import type { GroupNode, Project } from "../src/core/model";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const geom = (p: Project) => buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);

describe("Vehicle definition – reference values (Toyota price list 02/2022)", () => {
  const ms = resolveMeasurements(PROACE_CITY, "L2", {});
  it.each([
    ["ext.length", 4753],
    ["ext.wheelbase", 2975],
    ["cargo.floorLength", 2167],
    ["cargo.widthBetweenArches", 1229],
    ["cargo.maxWidth", 1630],
    ["cargo.maxHeight", 1200],
    ["door.sideHeight", 1072],
    ["door.rearHeight", 1196],
  ])("%s = %d mm (BESTÄTIGT)", (key, v) => {
    const m = ms.get(key)!;
    expect(m.value).toBe(v);
    expect(m.status).toBe("BESTAETIGT");
    expect(m.sourceIds.length).toBeGreaterThan(0);
  });
  it("every referenced source exists, no CONFIRMED value without a source", () => {
    const ids = new Set(PROACE_CITY.sources.map((s) => s.id));
    for (const m of PROACE_CITY.measurements) {
      for (const s of m.sourceIds) expect(ids.has(s)).toBe(true);
      if (m.status === "BESTAETIGT") expect(m.sourceIds.length).toBeGreaterThan(0);
    }
  });
  it("wheel arch contour is marked ESTIMATED", () => {
    expect(ms.get("arch.length")!.status).toBe("GESCHAETZT");
    expect(ms.get("arch.height")!.status).toBe("GESCHAETZT");
  });
});

describe("Vehicle geometry (acceptance test D)", () => {
  const p = createProject();
  const g = geom(p);
  it("maps confirmed dimensions exactly", () => {
    const archL = g.solids.find((s) => s.id === "arch-left")!;
    const archR = g.solids.find((s) => s.id === "arch-right")!;
    // Innenkante linker Radkasten bei x = -1229/2
    expect(archL.matrix.elements[12] + archL.size.x).toBeCloseTo(-614.5, 9);
    expect(archR.matrix.elements[12]).toBeCloseTo(614.5, 9);
    const wl = g.solids.find((s) => s.id === "wall-left")!;
    expect(wl.matrix.elements[12] + wl.size.x).toBeCloseTo(-815, 9);
    const roof = g.solids.find((s) => s.id === "roof")!;
    expect(roof.matrix.elements[14]).toBe(1200);
  });
  it("no partition, sliding door on the right, wheel arches on both sides", () => {
    expect(g.solids.some((s) => /trennwand/i.test(s.label) && s.kind === "body")).toBe(false);
    // keine Wand quer über die Fahrzeugbreite bei der Trennwandebene
    const blocking = g.solids.filter((s) => s.kind === "body" && s.size.x > 1000 && s.matrix.elements[13] >= g.partitionY - 50 && s.matrix.elements[13] <= g.partitionY + 50 && s.matrix.elements[14] < 300);
    expect(blocking).toEqual([]);
    expect(g.solids.some((s) => s.id === "opening-side")).toBe(true);
    expect(g.solids.filter((s) => s.kind === "wheelarch").length).toBe(2);
  });
  it("build layers change the finished floor correctly", () => {
    const q = createProject();
    for (const l of q.layers) if (["subfloor", "floorboard", "vinyl"].includes(l.id)) l.enabled = true;
    expect(geom(q).usable.finishedFloorZ).toBe(35);
    expect(geom(q).usable.clearHeight).toBe(1200 - 35);
  });
});

describe("Collision check against the vehicle", () => {
  it("reports overlap with the wheel arch with computed penetration depth", () => {
    const p = createProject();
    // Platte reicht 8 mm über die Radkasten-Innenkante (x=-614.5) nach innen? -> Platte außen links im Radkastenbereich
    addPanel(p, { name: "Seitenwand", size: { x: 18, y: 300, z: 400 }, position: { x: -614.5 - 8, y: 700, z: 0 } });
    const issues = analyzeStatic(p, geom(p));
    const hit = issues.find((i) => i.otherSolidId === "arch-left" && i.kind === "overlap");
    expect(hit).toBeDefined();
    expect(hit!.depth).toBeCloseTo(8, 6);
    expect(hit!.message).toContain("8,0 mm");
    expect(hit!.message).toContain("GESCHÄTZT");
  });
  it("furniture on the floor: no clearance warning, but penetration is reported", () => {
    const p = createProject();
    addPanel(p, { name: "Platte", size: { x: 18, y: 300, z: 400 }, position: { x: 0, y: 700, z: 0 } });
    expect(analyzeStatic(p, geom(p)).filter((i) => i.otherSolidId === "floor")).toHaveLength(0);
    const q = createProject();
    addPanel(q, { name: "Platte", size: { x: 18, y: 300, z: 400 }, position: { x: 0, y: 700, z: -3 } });
    const hit = analyzeStatic(q, geom(q)).find((i) => i.otherSolidId === "floor");
    expect(hit?.kind).toBe("overlap");
    expect(hit?.depth).toBeCloseTo(3, 6);
  });
  it("calibration changes geometry and conflicts (acceptance test D)", () => {
    const p = createProject();
    addPanel(p, { name: "Platte", size: { x: 18, y: 300, z: 400 }, position: { x: -614.5 + 30, y: 700, z: 0 } });
    expect(analyzeStatic(p, geom(p)).filter((i) => i.kind === "overlap")).toHaveLength(0);
    p.vehicle.overrides["cargo.widthBetweenArches"] = { value: 1150, status: "GEMESSEN", verifiedAt: new Date().toISOString(), tolerance: 2 };
    const hit = analyzeStatic(p, geom(p)).find((i) => i.kind === "overlap" && i.otherSolidId === "arch-left");
    // neue Innenkante x = -575; Platte reicht von -584,5 bis -566,5 -> 9,5 mm Eindringtiefe
    expect(hit!.depth).toBeCloseTo(9.5, 6);
  });
});

describe("Drawer: motion check (acceptance test C)", () => {
  it("finds the collision along the travel and the free extension", () => {
    const p = createProject();
    // Schrank quer, Front zeigt nach hinten (−Y), steht 250 mm vor der Ladekante -> Auszug 400 stößt ins Freie bei Y<0? Nein:
    // Schrank steht an der linken Wand, Front Richtung Fahrzeugmitte; gegenüber eine Kiste im Weg.
    const c = addCabinet(p, { ...defaultCabinetParams(), width: 500, depth: 450, height: 300, extension: 400 }, { position: { x: -200, y: 1400, z: 0 }, rotationZ: 0 });
    // Kiste vor der Front (Front bei y=1400, Auszug nach −Y), 250 mm vor der Front
    addPanel(p, { name: "Kiste", size: { x: 400, y: 100, z: 300 }, position: { x: -150, y: 1400 - 250 - 100, z: 0 } });
    const r = analyzeMotion(p, geom(p), `${c.id}:drawer1`)!;
    expect(r.blocked).toBe(true);
    // Griff ragt 25 mm vor: freier Weg = 250 - 25 = 225 mm; Abtastung 5 mm
    expect(r.freeUntil).toBe(225);
    expect(r.firstHit!.value).toBe(230);
    expect(r.firstHit!.otherLabel).toContain("Kiste");
    expect(r.samples).toBe(81);
  });
  it("free extension without obstacle", () => {
    const p = createProject();
    const c = addCabinet(p, defaultCabinetParams(), { position: { x: -300, y: 1400, z: 0 } });
    const r = analyzeMotion(p, geom(p), `${c.id}:drawer1`)!;
    expect(r.blocked).toBe(false);
    expect(r.freeUntil).toBe(400);
    const d = findNode(p, `${c.id}:drawer1`) as GroupNode;
    expect(d.joint!.value).toBe(0); // Prüfung verändert den Projektzustand nicht
  });
});

describe("Static check in the extended state", () => {
  it("two open drawers of the same cabinet don't collide; rear slide may reach into the rear opening", () => {
    const p = createProject();
    // y = 1500: geöffnete Schubladen (400 mm + 25 mm Griff) enden bei y = 1075, hinter dem Bettunterbau (bis y = 980)
    const c = addCabinet(p, { ...defaultCabinetParams(), drawerCount: 2, height: 600 }, { position: { x: -300, y: 1500, z: 0 } });
    for (const n of p.nodes) if (n.type === "group" && n.joint) n.joint.value = n.joint.max;
    expect(analyzeStatic(p, geom(p)).filter((i) => i.kind === "overlap")).toHaveLength(0);
    const rear = addCabinet(p, { ...defaultCabinetParams(), width: 1100, depth: 900, height: 280, extension: 600, drawerDepth: 800 }, { position: { x: -550, y: 80, z: 0 } });
    (findNode(p, `${rear.id}:drawer1`) as GroupNode).joint!.value = 600;
    const iss = analyzeStatic(p, geom(p));
    expect(iss.filter((i) => i.severity === "error")).toHaveLength(0);
    // Gegenprobe: Schrank näher heran -> Griff stößt an die Rückwand des Bettunterbaus (5 mm)
    (findNode(p, c.id) as GroupNode).transform.position.y = 1400;
    const hit = analyzeStatic(p, geom(p)).find((i) => i.kind === "overlap");
    expect(hit?.depth).toBeCloseTo(5, 6);
  });
  it("cabinet sticking out over the rear sill collides with the rear opening", () => {
    const p = createProject();
    addCabinet(p, { ...defaultCabinetParams(), drawerCount: 0 }, { position: { x: -300, y: -20, z: 0 } });
    const iss = analyzeStatic(p, geom(p));
    expect(iss.some((i) => i.kind === "opening" && Math.abs((i.depth ?? 0) - 20) < 1e-6)).toBe(true);
  });
});

describe("Weights of a new project", () => {
  it("come from the vehicle type as estimates, never as somebody's registration data", () => {
    const p = createProject();
    const ms = resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides);
    expect(p.vehicle.variant).toBe("L2");
    expect(ms.get("ext.length")!.value).toBe(4753);
    expect(ms.get("weight.gvw")!.value! - ms.get("weight.empty")!.value!).toBe(708);
    expect(p.vehicle.overrides).toEqual({});
    expect(ms.get("weight.gvw")!.status).toBe("GESCHAETZT");
  });
});
