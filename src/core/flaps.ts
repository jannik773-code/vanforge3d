import { Matrix4, Vector3 } from "three";
import type { Axis, GroupNode, PartNode, Project, SceneNode } from "./model";
import type { VehicleGeometry } from "../vehicle/geometry";
import { analyzeMotion } from "./analysis";
import { FLAP_ANGLE, flapJoint, type FlapDirection } from "./flapJoint";
import { newId } from "./ids";
import { regenerate, ungroup } from "./project";
import { descendantIds, indexNodes, matrixToTransform, worldMatrix, type NodeIndex } from "./transforms";

/*
 * Cabinet flaps: a standing front that swings open upwards (hinged at its top edge) or downwards (hinged at its bottom
 * edge). A flap is an ordinary revolute joint, so motion check, storage access and the project file need nothing new.
 * Direction and hinge side are read back from the geometry and never stored a second time.
 */

/** A flap that opens less than this is not usable; the motion check then reports what is in the way. */
const MIN_ANGLE = 45;
const EPS = 0.5;
const AXES: readonly Axis[] = ["x", "y", "z"];

/** World matrices with every joint closed, so an open flap is judged like a closed one. */
function closedOverrides(project: Project): Map<string, number> {
  return new Map(project.nodes.flatMap((n) => (n.type === "group" && n.joint?.type === "revolute" && !n.joint.modes ? [[n.id, n.joint.min] as const] : [])));
}

/** Local axis (with sign) that is parallel to a world direction, null when the node is tilted against it. */
function localAxis(m: Matrix4, world: Vector3): { axis: Axis; sign: 1 | -1 } | null {
  const v = world.clone().transformDirection(m.clone().invert());
  for (const axis of AXES) if (Math.abs(v[axis]) > 0.999) return { axis, sign: v[axis] > 0 ? 1 : -1 };
  return null;
}

/** Upward axis of a standing panel; null for lying, tilted or bought parts. */
function standing(part: SceneNode | undefined, m: Matrix4): { axis: Axis; sign: 1 | -1 } | null {
  if (part?.type !== "part" || part.category !== "panel" || part.productId || part.fastenerId) return null;
  const up = localAxis(m, new Vector3(0, 0, 1));
  return up && up.axis !== part.thicknessAxis ? up : null;
}

function boxIn(node: PartNode, toFrame: Matrix4): { min: Vector3; max: Vector3 } {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const x of [0, node.size.x])
    for (const y of [0, node.size.y])
      for (const z of [0, node.size.z]) {
        const p = new Vector3(x, y, z).applyMatrix4(toFrame);
        min.min(p);
        max.max(p);
      }
  return { min, max };
}

/** Side of the front a handle sits on (+1 / −1 along the thickness axis), 0 when it does not touch the front. */
function handleSide(front: PartNode, handle: { min: Vector3; max: Vector3 }): 1 | -1 | 0 {
  const t = front.thicknessAxis;
  for (const a of AXES) if (a !== t && Math.min(handle.max[a], front.size[a]) - Math.max(handle.min[a], 0) <= 0) return 0;
  if (Math.abs(handle.max[t]) <= 2) return -1;
  if (Math.abs(handle.min[t] - front.size[t]) <= 2) return 1;
  return 0;
}

function handlesOf(project: Project, front: PartNode, index: NodeIndex, closed: ReadonlyMap<string, number>): { node: PartNode; side: 1 | -1 }[] {
  const inv = worldMatrix(front.id, index, closed).invert();
  const out: { node: PartNode; side: 1 | -1 }[] = [];
  for (const n of project.nodes) {
    if (n.type !== "part" || !n.isHandle || n.parentId !== front.parentId) continue;
    const side = handleSide(front, boxIn(n, inv.clone().multiply(worldMatrix(n.id, index, closed))));
    if (side) out.push({ node: n, side });
  }
  return out;
}

export function parametricOwner(project: Project, id: string): GroupNode | null {
  const index = indexNodes(project.nodes);
  let cur = index.get(index.get(id)?.parentId ?? "");
  while (cur) {
    if (cur.type === "group" && (cur.generator || cur.furniture)) return cur;
    cur = index.get(cur.parentId ?? "");
  }
  return null;
}

const jointOf = (project: Project, id: string): GroupNode | null => {
  const index = indexNodes(project.nodes);
  let cur = index.get(id);
  while (cur) {
    if (cur.type === "group" && cur.joint) return cur;
    cur = index.get(cur.parentId ?? "");
  }
  return null;
};

export interface FlapInfo {
  group: GroupNode;
  front: PartNode;
  direction: FlapDirection;
}

/** Reads a joint group as a cabinet flap; null for drawers, seat lids, folding backrests and other joints. */
export function flapInfo(project: Project, groupId: string): FlapInfo | null {
  const index = indexNodes(project.nodes);
  const g = index.get(groupId);
  if (g?.type !== "group" || g.joint?.type !== "revolute" || g.joint.modes) return null;
  const closed = closedOverrides(project);
  const pivot = new Vector3(g.joint.pivot.x, g.joint.pivot.y, g.joint.pivot.z).applyMatrix4(worldMatrix(g.id, index, closed));
  for (const n of project.nodes) {
    if (n.type !== "part" || n.parentId !== g.id) continue;
    const m = worldMatrix(n.id, index, closed);
    if (!standing(n, m)) continue;
    const b = boxIn(n, m);
    if (Math.abs(pivot.z - b.max.z) < EPS) return { group: g, front: n, direction: "up" };
    if (Math.abs(pivot.z - b.min.z) < EPS) return { group: g, front: n, direction: "down" };
  }
  return null;
}

/** Can this single part be turned into a flap? (a free standing board, not generated and not on the vehicle body) */
export function canBeFlap(project: Project, partId: string): boolean {
  const index = indexNodes(project.nodes);
  const n = index.get(partId);
  if (n?.type !== "part" || n.mount || jointOf(project, partId) || parametricOwner(project, partId)) return false;
  return !!standing(n, worldMatrix(partId, index));
}

/** The still fixed front a handle belongs to (e.g. an overhead cabinet from an older project). */
export function frontOfHandle(project: Project, handleId: string): string | null {
  const index = indexNodes(project.nodes);
  const h = index.get(handleId);
  if (h?.type !== "part" || !h.isHandle) return null;
  const closed = closedOverrides(project);
  for (const n of project.nodes) {
    if (n.type !== "part" || n.id === handleId || n.parentId !== h.parentId || !canBeFlap(project, n.id)) continue;
    if (handlesOf(project, n, index, closed).some((x) => x.node.id === handleId)) return n.id;
  }
  return null;
}

/** Direction the handle suggests: it sits on the free edge, so a handle near the top means "opens downwards". */
export function naturalDirection(project: Project, frontId: string): FlapDirection {
  const index = indexNodes(project.nodes);
  const front = index.get(frontId);
  if (front?.type !== "part") return "up";
  const z = (n: PartNode) => {
    const b = boxIn(n, worldMatrix(n.id, index));
    return (b.min.z + b.max.z) / 2;
  };
  const handle = handlesOf(project, front, index, new Map())[0];
  return handle && z(handle.node) > z(front) + EPS ? "down" : "up";
}

/** All flaps of an assembly: movable ones (joint group ids) and fixed fronts that can become one (part ids). */
export function flapsOf(project: Project, groupId: string): { movable: FlapInfo[]; fixed: string[] } {
  const inside = descendantIds(project.nodes, groupId);
  const movable: FlapInfo[] = [];
  const fixed: string[] = [];
  const index = indexNodes(project.nodes);
  const closed = closedOverrides(project);
  for (const n of project.nodes) {
    if (!inside.has(n.id)) continue;
    if (n.type === "group") {
      const f = n.joint ? flapInfo(project, n.id) : null;
      if (f) movable.push(f);
    } else if (n.category === "panel" && (/^Klappe\b/.test(n.name) || project.nodes.some((h) => h.type === "part" && h.isHandle && h.parentId === n.parentId))) {
      if (canBeFlap(project, n.id) && (/^Klappe\b/.test(n.name) || handlesOf(project, n, index, closed).length)) fixed.push(n.id);
    }
  }
  return { movable, fixed };
}

/** Side the front faces: where its handle sits, else away from the rest of the cabinet, else towards the van's centre line. */
function outward(project: Project, front: PartNode, index: NodeIndex, handles: { side: 1 | -1 }[]): 1 | -1 {
  if (handles.length) return handles[0]!.side;
  const t = front.thicknessAxis;
  const m = worldMatrix(front.id, index);
  const inv = m.clone().invert();
  const own = front.size[t] / 2;
  let sum = 0;
  if (front.parentId)
    for (const n of project.nodes) {
      if (n.type !== "part" || n.parentId !== front.parentId || n.id === front.id || n.category !== "panel") continue;
      const b = boxIn(n, inv.clone().multiply(worldMatrix(n.id, index)));
      sum += (b.min[t] + b.max[t]) / 2 - own;
    }
  if (Math.abs(sum) > EPS) return sum > 0 ? -1 : 1;
  const n = new Vector3().setComponent(AXES.indexOf(t), 1).transformDirection(m);
  const pos = new Vector3().setFromMatrixPosition(m);
  return n.x * pos.x > 0 ? -1 : 1;
}

/** The handle belongs to the free edge: mirrors it to the other half when it sits on the hinge side. */
function placeHandle(front: PartNode, handle: PartNode, up: { axis: Axis; sign: 1 | -1 }, dir: FlapDirection): void {
  const b = boxIn(handle, matrixOf(handle));
  const mid = (b.min[up.axis] + b.max[up.axis]) / 2;
  const h = front.size[up.axis];
  const inUpperHalf = up.sign > 0 ? mid > h / 2 : mid < h / 2;
  if (inUpperHalf === (dir === "down") || Math.abs(mid - h / 2) < EPS) return;
  handle.transform.position[up.axis] += h - 2 * mid;
}

const matrixOf = (n: SceneNode) => worldMatrix(n.id, new Map([[n.id, { ...n, parentId: null } as SceneNode]]));

/** Turns a fixed front into a flap together with its handles; returns the id of the new joint group. */
function makeFlap(project: Project, partId: string, dir: FlapDirection): string | null {
  if (!canBeFlap(project, partId)) return null;
  const index = indexNodes(project.nodes);
  const front = index.get(partId) as PartNode;
  const up = standing(front, worldMatrix(partId, index))!;
  const handles = handlesOf(project, front, index, new Map());
  const sign = outward(project, front, index, handles);
  const g: GroupNode = {
    id: newId("g"),
    type: "group",
    name: front.name,
    parentId: front.parentId,
    transform: structuredClone(front.transform),
    visible: true,
    locked: front.locked,
    ...(front.modeOnly ? { modeOnly: front.modeOnly } : {}),
    ...(front.modeTransforms ? { modeTransforms: front.modeTransforms } : {}),
    joint: flapJoint(front.size, { axis: front.thicknessAxis, sign }, dir, up),
  };
  delete front.modeTransforms;
  const inv = matrixOf(front).invert();
  for (const n of [front, ...handles.map((h) => h.node)]) {
    n.transform = matrixToTransform(inv.clone().multiply(matrixOf(n)));
    n.parentId = g.id;
  }
  for (const h of handles) {
    delete h.node.modeTransforms; // rides on the front now, whose group carries the day/night position
    placeHandle(front, h.node, up, dir);
  }
  project.nodes.splice(project.nodes.indexOf(front), 0, g);
  return g.id;
}

/** Stops the flap before it hits something fixed, e.g. the roof lining (in steps of 5°). */
function limitAngle(project: Project, geom: VehicleGeometry, groupId: string): void {
  const g = project.nodes.find((n) => n.id === groupId);
  if (g?.type !== "group" || !g.joint) return;
  g.joint.max = FLAP_ANGLE;
  const atRest = (n: SceneNode): SceneNode => (n.type === "group" && n.joint && !n.joint.modes ? { ...n, joint: { ...n.joint, value: n.joint.min } } : n);
  const r = analyzeMotion({ ...project, nodes: project.nodes.map(atRest) }, geom, groupId);
  // A closed door in the way is no reason for a stop: the flap opens fully once the door is open
  if (!r?.blocked || r.firstHit?.doorLeaf) return;
  const free = Math.floor(r.freeUntil / 5) * 5;
  if (free >= MIN_ANGLE) g.joint.max = free;
}

/**
 * Sets the opening direction of a flap. `id` is a fixed front or the joint group of a flap; parametric furniture gets the
 * direction as a parameter, so it survives a regeneration. Returns the id of the joint group (null = not possible).
 */
export function setFlapDirection(project: Project, id: string, dir: FlapDirection, geom?: VehicleGeometry): string | null {
  const flap = flapInfo(project, id);
  if (!flap) {
    const gid = makeFlap(project, id, dir);
    if (gid && geom) limitAngle(project, geom, gid);
    return gid;
  }
  const owner = parametricOwner(project, flap.group.id);
  if (flap.direction === dir) {
    // Picked again: the surroundings may have changed since the stop was set
    if (geom && !owner) limitAngle(project, geom, flap.group.id);
    return flap.group.id;
  }
  if (owner) {
    if (owner.furniture) owner.furniture.values.flapUp = dir === "up" ? 1 : 0;
    else owner.generator!.flap = dir;
    regenerate(project, owner.id);
    return flap.group.id;
  }
  const { group, front } = flap;
  const closed = closedOverrides(project);
  const index = indexNodes(project.nodes);
  const up = standing(front, worldMatrix(front.id, index, closed))!;
  const handles = handlesOf(project, front, index, closed);
  // The hinge already lies on the outer face, so it tells the outside even without a handle
  const inFront = new Vector3(group.joint!.pivot.x, group.joint!.pivot.y, group.joint!.pivot.z).applyMatrix4(matrixOf(front).invert());
  const sign = inFront[front.thicknessAxis] > front.size[front.thicknessAxis] / 2 ? 1 : -1;
  const j = flapJoint(front.size, { axis: front.thicknessAxis, sign }, dir, up);
  const m = matrixOf(front);
  const pivot = new Vector3(j.pivot.x, j.pivot.y, j.pivot.z).applyMatrix4(m);
  const axis = new Vector3(j.axis.x, j.axis.y, j.axis.z).transformDirection(m);
  group.joint = { ...j, pivot: { x: pivot.x, y: pivot.y, z: pivot.z }, axis: { x: axis.x, y: axis.y, z: axis.z } };
  for (const h of handles) {
    // Handle position in the front's system, then back into the group
    h.node.transform = matrixToTransform(m.clone().invert().multiply(matrixOf(h.node)));
    placeHandle(front, h.node, up, dir);
    h.node.transform = matrixToTransform(m.clone().multiply(matrixOf(h.node)));
  }
  if (geom) limitAngle(project, geom, group.id);
  return group.id;
}

/** Turns a free flap back into a fixed front. */
export function fixFlap(project: Project, groupId: string): string | null {
  const flap = flapInfo(project, groupId);
  if (!flap || parametricOwner(project, groupId)) return null;
  flap.group.joint!.value = flap.group.joint!.min;
  if (flap.group.modeTransforms) flap.front.modeTransforms = flap.group.modeTransforms;
  ungroup(project, groupId);
  return flap.front.id;
}
