import { Vector3 } from "three";
import type { Axis, Joint, Vec3 } from "./model";

export type FlapDirection = "up" | "down";

/** Fully open: the front stands level. */
export const FLAP_ANGLE = 90;
const AXES: readonly Axis[] = ["x", "y", "z"];

/**
 * Hinge of a flap in the local system of its front (box from the origin to `size`).
 * normal = axis and side the front faces, up = axis and side that point upwards.
 */
export function flapJoint(size: Vec3, normal: { axis: Axis; sign: 1 | -1 }, dir: FlapDirection, up: { axis: Axis; sign: 1 | -1 } = { axis: "z", sign: 1 }): Joint {
  const unit = (d: { axis: Axis; sign: number }) => new Vector3().setComponent(AXES.indexOf(d.axis), d.sign);
  const n = unit(normal);
  const u = unit(up);
  // up: the free lower edge (−u) turns towards the outside (n); down: the free upper edge (+u) does
  const axis = dir === "up" ? new Vector3().crossVectors(n, u) : new Vector3().crossVectors(u, n);
  const pivot = { x: 0, y: 0, z: 0 };
  pivot[normal.axis] = normal.sign > 0 ? size[normal.axis] : 0;
  pivot[up.axis] = (dir === "up") === up.sign > 0 ? size[up.axis] : 0;
  const c = (v: number) => (v === 0 ? 0 : v);
  return { type: "revolute", axis: { x: c(axis.x), y: c(axis.y), z: c(axis.z) }, pivot, min: 0, max: FLAP_ANGLE, value: 0, label: "Klappe" };
}
