import { describe, expect, it } from "vitest";
import {
  FURNITURE_TYPES,
  archFromGeometry,
  defaultFurniture,
  generateFurniture,
  kitCutList,
  kitPlacement,
  maxSpan,
  requiredSlatHeight,
  slatDeflection,
  type FurnitureParams,
} from "../src/core/furnitureKit";
import { addFurniture, createProject, findNode, regenerate } from "../src/core/project";
import { analyzeMotion, analyzeStatic } from "../src/core/analysis";
import { applyMode } from "../src/core/modes";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import type { GroupNode, PartNode, Project } from "../src/core/model";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../src/vehicle/resolve";

const withValues = (p: FurnitureParams, values: Record<string, number>): FurnitureParams => ({ ...p, values: { ...p.values, ...values } });
const parts = (p: FurnitureParams) => generateFurniture({ id: "g" }, p).children.filter((c): c is PartNode => c.type === "part");
const named = (p: FurnitureParams, re: RegExp) => parts(p).filter((n) => re.test(n.name));

function vehicle(p: Project) {
  return buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);
}

describe("furniture kit", () => {
  it("generates every type with its defaults: no errors, unique stable ids, positive sizes", () => {
    for (const t of FURNITURE_TYPES) {
      const res = generateFurniture({ id: "g1" }, defaultFurniture(t));
      expect(res.issues.filter((i) => i.level === "error"), t).toEqual([]);
      const ids = res.children.map((c) => c.id);
      expect(new Set(ids).size, t).toBe(ids.length);
      expect(ids.every((id) => id.startsWith("g1:")), t).toBe(true);
      for (const c of res.children) if (c.type === "part") expect(Math.min(c.size.x, c.size.y, c.size.z), `${t} ${c.name}`).toBeGreaterThan(0);
      expect(res.metrics.length, t).toBeGreaterThan(0);
      expect(res.dims.length, t).toBeGreaterThan(0);
      // same parameters -> same result
      expect(JSON.stringify(generateFurniture({ id: "g1" }, defaultFurniture(t)).children)).toBe(JSON.stringify(res.children));
    }
  });

  it("slat bed: a new width regenerates slats, beams and cut sizes", () => {
    const base = defaultFurniture("slatBed");
    const narrow = withValues(base, { width: 1200 });
    const wide = withValues(base, { width: 1350 });
    const count = (p: FurnitureParams) => named(p, /^Latte /).length;
    // pitch 71 mm: floor((W + 2) / 71) slats
    expect(count(narrow)).toBe(Math.floor(1202 / 71));
    expect(count(wide)).toBe(Math.floor(1352 / 71));
    for (const p of [narrow, wide]) {
      const W = p.values.width!;
      for (const b of named(p, /^Querholm/)) expect(b.size.x).toBe(W);
      const mattress = named(p, /^Matratze \/ Sitzpolster/)[0]!;
      expect(mattress.size.x).toBe(W);
    }
  });

  it("slat bed defaults pass every check (Mika and two adults, 1.90 m bed)", () => {
    const res = generateFurniture({ id: "g" }, defaultFurniture("slatBed"));
    expect(res.issues).toEqual([]);
    expect(res.metrics.filter((m) => m.state === "warn")).toEqual([]);
  });

  it("slat bed: comb pull-out travels length − depth and is wired to day/night", () => {
    const p = withValues(defaultFurniture("slatBed"), { depth: 1000, length: 1900 });
    const res = generateFurniture({ id: "g" }, p);
    const pull = res.children.find((c): c is GroupNode => c.type === "group" && c.name === "Bettauszug")!;
    expect(pull.joint).toMatchObject({ type: "prismatic", max: 900, modes: { day: 0, night: 900 } });
    // fixed and pull-out slats alternate
    const fixed = res.children.filter((c) => c.type === "part" && c.name.startsWith("Latte fest"));
    const moving = res.children.filter((c) => c.type === "part" && c.parentId === pull.id && c.name.startsWith("Latte Auszug"));
    expect(Math.abs(fixed.length - moving.length)).toBeLessThanOrEqual(1);
    expect(res.metrics.find((m) => m.key === "travel")!.value).toBe(900);
    expect(res.metrics.find((m) => m.key === "area")!.value).toBeCloseTo((1560 * 1900) / 1e6, 5);
    // night-only mattress on the pull-out
    expect(res.children.some((c) => c.type === "part" && c.parentId === pull.id && c.modeOnly === "night")).toBe(true);
    // no pull-out when the bed is not longer than the frame
    const fixedBed = generateFurniture({ id: "g" }, withValues(p, { length: 1000 }));
    expect(fixedBed.children.some((c) => c.type === "group")).toBe(false);
  });

  it("slat bed: supports follow the load and the slat section", () => {
    const base = withValues(defaultFurniture("slatBed"), { depth: 1800, length: 1800 });
    const beams = (p: FurnitureParams) => named(p, /^Querholm/).length;
    const thin = withValues(base, { slatThickness: 12 });
    const thick = withValues(base, { slatThickness: 28 });
    expect(beams(thin)).toBeGreaterThan(beams(thick));
    expect(beams(withValues(base, { load: 500 }))).toBeGreaterThanOrEqual(beams(base));
    // fixed span always within the deflection limit
    for (const p of [thin, thick, base]) {
      const m = generateFurniture({ id: "g" }, p).metrics.find((x) => x.key === "deflFixed")!;
      expect(m.state).toBe("ok");
    }
  });

  it("slat bed: warns when the pull-out slats sag too much or rest too short", () => {
    const res = generateFurniture({ id: "g" }, withValues(defaultFurniture("slatBed"), { depth: 1000, length: 1900, slatThickness: 12 }));
    expect(res.issues.some((i) => /biegen sich/.test(i.message))).toBe(true);
    const tooLong = generateFurniture({ id: "g" }, withValues(defaultFurniture("slatBed"), { depth: 900, length: 1850 }));
    expect(tooLong.issues.some((i) => i.level === "error")).toBe(true);
  });

  it("beam formulas are consistent", () => {
    // 5 w L^4 / (384 E I) for w = 0.3 N/mm, L = 800, E = 10000, 69 × 18
    const I = (69 * 18 ** 3) / 12;
    expect(slatDeflection(0.3, 800, 10000, 69, 18)).toBeCloseTo((5 * 0.3 * 800 ** 4) / (384 * 10000 * I), 9);
    const L = maxSpan(0.3, 10000, 69, 18, 200);
    expect(slatDeflection(0.3, L, 10000, 69, 18)).toBeCloseTo(L / 200, 6);
    const h = requiredSlatHeight(0.3, 800, 10000, 69, 200);
    expect(slatDeflection(0.3, 800, 10000, 69, h)).toBeCloseTo(800 / 200, 6);
  });

  it("wheel-arch cabinet: side walls get the arch notch, volume shrinks with a bigger arch", () => {
    const p = defaultFurniture("wheelArchCabinet");
    // arch between the side walls: both reach the floor
    expect(named(p, /^Seitenwand/).every((s) => !s.cut)).toBe(true);
    // arch longer than the cabinet: both side walls are notched over it
    const over = withValues(p, { archStart: -50, archLength: 1000 });
    const sides = named(over, /^Seitenwand/);
    expect(sides).toHaveLength(2);
    for (const s of sides) expect(s.cut?.outline).toHaveLength(6);
    const vol = (q: FurnitureParams) => generateFurniture({ id: "g" }, q).metrics.find((m) => m.key === "vol")!.value;
    expect(vol(withValues(p, { archHeight: 400 }))).toBeLessThan(vol(p));
    expect(generateFurniture({ id: "g" }, withValues(p, { depth: 150, archDepth: 180 })).issues.some((i) => i.level === "error")).toBe(true);
  });

  it("cut list groups identical panels exactly", () => {
    const rows = kitCutList(generateFurniture({ id: "g" }, withValues(defaultFurniture("slatBed"), { depth: 1000, length: 1900 })).children);
    const fixedSlats = rows.find((r) => r.names.includes("Latte fest 1"))!;
    expect(fixedSlats.length).toBe(1000);
    expect(fixedSlats.width).toBe(69);
    expect(fixedSlats.thickness).toBe(22);
    expect(fixedSlats.count).toBe(11);
    expect(rows.every((r) => r.length >= r.width && r.width >= r.thickness)).toBe(true);
  });

  it("regenerating keeps part numbers and joint values; projects round-trip through the file format", () => {
    const pr = createProject();
    const g = addFurniture(pr, defaultFurniture("storageBench"), { name: "Bank", position: { x: 0, y: 900, z: 28 } });
    const lid = pr.nodes.find((n): n is GroupNode => n.type === "group" && n.parentId === g.id && !!n.joint)!;
    lid.joint!.value = 40;
    const side = pr.nodes.find((n) => n.id === `${g.id}:side-left`) as PartNode;
    const no = side.partNo;
    (findNode(pr, g.id) as GroupNode).furniture!.values.width = 1100;
    expect(regenerate(pr, g.id).filter((i) => i.level === "error")).toEqual([]);
    expect((pr.nodes.find((n) => n.id === `${g.id}:side-left`) as PartNode).partNo).toBe(no);
    expect((pr.nodes.find((n) => n.id === lid.id) as GroupNode).joint!.value).toBe(40);
    expect((pr.nodes.find((n) => n.id === `${g.id}:side-right`) as PartNode).transform.position.x).toBe(1100 - 15);
    const back = parseProjectFile(serializeProject(pr));
    expect((back.nodes.find((n) => n.id === g.id) as GroupNode).furniture).toEqual((findNode(pr, g.id) as GroupNode).furniture);
  });

  it("default bed and kitchen fit the Proace City L2 without overlaps, day and night", () => {
    const pr = createProject();
    const geom = vehicle(pr);
    const u = geom.usable;
    const bed = withValues(defaultFurniture("slatBed"), { width: Math.floor(u.clearWidthMax - 10), frameWidth: Math.floor(u.clearWidthBetweenArches - 10), depth: 1000, length: 1900 });
    const env = generateFurniture({ id: "x" }, bed).envelope;
    const pl = kitPlacement("front", env, u, 66 + 30);
    const g = addFurniture(pr, bed, { name: "Bett", position: pl.position, rotationZ: pl.rotationZ });
    const overlaps = () => analyzeStatic(pr, geom).filter((i) => i.kind === "overlap");
    expect(overlaps()).toEqual([]);
    const pull = pr.nodes.find((n): n is GroupNode => n.type === "group" && n.parentId === g.id && !!n.joint)!;
    const motion = analyzeMotion(pr, geom, pull.id)!;
    expect(motion.blocked).toBe(false);
    applyMode(pr, "night");
    expect(pull.joint!.value).toBe(900);
    expect(overlaps()).toEqual([]);
  });

  it("slat bed without back wall leaves room for a kitchen below; kitchen fronts do not overlap", () => {
    expect(named(defaultFurniture("slatBed"), /^Rückwand Unterbau/)).toHaveLength(1);
    expect(named(withValues(defaultFurniture("slatBed"), { backWall: 0 }), /^Rückwand Unterbau/)).toHaveLength(0);
    const pr = createProject();
    const geom = vehicle(pr);
    addFurniture(pr, defaultFurniture("rearKitchen"), { name: "Küche", position: { x: -590, y: 81, z: 28 } });
    expect(analyzeStatic(pr, geom).filter((i) => i.kind === "overlap")).toEqual([]);
    for (const g of pr.nodes) if (g.type === "group" && g.joint) expect(analyzeMotion(pr, geom, g.id)!.blocked, g.name).toBe(false);
  });

  it("bench lids open although their seat cushion lies on them (the cushion is lifted off)", () => {
    const pr = createProject();
    const geom = vehicle(pr);
    addFurniture(pr, defaultFurniture("storageBench"), { name: "Bank", position: { x: -400, y: 1300, z: 28 } });
    const lids = pr.nodes.filter((n): n is GroupNode => n.type === "group" && n.joint?.type === "revolute");
    expect(lids).toHaveLength(2);
    for (const l of lids) expect(analyzeMotion(pr, geom, l.id)!.blocked).toBe(false);
  });

  it("wheel-arch cabinet takes the arch from the vehicle and clears it", () => {
    const pr = createProject();
    const geom = vehicle(pr);
    const arch = archFromGeometry(geom)!;
    expect(arch.length).toBeGreaterThan(500);
    expect(arch.depth).toBeGreaterThan(50);
    const p = withValues(defaultFurniture("wheelArchCabinet"), { archLength: arch.length, archDepth: arch.depth, archHeight: arch.height, archStart: 60 });
    const res = generateFurniture({ id: "x" }, p);
    const pl = kitPlacement("left", res.envelope, geom.usable, arch.y0 - 60);
    addFurniture(pr, p, { name: "Radkastenschrank", position: pl.position, rotationZ: pl.rotationZ });
    const hits = analyzeStatic(pr, geom).filter((i) => i.kind === "overlap");
    expect(hits).toEqual([]);
  });
});
