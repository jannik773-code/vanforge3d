import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { DEG2RAD, RAD2DEG, roundTo } from "./units";
import type { Joint, SceneNode, Transform, Vec3 } from "./model";
import { tr } from "./i18n";

/** Matrix der Knotentransformation (ohne Gelenk). */
export function transformToMatrix(t: Transform): Matrix4 {
  const q = new Quaternion().setFromEuler(
    new Euler(t.rotation.x * DEG2RAD, t.rotation.y * DEG2RAD, t.rotation.z * DEG2RAD, "XYZ"),
  );
  return new Matrix4().compose(new Vector3(t.position.x, t.position.y, t.position.z), q, new Vector3(1, 1, 1));
}

/** Zerlegt eine starre Matrix in Position (mm) und Euler-Winkel (Grad). Ergebnis auf 1e-6 bereinigt. */
export function matrixToTransform(m: Matrix4): Transform {
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3();
  m.decompose(p, q, s);
  const e = new Euler().setFromQuaternion(q, "XYZ");
  const c = (v: number) => {
    const r = roundTo(v, 6);
    return Object.is(r, -0) ? 0 : r;
  };
  return {
    position: { x: c(p.x), y: c(p.y), z: c(p.z) },
    rotation: { x: c(e.x * RAD2DEG), y: c(e.y * RAD2DEG), z: c(e.z * RAD2DEG) },
  };
}

export function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l < 1e-12) return { x: 1, y: 0, z: 0 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function clampJointValue(j: Joint, value: number): number {
  if (!Number.isFinite(value)) return j.min;
  return Math.min(j.max, Math.max(j.min, value));
}

/** Zusätzliche Matrix durch den Gelenkwert (im lokalen System des Knotens). */
export function jointToMatrix(j: Joint, value: number = j.value): Matrix4 {
  const v = clampJointValue(j, value);
  const a = normalize(j.axis);
  if (j.type === "prismatic") {
    return new Matrix4().makeTranslation(a.x * v, a.y * v, a.z * v);
  }
  const p = j.pivot;
  const toPivot = new Matrix4().makeTranslation(p.x, p.y, p.z);
  const rot = new Matrix4().makeRotationAxis(new Vector3(a.x, a.y, a.z), v * DEG2RAD);
  const back = new Matrix4().makeTranslation(-p.x, -p.y, -p.z);
  return toPivot.multiply(rot).multiply(back);
}

/** Lokale Matrix inkl. Gelenk. overrides erlaubt, Gelenkwerte für Simulationen zu ersetzen. */
export function nodeLocalMatrix(node: SceneNode, jointOverrides?: ReadonlyMap<string, number>): Matrix4 {
  const m = transformToMatrix(node.transform);
  if (node.type === "group" && node.joint) {
    const value = jointOverrides?.get(node.id) ?? node.joint.value;
    m.multiply(jointToMatrix(node.joint, value));
  }
  return m;
}

export type NodeIndex = Map<string, SceneNode>;

export function indexNodes(nodes: readonly SceneNode[]): NodeIndex {
  return new Map(nodes.map((n) => [n.id, n]));
}

/** Weltmatrix (Fahrzeugkoordinaten, mm) eines Knotens durch Verkettung aller Eltern. */
export function worldMatrix(id: string, index: NodeIndex, jointOverrides?: ReadonlyMap<string, number>): Matrix4 {
  const chain: SceneNode[] = [];
  let cur = index.get(id);
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur.id)) throw new Error(tr("Zyklische Hierarchie bei Knoten {0}", cur.id));
    seen.add(cur.id);
    chain.push(cur);
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  const m = new Matrix4();
  for (let i = chain.length - 1; i >= 0; i--) m.multiply(nodeLocalMatrix(chain[i]!, jointOverrides));
  return m;
}

/** Weltmatrix des Elternsystems (ohne den Knoten selbst). */
export function parentWorldMatrix(node: SceneNode, index: NodeIndex): Matrix4 {
  return node.parentId ? worldMatrix(node.parentId, index) : new Matrix4();
}

export function childrenOf(nodes: readonly SceneNode[], parentId: string | null): SceneNode[] {
  return nodes.filter((n) => n.parentId === parentId);
}

export function descendantIds(nodes: readonly SceneNode[], id: string): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of nodes) {
      if (n.parentId === cur && !out.has(n.id)) {
        out.add(n.id);
        stack.push(n.id);
      }
    }
  }
  return out;
}

/** Oberster Vorfahre (Baugruppe auf Wurzelebene) eines Knotens. */
export function topLevelAncestor(id: string, index: NodeIndex): string {
  let cur = index.get(id);
  while (cur && cur.parentId) cur = index.get(cur.parentId);
  return cur ? cur.id : id;
}

export function applyMatrixToPoint(m: Matrix4, p: Vec3): Vec3 {
  const v = new Vector3(p.x, p.y, p.z).applyMatrix4(m);
  return { x: v.x, y: v.y, z: v.z };
}
