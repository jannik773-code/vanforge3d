import { worldBoxes } from "./buildGenerator";
import type { Project, Vec3 } from "./model";
import type { VehicleGeometry } from "../vehicle/geometry";

const GAP = 20;
const STEP = 40;

/**
 * Free spot on the finished floor between the wheel arches for a box of the given size, nearest to the middle of the
 * cargo space. Without a free spot the middle itself is returned; the collision check then marks the overlap.
 */
export function freeFloorSpot(project: Project, geom: VehicleGeometry, size: Vec3): Vec3 {
  const { usable: u } = geom;
  const z = u.finishedFloorZ;
  const halfW = u.clearWidthBetweenArches / 2;
  const middle: Vec3 = { x: -size.x / 2, y: Math.max(0, u.cargoLength / 2 - size.y / 2), z };
  const taken = worldBoxes(project, "day").concat(worldBoxes(project, "night"));
  const free = (x: number, y: number) =>
    !taken.some((b) => b.min.x < x + size.x + GAP && b.max.x > x - GAP && b.min.y < y + size.y + GAP && b.max.y > y - GAP && b.min.z < z + size.z && b.max.z > z);
  let best: { at: Vec3; d: number } | null = null;
  for (let y = GAP; y + size.y <= u.cargoLength - GAP; y += STEP)
    for (let x = -halfW + GAP; x + size.x <= halfW - GAP; x += STEP) {
      const d = Math.hypot(x - middle.x, y - middle.y);
      if ((!best || d < best.d) && free(x, y)) best = { at: { x: Math.round(x), y, z }, d };
    }
  return best?.at ?? middle;
}
