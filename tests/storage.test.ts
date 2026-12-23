import { describe, expect, it } from "vitest";
import { analyzeStorage, REACH_MM } from "../src/core/storage";
import { defaultInventory, normalizeInventory, planInventory } from "../src/core/inventory";
import { createProject } from "../src/core/project";
import type { GroupNode, InventoryItem, PartNode, Project } from "../src/core/model";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { conceptGeometry } from "../src/examples/concepts";
import { buildPresetProject } from "../src/examples/presets";

const geom = conceptGeometry();

function part(p: Project, parentId: string | null, name: string, min: [number, number, number], size: [number, number, number]): PartNode {
  const n: PartNode = {
    id: `p${p.nodes.length}`,
    type: "part",
    name,
    parentId,
    partNo: `P-${p.nodes.length}`,
    category: "panel",
    size: { x: size[0], y: size[1], z: size[2] },
    thicknessAxis: "z",
    materialId: "poplar",
    grain: "none",
    edges: { front: false, back: false, left: false, right: false },
    transform: { position: { x: min[0], y: min[1], z: min[2] }, rotation: { x: 0, y: 0, z: 0 } },
    visible: true,
    locked: false,
  };
  p.nodes.push(n);
  return n;
}

function group(p: Project, name: string, parentId: string | null = null): GroupNode {
  const g: GroupNode = { id: `g${p.nodes.length}`, type: "group", name, parentId, transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, visible: true, locked: false };
  p.nodes.push(g);
  return g;
}

/** Closed box 600 × 800 × 400 mm (inside 564 × 764 × 382) on the floor between the wheel arches, at y = 1000. */
function closedBox(p: Project, lid: "fixed" | "lid" | "drawer") {
  const g = group(p, "Testkiste");
  const x0 = -560;
  const y0 = 1000;
  const z0 = 30;
  part(p, g.id, "Boden", [x0, y0, z0], [600, 800, 18]);
  part(p, g.id, "Seite links", [x0, y0, z0 + 18], [18, 800, 382]);
  part(p, g.id, "Seite rechts", [x0 + 582, y0, z0 + 18], [18, 800, 382]);
  part(p, g.id, "Rückwand", [x0 + 18, y0, z0 + 18], [564, 18, 382]);
  if (lid === "drawer") {
    // Drawer box (bottom, sides, front) that pulls out forwards
    const d = group(p, "Schublade", g.id);
    d.joint = { type: "prismatic", axis: { x: 0, y: 1, z: 0 }, pivot: { x: 0, y: 0, z: 0 }, min: 0, max: 500, value: 0 };
    part(p, d.id, "Schubladenboden", [x0 + 30, y0 + 30, z0 + 30], [540, 740, 12]);
    part(p, d.id, "Zarge links", [x0 + 30, y0 + 30, z0 + 42], [12, 740, 300]);
    part(p, d.id, "Zarge rechts", [x0 + 558, y0 + 30, z0 + 42], [12, 740, 300]);
    part(p, d.id, "Front", [x0 + 18, y0 + 782, z0 + 18], [564, 18, 382]);
  } else part(p, g.id, "Front", [x0 + 18, y0 + 782, z0 + 18], [564, 18, 382]);
  part(p, g.id, lid === "lid" ? "Deckel Testkiste" : "Platte oben", [x0, y0, z0 + 400], [600, 800, 18]);
  return g;
}

describe("storage analysis", () => {
  it("finds a closed box without access as optimizable, with a lid or drawer as good storage", () => {
    const litres: Record<string, { good: number; opt: number }> = {};
    for (const kind of ["fixed", "lid", "drawer"] as const) {
      const p = createProject();
      closedBox(p, kind);
      const a = analyzeStorage(p, geom, { motion: false });
      const c = a.compartments[0]!;
      expect(c.owner).toBe("Testkiste");
      // about 564 × 764 × 364 mm = 157 l, measured in 4 cm voxels
      expect(c.litres).toBeGreaterThan(110);
      expect(c.litres).toBeLessThan(170);
      litres[kind] = { good: a.totals.goodL, opt: a.totals.optimizableL };
      if (kind === "fixed") {
        expect(c.access).toBe("none");
        expect(a.hints.some((h) => h.kind === "closed")).toBe(true);
      } else expect(kind === "lid" ? ["flap", "top"] : ["drawer"]).toContain(c.access);
    }
    expect(litres.fixed!.good).toBe(0);
    expect(litres.fixed!.opt).toBeGreaterThan(100);
    expect(litres.lid!.opt).toBe(0);
    expect(litres.drawer!.opt).toBe(0);
  });

  it("measures packing boxes to the real panel faces, not in whole voxels", () => {
    const p = createProject();
    closedBox(p, "lid");
    const bin = analyzeStorage(p, geom, { motion: false }).compartments[0]!.bins[0]!;
    expect(bin.max.x - bin.min.x).toBe(564);
    expect(bin.max.y - bin.min.y).toBe(764);
    expect(bin.max.z - bin.min.z).toBe(382);
  });

  it("marks storage deeper than arm's reach behind an open side as optimizable", () => {
    const p = createProject();
    // Fixed platform 1.4 m long at 45 cm, open only at the front (y = 1700): the back end is out of reach
    const g = group(p, "Langes Podest");
    part(p, g.id, "Platte", [-560, 300, 450], [700, 1400, 18]);
    part(p, g.id, "Wand links", [-560, 300, 30], [18, 1400, 420]);
    part(p, g.id, "Wand rechts", [122, 300, 30], [18, 1400, 420]);
    part(p, g.id, "Rückwand", [-542, 300, 30], [664, 18, 420]);
    const a = analyzeStorage(p, geom, { motion: false });
    const c = a.compartments[0]!;
    expect(c.access).toBe("open");
    expect(c.deepL).toBeGreaterThan(50);
    expect(a.hints.some((h) => h.kind === "deep")).toBe(true);
    expect(REACH_MM).toBe(600);
  });

  it("finds an unused pocket between furniture and wall", () => {
    const p = createProject();
    // A wardrobe 20 cm off the left wall: the slot behind it is too narrow to stand in and not covered
    const g = group(p, "Schrank");
    part(p, g.id, "Korpus", [-560, 900, 30], [500, 600, 1000]);
    const a = analyzeStorage(p, geom, { motion: false });
    expect(a.cavities.length).toBeGreaterThan(0);
    expect(a.totals.wastedL).toBeGreaterThan(30);
    expect(a.hints[0]!.kind).toBe("wasted");
  });

  it("runs on every preset in both modes and reports night reach", () => {
    for (const id of ["klappsofa", "festbett", "laengsstau"] as const) {
      const a = analyzeStorage(buildPresetProject(id, "day"), geom);
      expect(a.totals.storageL, id).toBeGreaterThan(100);
      expect(a.totals.goodL + a.totals.optimizableL).toBe(a.totals.storageL);
      expect(a.totals.nightReachableL, id).toBeLessThanOrEqual(a.totals.storageL);
      expect(a.day.heat.length).toBe(a.grid.nx * a.grid.ny * a.grid.nz);
    }
    // Fixed bed: the garage under the bed is reached through the bed board, so it is out of reach at night
    const fest = analyzeStorage(buildPresetProject("festbett", "day"), geom);
    expect(fest.hints.some((h) => h.kind === "night")).toBe(true);
    expect(fest.totals.nightReachableL).toBeLessThan(fest.totals.goodL * 0.7);
  });
});

describe("inventory", () => {
  const one = (patch: Partial<InventoryItem>): InventoryItem => ({ id: "x", name: "Test", w: 300, d: 200, h: 200, kg: 2, frequency: "often", ...patch });

  it("packs items into a box and reports items that are too big", () => {
    const p = createProject();
    closedBox(p, "drawer");
    const a = analyzeStorage(p, geom, { motion: false });
    const plan = planInventory([one({ id: "a" }), one({ id: "big", w: 900, d: 900, h: 900 })], a, p);
    const fits = plan.placements.find((x) => x.itemId === "a")!;
    expect(fits.status).toBe("placed");
    expect(fits.access).toBe("drawer");
    const big = plan.placements.find((x) => x.itemId === "big")!;
    expect(big.status).toBe("unplaced");
    expect(big.note).toMatch(/Zu groß für jedes Fach/);
  });

  it("keeps upright items upright and lets soft items take the shape of the space", () => {
    const p = createProject();
    closedBox(p, "lid");
    const a = analyzeStorage(p, geom, { motion: false });
    // 50 cm tall but only 38 cm inside: lying it fits, standing it does not
    expect(planInventory([one({ h: 500, w: 300, d: 200 })], a, p).placements[0]!.status).toBe("placed");
    expect(planInventory([one({ h: 500, w: 300, d: 200, upright: true })], a, p).placements[0]!.status).toBe("unplaced");
    // A soft bag 60 × 60 × 20 cm (72 l) squeezes into the 56 × 76 × 38 cm box
    expect(planInventory([one({ w: 600, d: 600, h: 200, soft: true })], a, p).placements[0]!.status).toBe("placed");
  });

  it("runs out of space and says where an item would fit if the box were empty", () => {
    const p = createProject();
    closedBox(p, "drawer");
    const a = analyzeStorage(p, geom, { motion: false });
    const plan = planInventory([one({ id: "a", w: 500, d: 700, h: 150 }), one({ id: "b", w: 450, d: 650, h: 250 })], a, p);
    expect(plan.placed).toBe(1);
    expect(plan.placements.find((x) => x.status === "unplaced")!.note).toMatch(/Kein Platz mehr frei/);
  });

  it("counts modelled products as built in and puts daily items where they are easy to reach", () => {
    const p = buildPresetProject("festbett", "day");
    const a = analyzeStorage(p, geom);
    const plan = planInventory(defaultInventory(), a, p);
    const status = (id: string) => plan.placements.find((x) => x.itemId === id)!.status;
    expect(status("kuehlbox")).toBe("builtin");
    expect(status("powerstation")).toBe("builtin");
    expect(status("wasser")).toBe("builtin");
    const night = plan.placements.find((x) => x.itemId === "nacht")!;
    expect(night.status).toBe("placed");
    expect(night.nightOk).toBe(true);
    expect(plan.pieces).toBe(defaultInventory().filter((i) => i.enabled !== false).reduce((s, i) => s + (i.count ?? 1), 0));
    expect(plan.placed).toBeGreaterThan(8);
  });

  it("is stored in the project file and survives a round trip", () => {
    const p = createProject();
    p.planning = { inventory: defaultInventory() };
    const back = parseProjectFile(serializeProject(p));
    expect(back.planning?.inventory).toEqual(p.planning.inventory);
    expect(normalizeInventory([{ name: "Kiste", w: -5, frequency: "x" }])[0]).toMatchObject({ w: 10, frequency: "often" });
  });
});
