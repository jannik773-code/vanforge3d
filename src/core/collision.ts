import { Matrix4, Vector3 } from "three";
import type { Vec3 } from "./model";

/**
 * Orientierter Quader (OBB) in Fahrzeugkoordinaten (mm).
 * Kollisionsprüfung:
 *  - Broad-Phase: achsparallele Hüllquader (AABB) – nur Vorauswahl.
 *  - Narrow-Phase: Separating-Axis-Test (15 Achsen) zwischen konvexen Quadern.
 *    Die Eindringtiefe ist die minimale Überlappung über alle Trennachsen und damit für
 *    zwei konvexe Quader die exakte minimale Verschiebung zum Trennen (MTV).
 *  - Abstände: Für getrennte Quader liefert der größte Spalt über alle Achsen eine
 *    UNTERE Schranke des echten Abstands. Abstandswarnungen sind daher konservativ
 *    (eher zu früh als zu spät).
 */
export interface OBB {
  center: Vector3;
  /** normierte lokale Achsen */
  axes: [Vector3, Vector3, Vector3];
  /** halbe Kantenlängen */
  half: [number, number, number];
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

/** OBB eines Quaders, der lokal von (0,0,0) bis size reicht und mit world transformiert ist. */
export function obbFromBox(world: Matrix4, size: Vec3): OBB {
  const center = new Vector3(size.x / 2, size.y / 2, size.z / 2).applyMatrix4(world);
  const e = world.elements;
  // Spalten der Rotationsmatrix (Annahme: Skalierung 1, starre Transformation)
  const ax = new Vector3(e[0], e[1], e[2]).normalize();
  const ay = new Vector3(e[4], e[5], e[6]).normalize();
  const az = new Vector3(e[8], e[9], e[10]).normalize();
  return { center, axes: [ax, ay, az], half: [Math.abs(size.x) / 2, Math.abs(size.y) / 2, Math.abs(size.z) / 2] };
}

export function obbFromMinMax(min: Vec3, max: Vec3): OBB {
  return obbFromBox(new Matrix4().makeTranslation(min.x, min.y, min.z), {
    x: max.x - min.x,
    y: max.y - min.y,
    z: max.z - min.z,
  });
}

export function aabbOfObb(o: OBB): AABB {
  const ext = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const a = o.axes[i]!;
    const h = o.half[i]!;
    ext[0]! += Math.abs(a.x) * h;
    ext[1]! += Math.abs(a.y) * h;
    ext[2]! += Math.abs(a.z) * h;
  }
  return {
    min: { x: o.center.x - ext[0]!, y: o.center.y - ext[1]!, z: o.center.z - ext[2]! },
    max: { x: o.center.x + ext[0]!, y: o.center.y + ext[1]!, z: o.center.z + ext[2]! },
  };
}

export function aabbOverlap(a: AABB, b: AABB, margin = 0): boolean {
  return (
    a.min.x - margin <= b.max.x &&
    a.max.x + margin >= b.min.x &&
    a.min.y - margin <= b.max.y &&
    a.max.y + margin >= b.min.y &&
    a.min.z - margin <= b.max.z &&
    a.max.z + margin >= b.min.z
  );
}

export interface SatResult {
  /** true, wenn sich die Volumina mit mehr als eps durchdringen */
  intersects: boolean;
  /** Eindringtiefe in mm (> 0 bei Durchdringung), sonst 0 */
  depth: number;
  /** größter Spalt in mm (> 0 wenn getrennt; untere Schranke des Abstands), sonst 0 */
  gap: number;
  /** Achse der minimalen Durchdringung bzw. des größten Spalts */
  axis: Vector3;
}

function projectRadius(o: OBB, axis: Vector3): number {
  return (
    o.half[0] * Math.abs(o.axes[0].dot(axis)) +
    o.half[1] * Math.abs(o.axes[1].dot(axis)) +
    o.half[2] * Math.abs(o.axes[2].dot(axis))
  );
}

/** Separating-Axis-Test zweier OBB. eps: Berührung bis eps mm gilt nicht als Durchdringung. */
export function satObb(a: OBB, b: OBB, eps = 1e-3): SatResult {
  const candidates: Vector3[] = [...a.axes, ...b.axes];
  for (const u of a.axes) {
    for (const v of b.axes) {
      const c = new Vector3().crossVectors(u, v);
      const len = c.length();
      if (len > 1e-6) candidates.push(c.divideScalar(len));
    }
  }
  const d = new Vector3().subVectors(b.center, a.center);
  let minOverlap = Infinity;
  let minAxis = candidates[0]!.clone();
  let maxGap = -Infinity;
  let gapAxis = candidates[0]!.clone();
  for (const axis of candidates) {
    const dist = Math.abs(d.dot(axis));
    const overlap = projectRadius(a, axis) + projectRadius(b, axis) - dist;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      minAxis = axis.clone();
    }
    if (-overlap > maxGap) {
      maxGap = -overlap;
      gapAxis = axis.clone();
    }
  }
  if (minOverlap > eps) {
    return { intersects: true, depth: minOverlap, gap: 0, axis: minAxis };
  }
  return { intersects: false, depth: 0, gap: Math.max(0, maxGap), axis: gapAxis };
}

/** Punkt in OBB? (für Tests/Messwerkzeug) */
export function pointInObb(o: OBB, p: Vector3, eps = 0): boolean {
  const d = new Vector3().subVectors(p, o.center);
  for (let i = 0; i < 3; i++) if (Math.abs(d.dot(o.axes[i]!)) > o.half[i]! + eps) return false;
  return true;
}
