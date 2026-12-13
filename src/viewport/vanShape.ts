import { BufferGeometry, Float32BufferAttribute, Shape, ShapeGeometry, SplineCurve, Vector2 } from "three";

/**
 * Außenform des Fahrzeugs (reine Darstellung, Fahrzeugkoordinaten in mm: X rechts, Y vorne, Z oben).
 * Lage aus bestätigten Außenmaßen; Konturen (Haube, Scheibe, Front, Leuchten) nach Fotos des
 * Nutzerfahrzeugs GESCHÄTZT. Die Kollisionsprüfung nutzt diese Form NICHT.
 */
export interface VanDims {
  y0: number; // Heck (Y)
  y1: number; // Front (Y)
  zg: number; // Fahrbahn (Z)
  zr: number; // Dach außen (Z)
  hw: number; // halbe Außenbreite
  rearAxle: number;
  frontAxle: number;
  wheelR: number;
  wsBase: [number, number]; // Scheibenfuß (y, z)
  wsTop: [number, number]; // Scheibenoberkante (y, z)
  /** Schiebetür rechts, lichte Öffnung (aus Fahrzeugdaten; Status siehe Maßliste) */
  door: { front: number; width: number; height: number };
}

export const BEVEL = 95;
export const ARCH_R = 400;
export const SILL = 280; // Unterkante Schweller über Fahrbahn

type P = [number, number];

function spline(pts: P[], n: number): P[] {
  const c = new SplineCurve(pts.map(([a, b]) => new Vector2(a, b)));
  return c.getPoints(n).map((v) => [v.x, v.y] as P);
}

export interface Profile {
  /** Front von unten (Schweller) bis Haubenvorderkante, z steigend */
  front: P[];
  /** Oberseite: Haube, Scheibe, Dach, Heckkante – y fallend */
  top: P[];
  zb: number;
}

const profileCache = new WeakMap<VanDims, Profile>();

export function profile(d: VanDims): Profile {
  const hit = profileCache.get(d);
  if (hit) return hit;
  const { y0, y1, zg } = d;
  const FA = d.frontAxle;
  const Z = (z: number) => zg + z;
  const zb = Z(SILL);
  const front = spline(
    [
      [y1 - 160, zb],
      [y1 - 40, Z(330)],
      [y1, Z(450)],
      [y1 - 5, Z(600)],
      [y1 - 38, Z(760)],
      [y1 - 105, Z(895)],
      [y1 - 195, Z(995)],
      [y1 - 285, Z(1048)],
      [y1 - 370, Z(1064)],
    ],
    48,
  );
  const hood = spline(
    [
      [y1 - 370, Z(1064)],
      [FA + 300, Z(1128)],
      [FA - 60, Z(1180)],
      [d.wsBase[0], d.wsBase[1]],
    ],
    24,
  ).slice(1);
  const roofFront = spline(
    [
      [d.wsTop[0], d.wsTop[1]],
      [d.wsTop[0] - 110, Z(1792)],
      [d.wsTop[0] - 290, d.zr],
    ],
    10,
  );
  const rear = spline(
    [
      [y0 + 190, d.zr - 6],
      [y0 + 45, d.zr - 16],
      [y0 + 9, d.zr - 120],
      [y0 + 5, d.zr - 230],
    ],
    12,
  );
  const top: P[] = [...hood, ...roofFront, ...rear, [y0, zb + 130]];
  const p = { front, top, zb };
  profileCache.set(d, p);
  return p;
}

/** Seitenprofil (Y, Z) der Karosserie mit Radausschnitten. */
export function profileShape(d: VanDims): Shape {
  const { y0, zg, rearAxle, frontAxle } = d;
  const pr = profile(d);
  const s = new Shape();
  const zb = pr.zb;
  const ac = zg + d.wheelR;
  const dz = zb - ac;
  const dy = Math.sqrt(Math.max(0, ARCH_R * ARCH_R - dz * dz));
  const a0 = Math.atan2(dz, -dy);
  const a1 = Math.atan2(dz, dy);
  s.moveTo(y0 + 70, zb);
  s.lineTo(rearAxle - dy, zb);
  s.absarc(rearAxle, ac, ARCH_R, a0, a1, true);
  s.lineTo(frontAxle - dy, zb);
  s.absarc(frontAxle, ac, ARCH_R, a0, a1, true);
  for (const [y, z] of pr.front) s.lineTo(y, z);
  for (const [y, z] of pr.top) s.lineTo(y, z);
  s.quadraticCurveTo(y0, zb, y0 + 70, zb);
  return s;
}

function interp(pts: P[], key: 0 | 1, v: number): number {
  const out = key === 0 ? 1 : 0;
  // Punkte sind in key monoton (steigend oder fallend)
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const lo = Math.min(a[key], b[key]);
    const hi = Math.max(a[key], b[key]);
    if (v >= lo && v <= hi) {
      const t = hi === lo ? 0 : (v - a[key]) / (b[key] - a[key]);
      return a[out] + t * (b[out] - a[out]);
    }
  }
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  return Math.abs(v - first[key]) < Math.abs(v - last[key]) ? first[out] : last[out];
}

/** Vorderste Y-Lage der Front in Höhe z (Mittelebene). */
export function frontYAt(d: VanDims, z: number): number {
  return interp(profile(d).front, 1, z);
}

/** Oberkante (Haube/Scheibe/Dach) bei Länge y. */
export function topZAt(d: VanDims, y: number): number {
  return interp(profile(d).top, 0, y);
}

const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Abrundung der Frontecken in der Draufsicht: Rücksprung (mm) an Querlage x und ursprünglicher Länge y. */
export function frontPull(d: VanDims, x: number, y: number): number {
  const k = Math.min(1, Math.abs(x) / d.hw);
  return ss(d.frontAxle + 250, d.y1, y) * 300 * Math.pow(k, 3.2);
}

/** Breite der Außenhaut in Abhängigkeit von Höhe/Länge (Dacheinzug, schmalere Nase, eingezogener Schweller). */
export function halfWidthAt(d: VanDims, y: number, z: number): number {
  const belt = d.zg + 1100;
  const zb = d.zg + SILL;
  let f = 1;
  if (z > belt) f -= 0.085 * Math.pow(Math.min(1, (z - belt) / (d.zr - belt)), 1.5);
  else f -= 0.018 * Math.pow(Math.min(1, (belt - z) / (belt - zb)), 2);
  const noseStart = d.frontAxle + 200;
  if (y > noseStart) f *= 1 - 0.045 * ((y - noseStart) / (d.y1 - noseStart)) ** 2;
  return d.hw * f;
}

/**
 * Tatsächliche Außenkante (|x|) der Seitenwand an (y, z) – berücksichtigt die Abrundung (Fase) zur
 * Dach-, Front- und Heckkante. Für Fugen, Scheiben, Leisten, die auf der Wand liegen sollen.
 */
export function sideX(d: VanDims, y: number, z: number): number {
  const pr = profile(d);
  const dist = Math.min(topZAt(d, y) - z, z - pr.zb, y - d.y0, frontYAt(d, z) - y);
  const hwz = halfWidthAt(d, y, z);
  if (dist >= BEVEL) return hwz;
  const t = Math.max(0, dist) / BEVEL;
  // Viertelkreis-Fase
  const inset = BEVEL * (1 - Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t))));
  return hwz - inset;
}

/** Y-Lage der Frontfläche an (x, z) inkl. Eckenabrundung (für Scheinwerfer, Grill, Stoßfänger). */
export function noseY(d: VanDims, x: number, z: number): number {
  const y = frontYAt(d, z);
  return y - frontPull(d, x, y);
}

/** Linienzug unterteilen, damit er der gewölbten Außenhaut folgt. */
export function densify(pts: P[], step: number, closed = false): P[] {
  const src = closed ? [...pts, pts[0]!] : pts;
  const out: P[] = [];
  for (let i = 0; i < src.length - 1; i++) {
    const [a, b] = [src[i]!, src[i + 1]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  if (!closed) out.push(src[src.length - 1]!);
  return out;
}

export function roundedRect(y0: number, y1: number, z0: number, z1: number, r: number, seg = 5): P[] {
  const pts: P[] = [];
  const corner = (cy: number, cz: number, a0: number) => {
    for (let i = 0; i <= seg; i++) {
      const a = a0 + (i / seg) * (Math.PI / 2);
      pts.push([cy + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  };
  corner(y1 - r, z0 + r, -Math.PI / 2);
  corner(y1 - r, z1 - r, 0);
  corner(y0 + r, z1 - r, Math.PI / 2);
  corner(y0 + r, z0 + r, Math.PI);
  return pts;
}

/** Fläche in (Y, Z) auf die Fahrzeugseite projizieren (Scheiben, Klappen). Dichte Triangulierung, damit sie der Wölbung folgt. */
export function sideGeometry(d: VanDims, pts: P[], side: 1 | -1, out = 4): BufferGeometry {
  const shape = new Shape(densify(pts, 60, true).map(([y, z]) => new Vector2(y, z)));
  // Innenpunkte als Raster ergänzen: ShapeGeometry trianguliert nur den Rand – für gewölbte Flächen
  // wird daher die Fläche zusätzlich in Streifen zerlegt.
  const g = subdividedShape(shape, 80);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getX(i);
    const z = pos.getY(i);
    pos.setXYZ(i, side * (sideX(d, y, z) + out), y, z);
  }
  pos.needsUpdate = true;
  if (side < 0) flipWinding(g);
  g.computeVertexNormals();
  return g;
}

/** Flächen in Querlage (x, z) auf die Front projizieren (Grill, Scheinwerfer, Kennzeichen). */
export function noseGeometry(d: VanDims, pts: P[], out = 2): BufferGeometry {
  const g = subdividedShape(new Shape(densify(pts, 40, true).map(([x, z]) => new Vector2(x, z))), 50);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getY(i);
    pos.setXYZ(i, x, noseY(d, x, z) + out, z);
  }
  pos.needsUpdate = true;
  // ShapeGeometry zeigt nach +Z; nach Umlegen zeigt die Fläche nach +Y (vorne) – Wicklung passt
  flipWinding(g);
  g.computeVertexNormals();
  return g;
}

/** Schmales Band entlang eines Linienzugs auf der Seitenwand (Spaltmaß, Sicke, Leiste). */
export function sideRibbon(d: VanDims, pts: P[], side: 1 | -1, width: number, out = 1.5, closed = false): BufferGeometry {
  const line = densify(pts, 25, closed);
  if (closed) line.push(line[0]!);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    let ty = b[0] - a[0];
    let tz = b[1] - a[1];
    const l = Math.hypot(ty, tz) || 1;
    ty /= l;
    tz /= l;
    const [y, z] = line[i]!;
    for (const s of [-1, 1]) {
      const py = y - tz * s * (width / 2);
      const pz = z + ty * s * (width / 2);
      pos.push(side * (sideX(d, py, pz) + out), py, pz);
    }
    if (i > 0) {
      const k = (i - 1) * 2;
      if (side > 0) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
      else idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Band auf der Front, Linienzug in (x, z). */
export function noseRibbon(d: VanDims, pts: P[], width: number, out = 2): BufferGeometry {
  const line = densify(pts, 20);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < line.length; i++) {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    let tx = b[0] - a[0];
    let tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    const [x, z] = line[i]!;
    for (const s of [-1, 1]) {
      const px = x - tz * s * (width / 2);
      const pz = z + tx * s * (width / 2);
      pos.push(px, noseY(d, px, pz) + out, pz);
    }
    if (i > 0) {
      const k = (i - 1) * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function flipWinding(g: BufferGeometry) {
  const idx = g.index;
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, a);
    }
    idx.needsUpdate = true;
  }
}

/**
 * Fläche einer (konvexen oder einfachen) Kontur in ein feines Dreiecksnetz zerlegen: Streifen in
 * der ersten Koordinate, damit projizierte Flächen der Wölbung folgen.
 */
function subdividedShape(shape: Shape, step: number): BufferGeometry {
  const base = new ShapeGeometry(shape);
  // Dreiecke rekursiv teilen, bis alle Kanten kürzer als step sind
  const pos = base.attributes.position!;
  const idx = base.index!;
  let tris: number[][] = [];
  for (let i = 0; i < idx.count; i += 3) {
    const t: number[] = [];
    for (let k = 0; k < 3; k++) {
      const j = idx.getX(i + k);
      t.push(pos.getX(j), pos.getY(j));
    }
    tris.push(t);
  }
  // Längste Kante halbieren (statt 1:4-Teilung): schmale Streifen bleiben so schlank im Dreieckshaushalt
  for (let pass = 0; pass < 16; pass++) {
    const next: number[][] = [];
    let split = false;
    for (const t of tris) {
      const [ax, ay, bx, by, cx, cy] = t as [number, number, number, number, number, number];
      const lab = Math.hypot(bx - ax, by - ay);
      const lbc = Math.hypot(cx - bx, cy - by);
      const lca = Math.hypot(ax - cx, ay - cy);
      const m = Math.max(lab, lbc, lca);
      if (m <= step) {
        next.push(t);
        continue;
      }
      split = true;
      if (m === lab) {
        const mx = (ax + bx) / 2;
        const my = (ay + by) / 2;
        next.push([ax, ay, mx, my, cx, cy], [mx, my, bx, by, cx, cy]);
      } else if (m === lbc) {
        const mx = (bx + cx) / 2;
        const my = (by + cy) / 2;
        next.push([ax, ay, bx, by, mx, my], [ax, ay, mx, my, cx, cy]);
      } else {
        const mx = (cx + ax) / 2;
        const my = (cy + ay) / 2;
        next.push([ax, ay, bx, by, mx, my], [mx, my, bx, by, cx, cy]);
      }
    }
    tris = next;
    if (!split) break;
  }
  base.dispose();
  const out: number[] = [];
  for (const t of tris) out.push(t[0]!, t[1]!, 0, t[2]!, t[3]!, 0, t[4]!, t[5]!, 0);
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(out, 3));
  const ix: number[] = [];
  for (let i = 0; i < out.length / 3; i++) ix.push(i);
  g.setIndex(ix);
  return g;
}

/** Schiebetürblatt (mm): hinten/vorne in Y, unten/oben in Z. */
export function slideDoorPanel(d: VanDims) {
  const rear = d.door.front - d.door.width - 110;
  const front = d.door.front + 70;
  const bottom = d.zg + 300;
  const top = Math.min(d.door.height + 85, d.zr - 75);
  return { rear, front, bottom, top };
}
