import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { canBeFlap, fixFlap, flapInfo, flapsOf, frontOfHandle, naturalDirection, setFlapDirection } from "../src/core/flaps";
import { analyzeMotion } from "../src/core/analysis";
import { defaultFurniture } from "../src/core/furnitureKit";
import { defaultCabinetParams } from "../src/core/generators";
import type { GroupNode, PartNode, Project } from "../src/core/model";
import { addCabinet, addFurniture, addPanel, createProject, findNode, groupNodes, regenerate } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { indexNodes, worldMatrix } from "../src/core/transforms";
import { projectGeometry } from "../src/vehicle/geometry";

/** World box of a part at its current joint values. */
function box(p: Project, id: string) {
  const n = findNode(p, id) as PartNode;
  const m = worldMatrix(id, indexNodes(p.nodes));
  const a = new Vector3(0, 0, 0).applyMatrix4(m);
  const b = new Vector3(n.size.x, n.size.y, n.size.z).applyMatrix4(m);
  return { min: a.clone().min(b), max: a.clone().max(b) };
}

/** Overhead cabinet with a fixed front, as older projects have it. side −1 = left wall, front faces +X. */
function overhead(side: -1 | 1, z = 700, rotationZ = 0) {
  const p = createProject("t");
  const X = (a: number, w: number) => (side < 0 ? -a - w : a);
  const back = addPanel(p, { name: "Rückwand", size: { x: 12, y: 500, z: 200 }, position: { x: X(660, 12), y: 600, z }, thicknessAxis: "x" });
  const front = addPanel(p, { name: "Klappe Schrank", size: { x: 12, y: 500, z: 200 }, position: { x: X(500, 12), y: 600, z }, thicknessAxis: "x" });
  const handle = addPanel(p, { name: "Push-Lock", size: { x: 10, y: 40, z: 20 }, position: { x: X(490, 10), y: 830, z: z + 20 }, thicknessAxis: "x", materialId: "alu" });
  handle.category = "hardware";
  handle.isHandle = true;
  const gid = groupNodes(p, [back.id, front.id, handle.id], "Schrank")!;
  findNode(p, gid)!.transform.rotation.z = rotationZ;
  return { p, gid, front: front.id, handle: handle.id, back: back.id };
}
const open = (p: Project, id: string) => {
  const j = (findNode(p, id) as GroupNode).joint!;
  j.value = j.max;
};
const round = (v: Vector3) => v.toArray().map((x) => Math.round(x) + 0);

describe("cabinet flaps", () => {
  for (const side of [-1, 1] as const)
    for (const dir of ["up", "down"] as const)
      it(`turns a fixed front into a flap: ${side < 0 ? "left" : "right"} wall, ${dir}`, () => {
        const { p, front, handle } = overhead(side);
        const before = box(p, front);
        expect(frontOfHandle(p, handle)).toBe(front);
        const g = setFlapDirection(p, front, dir)!;
        expect(flapInfo(p, g)?.direction).toBe(dir);
        // Closed: nothing moved
        expect(round(box(p, front).min)).toEqual(round(before.min));
        open(p, g);
        const b = box(p, front);
        // Level, at the hinge edge, reaching towards the centre of the van
        expect(Math.round(b.max.z - b.min.z)).toBe(12);
        expect(Math.round(dir === "up" ? b.max.z : b.min.z)).toBe(dir === "up" ? 900 : 700);
        expect(Math.round(side < 0 ? b.max.x : b.min.x)).toBe(side < 0 ? -300 : 300);
        // The handle rides on the free edge
        const h = box(p, handle);
        expect(Math.abs((h.min.x + h.max.x) / 2)).toBeLessThan(400);
      });

  it("keeps working in a turned cabinet", () => {
    const { p, front } = overhead(1, 700, 90);
    const before = box(p, front);
    const g = setFlapDirection(p, front, "up")!;
    open(p, g);
    // The front faced −X, turned by 90° it faces −Y
    expect(Math.round(box(p, front).min.y)).toBe(Math.round(before.min.y) - 200);
  });

  it("switches the direction, also while open, and becomes a fixed front again", () => {
    const { p, gid, front, handle } = overhead(-1);
    const start = [box(p, front), box(p, handle)];
    const g = setFlapDirection(p, front, "up")!;
    open(p, g);
    expect(setFlapDirection(p, g, "down")).toBe(g);
    expect(flapInfo(p, g)?.direction).toBe("down");
    const q = structuredClone(p);
    fixFlap(q, g);
    expect(naturalDirection(q, front)).toBe("down");
    setFlapDirection(p, g, "up");
    expect(flapsOf(p, gid)).toMatchObject({ fixed: [], movable: [{ direction: "up" }] });
    open(p, g);
    expect(fixFlap(p, g)).toBe(front);
    expect(naturalDirection(p, front)).toBe("up");
    expect(findNode(p, g)).toBeUndefined();
    expect(findNode(p, front)!.parentId).toBe(gid);
    expect(round(box(p, front).min)).toEqual(round(start[0]!.min));
    expect(round(box(p, handle).min)).toEqual(round(start[1]!.min));
    expect(flapsOf(p, gid).fixed).toEqual([front]);
  });

  it("stops before the roof", () => {
    const { p, front } = overhead(-1, 960);
    const geom = projectGeometry(p);
    const g = setFlapDirection(p, front, "up", geom)!;
    const j = (findNode(p, g) as GroupNode).joint!;
    expect(j.max).toBeGreaterThanOrEqual(45);
    expect(analyzeMotion(p, geom, g)!.blocked).toBe(false);
    expect((findNode(overheadFlapDown(p, g, geom), g) as GroupNode).joint!.max).toBe(90);
  });

  it("ignores lying boards, bought parts, drawers and seat lids", () => {
    const p = createProject("t");
    const lying = addPanel(p, { size: { x: 500, y: 400, z: 15 }, thicknessAxis: "z" });
    expect(canBeFlap(p, lying.id)).toBe(false);
    const cab = addCabinet(p, defaultCabinetParams());
    const bench = addFurniture(p, defaultFurniture("storageBench"), { name: "Bank", position: { x: 0, y: 1000, z: 0 } });
    for (const g of [cab, bench]) expect(flapsOf(p, g.id)).toEqual({ movable: [], fixed: [] });
    expect(canBeFlap(p, `${cab.id}:side-left`)).toBe(false);
  });

  it("parametric furniture keeps the direction as a parameter", () => {
    const p = createProject("t");
    const kit = addFurniture(p, defaultFurniture("wheelArchCabinet"), { name: "Schrank", position: { x: 0, y: 600, z: 0 } });
    expect(flapsOf(p, kit.id).movable.map((f) => f.direction)).toEqual(["down", "down"]);
    setFlapDirection(p, `${kit.id}:flap-top`, "up");
    regenerate(p, kit.id);
    expect(flapsOf(p, kit.id).movable.map((f) => f.direction)).toEqual(["up", "up"]);

    const cab = addCabinet(p, { ...defaultCabinetParams(), drawerCount: 0, flap: "up" });
    expect(flapInfo(p, `${cab.id}:flap`)?.direction).toBe("up");
    setFlapDirection(p, `${cab.id}:flap`, "down");
    expect(cab.generator!.flap).toBe("down");
    expect(flapInfo(parseProjectFile(serializeProject(p)), `${cab.id}:flap`)?.direction).toBe("down");
  });
});

function overheadFlapDown(p: Project, g: string, geom: ReturnType<typeof projectGeometry>): Project {
  setFlapDirection(p, g, "down", geom);
  return p;
}
