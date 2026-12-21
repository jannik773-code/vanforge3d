import { wallPillars } from "../core/wallCladding";
import { roofCurve, sweepOn } from "../vehicle/roof";
import { makeSweepGeometry } from "./materialLook";
import { useEffect, useMemo } from "react";
import { BackSide, BufferGeometry, CanvasTexture, CatmullRomCurve3, TubeGeometry, DoubleSide, Float32BufferAttribute, Matrix4, MeshStandardMaterial, RepeatWrapping, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import { windowHolePatch } from "./windowModel";

/**
 * Laderaum wie im Original (Proace City / Berlingo-Plattform, nach Fotos):
 * weiß lackierter Stahlboden mit Längssicken und runden Prägungen, Verzurrösen,
 * Radkästen mit fächerförmigen Rippen, untere schwarze Kunststoffverkleidung mit Rillen,
 * weiße Blechwände mit Säulen und Erleichterungslöchern, Dach mit Querspriegeln,
 * schwarze Ladekantenleiste mit Schließbügeln. Alle Maße in mm (Fahrzeugkoordinaten).
 * Darstellung – die Planungsmaße (Boden Z = 0, Wände, Radkästen) bleiben unverändert.
 */

const RIB_H = 7; // Sickenhöhe Boden

/** Höhenprofil des Bodens: 0 = Sickenoberkante (Planungsboden), Fläche dazwischen -RIB_H. */
function floorHeight(x: number, y: number, hw: number, L: number): number {
  const ss = (a: number, b: number, v: number) => {
    const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  const mid = L * 0.5;
  let h = -RIB_H;
  // Längssicken in zwei Feldern (hinten / vorne), Teilung 92 mm, Oberseite 46 mm, Flanken 14 mm
  const fields: [number, number][] = [
    [215, mid - 95],
    [mid + 95, L - 215],
  ];
  const ax = Math.abs(x);
  if (ax < hw - 110) {
    const P = 92;
    const u = (((x + P / 2) % P) + P) % P - P / 2; // -P/2 … P/2 um die Sickenmitte
    for (const [y0, y1] of fields) {
      if (y < y0 - 40 || y > y1 + 40) continue;
      // abgerundete Enden: Abstand zur Mittellinie bzw. zum Endkreis
      const endDist = Math.min(y - y0, y1 - y);
      const r = endDist >= 0 ? Math.abs(u) : Math.hypot(u, endDist);
      h = Math.max(h, -RIB_H + RIB_H * (1 - ss(23, 37, r)));
    }
  }
  // Runde Buckel in Querbändern (hinten, Mitte, vorne), abwechselnd auf und zwischen den Sicken
  const rows: [number, number][] = [
    [70, 0],
    [150, 0.5],
    [mid - 45, 0],
    [mid + 45, 0.5],
    [L - 150, 0.5],
    [L - 70, 0],
  ];
  if (ax < hw - 80)
    for (const [ry, off] of rows) {
      if (Math.abs(y - ry) > 24) continue;
      const P = 92;
      const u = (((x + P / 2 + off * P) % P) + P) % P - P / 2;
      const r = Math.hypot(u, y - ry);
      h = Math.max(h, -RIB_H + (RIB_H + 1) * (1 - ss(11, 21, r)));
    }
  return h;
}

function floorGeometry(hw: number, L: number): BufferGeometry {
  const nx = Math.ceil((2 * hw) / 9);
  const ny = Math.ceil(L / 14);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= ny; j++) {
    const y = (L * j) / ny;
    for (let i = 0; i <= nx; i++) {
      const x = -hw + (2 * hw * i) / nx;
      pos.push(x, y, floorHeight(x, y, hw, L));
    }
  }
  const row = nx + 1;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * row + i;
      idx.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Eingebrannte Verschattung: Täler und Flanken dunkler, Sickenkuppen hell – so sind die
  // Sicken auch bei weichem Licht gut zu sehen (wie auf dem Foto).
  const n = g.attributes.normal!;
  const col: number[] = [];
  for (let i = 0; i < n.count; i++) {
    const z = pos[i * 3 + 2]!;
    const up = Math.max(0, n.getZ(i));
    const t = Math.min(1, Math.max(0, (z + RIB_H) / RIB_H));
    const k = (0.8 + 0.2 * t) * (0.55 + 0.45 * up ** 6);
    col.push(k, k, k * 1.01);
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  return g;
}

/**
 * Radkasten-Buckel als glatte Blechprägung (wie im Original): oben gewölbt, zur Fahrzeugmitte
 * hin mit großem Radius abgerundet, auf der Innenseite fächerförmige Sicken um die Radmitte.
 * s = -1 links, +1 rechts. Vertex-Farben = eingebrannte Verschattung.
 */
function archGeometry(s: number, hw: number, Wa: number, ay0: number, ay1: number, aH: number): BufferGeometry {
  const D = hw - Wa / 2;
  const R = Math.min(70, D * 0.45);
  const yc = (ay0 + ay1) / 2;
  const rx = (ay1 - ay0) / 2;
  const e = 2 / 3.2; // Superellipse: oben flacher als ein Halbkreis
  const NT = 72;
  const ribs = 13;
  const prof = (th: number) => {
    const c = Math.cos(th);
    const sn = Math.sin(th);
    return [yc + rx * Math.sign(c) * Math.abs(c) ** e, aH * Math.abs(sn) ** e] as const;
  };
  // Querschnitt: [Abstand von der Wand, Verkleinerung des Profils (mm), Anteil Innenfläche 0…1]
  const cross: [number, number, number][] = [[-6, 0, -1]];
  for (let j = 0; j <= 3; j++) cross.push([((D - R) * j) / 3, 0, -1]);
  for (let j = 1; j <= 8; j++) {
    const f = (Math.PI / 2) * (j / 8);
    cross.push([D - R + R * Math.sin(f), R * (1 - Math.cos(f)), -1]);
  }
  for (let j = 1; j <= 16; j++) cross.push([D, R, j / 16]);
  const pos: number[] = [];
  const col: number[] = [];
  for (const [dx, shrink, t] of cross) {
    for (let i = 0; i <= NT; i++) {
      const th = (Math.PI * i) / NT;
      const [py, pz] = prof(th);
      const vy = py - yc;
      const vz = pz;
      const len = Math.hypot(vy, vz) || 1;
      let k = 1 - shrink / len;
      let rib = 0;
      if (t >= 0) {
        k *= 1 - 0.96 * t;
        // Fächersicken: Grate in gleichen Winkelabständen, zur Mitte und zum Rand hin auslaufend
        const ph = (th / Math.PI) * ribs - 0.5;
        const d = Math.abs(ph - Math.round(ph));
        const ridge = Math.exp(-((d / 0.15) ** 2));
        const fade = Math.min(1, Math.max(0, (t - 0.03) / 0.08)) * Math.min(1, Math.max(0, (0.7 - t) / 0.16));
        rib = th > 0.1 * Math.PI && th < 0.9 * Math.PI ? 13 * ridge * fade : 0;
      }
      const x = s * (hw - dx - rib);
      pos.push(x, yc + vy * k, vz * k + 0.5);
      col.push(0, 0, 0);
    }
  }
  const row = NT + 1;
  const idx: number[] = [];
  for (let j = 0; j < cross.length - 1; j++)
    for (let i = 0; i < NT; i++) {
      const a = j * row + i;
      if (s < 0) idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      else idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal!;
  for (let i = 0; i < n.count; i++) {
    const z = pos[i * 3 + 2]!;
    // Fuß der Prägung etwas dunkler (Kontaktschatten zum Boden), Seiten leicht abgedunkelt
    const k = (0.82 + 0.18 * Math.min(1, z / 60)) * (0.72 + 0.28 * Math.max(0, n.getZ(i) * 0.6 + 0.4));
    col[i * 3] = k;
    col[i * 3 + 1] = k;
    col[i * 3 + 2] = k * 1.01;
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  return g;
}


/** Deterministischer Zufall (gleiches Lochbild bei jedem Laden). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Panel = { y0: number; y1: number; z0: number; z1: number; r: number; depth: number; split?: boolean };

/**
 * Seitenwand als Blech mit Prägungen (wie auf den Fotos): große, nach außen gedrückte Felder mit
 * runden Ecken zwischen den Säulen, eine waagerechte Sicke oben. x = Wandebene, inward = Richtung Laderaum.
 * Vertex-Farben = eingebrannte Verschattung an den Prägungskanten.
 */
function wallGeometry(x: number, inward: number, y0: number, y1: number, z0: number, z1: number, panels: Panel[], swageZ: number): BufferGeometry {
  const step = 12;
  const ny = Math.max(1, Math.ceil((y1 - y0) / step));
  const nz = Math.max(1, Math.ceil((z1 - z0) / step));
  const pos: number[] = [];
  const offs: number[] = [];
  const ss = (a: number, b: number, v: number) => {
    const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  for (let j = 0; j <= nz; j++) {
    const z = z0 + ((z1 - z0) * j) / nz;
    for (let i = 0; i <= ny; i++) {
      const y = y0 + ((y1 - y0) * i) / ny;
      let off = 0;
      for (const p of panels) {
        // Abstand zum abgerundeten Rechteck (negativ = innen)
        const cy = (p.y0 + p.y1) / 2;
        const cz = (p.z0 + p.z1) / 2;
        const qy = Math.abs(y - cy) - ((p.y1 - p.y0) / 2 - p.r);
        const qz = Math.abs(z - cz) - ((p.z1 - p.z0) / 2 - p.r);
        const sdf = Math.hypot(Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qy, qz), 0) - p.r;
        let o = -p.depth * (1 - ss(-14, 6, sdf));
        // geteiltes Feld: senkrechte Mittelsicke (wie im Original, mit Langloch)
        if (p.split) o *= ss(14, 30, Math.abs(y - cy));
        off = Math.min(off, o);
      }
      off += 5 * Math.exp(-(((z - swageZ) / 11) ** 2));
      pos.push(x + inward * off, y, z);
      offs.push(off);
    }
  }
  const row = ny + 1;
  const idx: number[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < ny; i++) {
      const a = j * row + i;
      if (inward > 0) idx.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
      else idx.push(a, a + row + 1, a + 1, a, a + row, a + row + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal!;
  const col: number[] = [];
  for (let i = 0; i < n.count; i++) {
    const flat = Math.abs(n.getX(i));
    const k = (0.62 + 0.38 * flat ** 8) * (1 - 0.06 * Math.min(1, -offs[i]! / 14));
    col.push(k, k, k * 1.01);
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  return g;
}

/** Gewelltes Dachblech: Längssicken über die ganze Breite (von unten gesehen Rinnen). */
function roofGeometry(hw: number, L: number, roofZ: (x: number) => number): BufferGeometry {
  const P = 112;
  const nx = Math.ceil((2 * hw) / 6);
  const ys = [0, 30, L / 2, L - 30, L];
  const pos: number[] = [];
  const col: number[] = [];
  const ss = (a: number, b: number, v: number) => {
    const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  for (const y of ys) {
    const endFade = Math.min(1, Math.min(y, L - y) / 30);
    for (let i = 0; i <= nx; i++) {
      const x = -hw + (2 * hw * i) / nx;
      const u = Math.abs(((((x + P / 2) % P) + P) % P) - P / 2);
      const ch = 1 - ss(16, 26, u); // Rinne in der Mitte jeder Teilung
      const edge = ss(0, 40, hw - Math.abs(x));
      const z = roofZ(x) - 14 + 14 * ch * endFade * edge;
      pos.push(x, y, z);
      const k = ch > 0.05 && ch < 0.95 ? 0.72 : ch >= 0.95 ? 0.86 : 1;
      col.push(k, k, k * 1.01);
    }
  }
  const row = nx + 1;
  const idx: number[] = [];
  for (let j = 0; j < ys.length - 1; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * row + i;
      idx.push(a, a + row + 1, a + 1, a, a + row, a + row + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

type Dot = { x: number; y: number; z: number; r: number; inward: number; ry?: number; rz?: number; sq?: boolean };

/** Viele kleine Kreise (Löcher, Stopfen) als eine Geometrie, flach auf einer Wand x = const. */
function dotsGeometry(dots: Dot[]): BufferGeometry | null {
  if (dots.length === 0) return null;
  const pos: number[] = [];
  const idx: number[] = [];
  for (const d of dots) {
    const seg = d.sq ? 4 : 12;
    const base = pos.length / 3;
    pos.push(d.x, d.y, d.z);
    for (let k = 0; k <= seg; k++) {
      const a = (2 * Math.PI * k) / seg + (d.sq ? Math.PI / 4 : 0);
      const f = d.sq ? Math.SQRT2 : 1;
      pos.push(d.x, d.y + Math.cos(a) * d.r * f * (d.ry ?? 1), d.z + Math.sin(a) * d.r * f * (d.rz ?? 1));
    }
    for (let k = 1; k <= seg; k++) {
      if (d.inward > 0) idx.push(base, base + k + 1, base + k);
      else idx.push(base, base + k, base + k + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Kabelbaum als Rohr entlang Stützpunkten (y, z) an der Wand. */
function harnessGeometry(x: number, pts: [number, number][], r: number): BufferGeometry {
  const curve = new CatmullRomCurve3(pts.map(([y, z]) => new Vector3(x, y, z)), false, "catmullrom", 0.4);
  return new TubeGeometry(curve, pts.length * 14, r, 7, false);
}

/** Schräge Dacheinzugsfläche zwischen (xa, za) und (xb, zb) über y0…y1. */
function slopeQuad(xa: number, za: number, xb: number, zb: number, y0: number, y1: number, flip: boolean): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([xa, y0, za, xa, y1, za, xb, y1, zb, xb, y0, zb], 3));
  g.setIndex(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** Rillenstruktur der Kunststoffverkleidung (Farbe + Relief). */
function liningTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = "#3a3a3a";
    ctx.fillRect(0, y + 22, 256, 3);
    ctx.fillStyle = "#b5b5b5";
    ctx.fillRect(0, y + 25, 256, 2);
  }
  // feine Narbung
  const img = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 18;
    img.data[i] = img.data[i]! + n;
    img.data[i + 1] = img.data[i + 1]! + n;
    img.data[i + 2] = img.data[i + 2]! + n;
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

let mats: { wallV: MeshStandardMaterial; roofV: MeshStandardMaterial; rubber: MeshStandardMaterial; backing: MeshStandardMaterial; floor: MeshStandardMaterial; underbody: MeshStandardMaterial; archPaint: MeshStandardMaterial; paint: MeshStandardMaterial; wall: MeshStandardMaterial; lining: MeshStandardMaterial; steel: MeshStandardMaterial; black: MeshStandardMaterial; hole: MeshStandardMaterial } | null = null;
function cargoMats() {
  if (mats) return mats;
  const bump = liningTexture();
  if (bump) bump.repeat.set(0.0025, 0.0025);
  const patch = windowHolePatch(new Matrix4());
  const wall = new MeshStandardMaterial({ color: "#dfe2e4", roughness: 0.42, metalness: 0.05, side: DoubleSide });
  wall.onBeforeCompile = patch;
  wall.customProgramCacheKey = () => "vf-wh";
  const lining = new MeshStandardMaterial({ color: "#2a2c30", roughness: 0.7, bumpMap: bump, bumpScale: 2, side: DoubleSide });
  lining.onBeforeCompile = patch;
  lining.customProgramCacheKey = () => "vf-wh";
  const wallV = new MeshStandardMaterial({ color: "#dfe2e4", roughness: 0.34, metalness: 0.06, vertexColors: true, side: DoubleSide });
  wallV.onBeforeCompile = patch;
  wallV.customProgramCacheKey = () => "vf-wh";
  mats = {
    wallV,
    roofV: new MeshStandardMaterial({ color: "#dfe2e4", roughness: 0.36, metalness: 0.06, vertexColors: true, side: DoubleSide }),
    rubber: new MeshStandardMaterial({ color: "#151618", roughness: 0.55, side: DoubleSide }),
    backing: new MeshStandardMaterial({ color: "#8a7558", roughness: 0.9 }),
    floor: new MeshStandardMaterial({ color: "#dfe2e4", roughness: 0.45, metalness: 0.05, vertexColors: true }),
    // Unterseite des Bodenblechs (Unterbodenschutz): von unten ist das Blech zu, keine Luft unter dem Bodenaufbau
    underbody: new MeshStandardMaterial({ color: "#3d4044", roughness: 0.85, metalness: 0.1, side: BackSide }),
    archPaint: new MeshStandardMaterial({ color: "#dfe2e4", roughness: 0.42, metalness: 0.05, vertexColors: true, side: DoubleSide }),
    paint: new MeshStandardMaterial({ color: "#dfe2e4", roughness: 0.38, metalness: 0.08 }),
    wall,
    lining,
    steel: new MeshStandardMaterial({ color: "#b9bdc1", roughness: 0.3, metalness: 0.85 }),
    black: new MeshStandardMaterial({ color: "#121315", roughness: 0.6 }),
    hole: new MeshStandardMaterial({ color: "#3b3f44", roughness: 0.9 }),
  };
  return mats;
}

const noRaycast = () => {};

export function CargoInterior({ geometry, measurements, hidden, wallLined = false }: { geometry: VehicleGeometry; measurements: Map<string, ResolvedMeasurement>; hidden: { roof: boolean; wallLeft: boolean; wallRight: boolean; arches: boolean; rear: boolean }; wallLined?: boolean }) {
  const m = cargoMats();
  const { W, Wa, H, L, roofEdgeZ } = geometry.dims;
  const hw = W / 2;
  const v = (id: string, fb: number) => measurements.get(id)?.value ?? fb;
  const zTaper = Math.min(v("body.wallTaperStartZ", 950), H - 1);
  const roofHw = Math.min(hw, v("body.roofWidth", W - 200) / 2);
  const sol = (id: string) => geometry.solids.find((s) => s.id === id);
  const archL = sol("arch-left");
  const side = sol("opening-side");
  const rWb = v("door.rearWidthBottom", 1240);
  const rDepth = v("door.rearPillarDepth", 60);
  const ay0 = archL ? archL.matrix.elements[13]! : 600;
  const ay1 = archL ? ay0 + archL.size.y : 1450;
  const aH = archL ? archL.size.z : 260;
  const d0 = side ? side.matrix.elements[13]! : L;
  const d1 = side ? d0 + side.size.y : L;
  const dH = side ? side.size.z : zTaper;
  // Säulen (Hutprofile) in den Seitenwänden – zwischen ihnen liegen die geprägten Wandfelder
  const pillarsY = wallPillars(L, d0);
  const bowsY = [L * 0.2, L * 0.5, L * 0.8, L - 30];
  const ventY = Math.max(rDepth + 90, ay0 - 70);

  const geos = useMemo(() => {
    const floor = floorGeometry(hw, L);
    // Geprägte Wandfelder zwischen Heckpfosten, Säulen und Trennwandebene (oben, über Radkastenhöhe)
    const bounds = [rDepth + 10, ...pillarsY, L];
    const panelsFor = (skip?: [number, number]): Panel[] =>
      bounds.slice(0, -1).flatMap((b, i) => {
        const y0 = b + 70;
        const y1 = bounds[i + 1]! - 70;
        if (y1 - y0 < 220) return [];
        if (skip && y1 > skip[0] && y0 < skip[1]) return [];
        return [{ y0, y1, z0: Math.max(380, aH + 120), z1: zTaper - 90, r: 80, depth: 13, split: y1 - y0 > 400 }];
      });
    const swage = zTaper - 45;
    const wallParts: BufferGeometry[] = [wallGeometry(-hw, 1, 0, L, 0, zTaper, panelsFor(), swage)];
    if (d0 > 0) wallParts.push(wallGeometry(hw, -1, 0, d0, 0, zTaper, panelsFor([d0, L]), swage));
    if (dH < zTaper) wallParts.push(wallGeometry(hw, -1, d0, d1, dH, zTaper, [], swage));
    if (d1 < L) wallParts.push(wallGeometry(hw, -1, d1, L, 0, zTaper, [], swage));
    const wallV = mergeGeometries(wallParts)!;
    wallParts.forEach((g) => g.dispose());
    // Dacheinzug (schräg) bleibt glattes Blech
    const slopes = [slopeQuad(-hw, zTaper, -roofHw, roofEdgeZ, 0, L, false), slopeQuad(hw, zTaper, roofHw, roofEdgeZ, 0, L, true)];
    const wall = mergeGeometries(slopes.map((g) => g.toNonIndexed()))!;
    slopes.forEach((g) => g.dispose());
    // Roof sheet and bows follow the crown of the roof (flat for the nominal boxes of a reference vehicle)
    const roofZ = (x: number) => (roofEdgeZ < H ? geometry.roof(x) : H);
    const roof = roofGeometry(roofHw, L, roofZ);
    const bowSweep = sweepOn(roofCurve(roofZ, roofHw), 0, Infinity, 13, 34);
    const bow = makeSweepGeometry(bowSweep, { x: 0, y: 70, z: 0 }, 1000, 0, "bow");
    const archLeft = archGeometry(-1, hw, Wa, ay0, ay1, aH);
    const archRight = archGeometry(1, hw, Wa, ay0, ay1, aH);
    // Löcher und Stopfen im Blech (schwarz): Reihe unter der Sicke, an den Säulen, verstreut wie im Original
    const rand = rng(7);
    const dots: Dot[] = [];
    for (const sg of [-1, 1]) {
      const x = sg * hw - sg * 1.2;
      const onWall = (y: number, z: number) => sg < 0 || y < d0 - 30 || y > d1 + 30 || z > dH + 30;
      for (let y = 140; y < L - 60; y += 165) if (onWall(y, swage - 26)) dots.push({ x, y, z: swage - 26, r: 6, inward: -sg });
      for (let i = 0; i < 16; i++) {
        const y = 80 + rand() * (L - 160);
        const z = 60 + rand() * (zTaper - 160);
        const inArch = y > ay0 - 20 && y < ay1 + 20 && z < aH + 30;
        if (!inArch && onWall(y, z)) dots.push({ x, y, z, r: 4 + rand() * 6, inward: -sg, ry: rand() < 0.3 ? 1.8 : 1 });
      }
      // eckige Stanzlöcher (wie auf dem Video: viele kleine Rechtecke, oft paarweise)
      for (let i = 0; i < 22; i++) {
        const y = 80 + rand() * (L - 160);
        const z = 120 + rand() * (zTaper - 220);
        const inArch = y > ay0 - 20 && y < ay1 + 20 && z < aH + 30;
        if (!inArch && onWall(y, z)) {
          const r = 4 + rand() * 4;
          dots.push({ x, y, z, r, inward: -sg, sq: true, ry: rand() < 0.4 ? 1.8 : 1 });
          if (rand() < 0.5) dots.push({ x, y: y + 26, z, r: 4, inward: -sg, sq: true });
        }
      }
      // Langlöcher in den Mittelsicken der geteilten Felder
      for (const pn of panelsFor(sg > 0 ? [d0, L] : undefined)) if (pn.split) for (const zz of [pn.z0 + 60, pn.z1 - 70]) dots.push({ x, y: (pn.y0 + pn.y1) / 2, z: zz, r: 6, rz: 3.5, inward: -sg });
      for (const py of pillarsY) for (const k of [0.25, 0.45, 0.65, 0.85]) if (onWall(py, zTaper * k)) dots.push({ x: x - sg * 15, y: py, z: zTaper * k, r: k === 0.45 ? 15 : 8, inward: -sg, ry: k === 0.65 ? 1.6 : 1 });
    }
    const holes = dotsGeometry(dots);
    // Kabelbaum: vom Heckpfosten über den Radkasten nach vorn (beide Seiten, wie auf den Fotos)
    const harness = [-1, 1].map((sg) => {
      const x = sg * (hw - 9);
      const yEnd = sg > 0 ? Math.min(d0 - 40, L - 80) : L - 80;
      const pts: [number, number][] = [
        [rDepth + 30, 470],
        [ventY - 40, 420],
        [ay0 + 40, aH + 70],
        [(ay0 + ay1) / 2, aH + 95],
        [ay1 - 20, aH + 60],
        [ay1 + 120, 210],
        [Math.min(yEnd, ay1 + 400), 150],
        [yEnd, 170],
      ];
      return harnessGeometry(x, pts.filter((p, i) => i === 0 || p[0] > pts[i - 1]![0]), 5);
    });
    return { floor, wall, wallV, roof, bow, archLeft, archRight, holes, harnessL: harness[0]!, harnessR: harness[1]! };
  }, [hw, L, zTaper, roofHw, roofEdgeZ, geometry.roof, H, d0, d1, dH, ay0, ay1, aH, Wa, rDepth, ventY, pillarsY.join(",")]);
  useEffect(() => () => Object.values(geos).forEach((g) => g?.dispose()), [geos]);

  const lashing = [
    [-1, 160],
    [1, 160],
    [-1, ay1 + 120],
    [1, ay1 + 120],
    [-1, L - 140],
    [1, L - 140],
  ] as const;
  const showSide = (sg: number) => (sg < 0 ? !hidden.wallLeft : !hidden.wallRight);

  return (
    <group>
      {/* Boden mit Sicken und Prägungen */}
      <mesh geometry={geos.floor} material={m.floor} receiveShadow raycast={noRaycast} />
      <mesh geometry={geos.floor} material={m.underbody} position={[0, 0, -2]} raycast={noRaycast} />
      {/* Verzurrösen (D-Ringe in Mulden) */}
      {lashing.map(([s, y], i) => (
        <group key={i} position={[s * (hw - 70), y, -RIB_H]}>
          <mesh material={m.hole} raycast={noRaycast}>
            <cylinderGeometry args={[34, 38, 3, 20]} />
          </mesh>
          <mesh material={m.steel} rotation={[0, 0, Math.PI / 2]} position={[0, 0, 3]} scale={[1, 1, 0.55]} raycast={noRaycast}>
            <torusGeometry args={[22, 4, 8, 20, Math.PI]} />
          </mesh>
        </group>
      ))}
      {/* Ladekante mit Schließbügel */}
      <mesh position={[0, -25, -RIB_H - 1]} material={m.paint} raycast={noRaycast}>
        <boxGeometry args={[rWb, 60, 12]} />
      </mesh>
      <mesh position={[0, -30, 2]} material={m.black} raycast={noRaycast}>
        <boxGeometry args={[56, 26, 10]} />
      </mesh>
      <mesh position={[110, -22, 0]} material={m.black} raycast={noRaycast}>
        <boxGeometry args={[36, 18, 6]} />
      </mesh>
      {/* Seitenwände: geprägtes Blech, Dacheinzug */}
      {(!hidden.wallLeft || !hidden.wallRight) && (
        <>
          <mesh geometry={geos.wallV} material={m.wallV} receiveShadow raycast={noRaycast} />
          <mesh geometry={geos.wall} material={m.wall} receiveShadow raycast={noRaycast} />
        </>
      )}
      {!wallLined && (
        <>
          {geos.holes && (!hidden.wallLeft || !hidden.wallRight) && <mesh geometry={geos.holes} material={m.rubber} raycast={noRaycast} />}
          {/* Kabelbäume mit Haltern */}
          {showSide(-1) && <mesh geometry={geos.harnessL} material={m.rubber} castShadow raycast={noRaycast} />}
          {showSide(1) && <mesh geometry={geos.harnessR} material={m.rubber} castShadow raycast={noRaycast} />}
          {[-1, 1].map((sg) => (
            <group key={`v${sg}`} visible={showSide(sg)}>
              {/* Zwangsentlüftung hinter dem Radkasten: schwarzes Lamellengitter */}
              <group position={[sg * (hw - 10), ventY, 230]}>
                <mesh material={m.rubber} raycast={noRaycast}>
                  <boxGeometry args={[16, 110, 270]} />
                </mesh>
                {Array.from({ length: 8 }, (_, i) => (
                  <mesh key={i} position={[-sg * 10, 0, -105 + i * 30]} rotation={[sg * 0.5, 0, 0]} material={m.black} raycast={noRaycast}>
                    <boxGeometry args={[4, 96, 14]} />
                  </mesh>
                ))}
              </group>
              {/* Aussparung mit Steckern darüber */}
              <mesh position={[sg * (hw - 2), ventY + 10, 450]} material={m.hole} raycast={noRaycast}>
                <boxGeometry args={[6, 120, 140]} />
              </mesh>
              {/* Vorn unten (hinter den Sitzen): Dämmmatte hinter großer Aussparung, darüber zwei Montageöffnungen */}
              {(sg < 0 || d0 > L - 40) && (
                <group>
                  <mesh position={[sg * (hw - 1), L - 330, 135]} material={m.backing} raycast={noRaycast}>
                    <boxGeometry args={[4, 520, 250]} />
                  </mesh>
                  {[L - 470, L - 230].map((yy) => (
                    <group key={yy}>
                      <mesh position={[sg * (hw - 1.5), yy, 400]} material={m.rubber} raycast={noRaycast}>
                        <boxGeometry args={[4, 150, 150]} />
                      </mesh>
                      <mesh position={[sg * (hw + 30), yy, 400]} material={m.backing} raycast={noRaycast}>
                        <boxGeometry args={[4, 150, 150]} />
                      </mesh>
                    </group>
                  ))}
                  <mesh position={[sg * (hw - 1.5), L - 700, 330]} material={m.hole} raycast={noRaycast}>
                    <boxGeometry args={[4, 110, 110]} />
                  </mesh>
                </group>
              )}
              {/* Dachrahmen (Längsträger oben an der Wand) mit Stanzlöchern */}
              <mesh position={[sg * (hw - 14), L / 2, zTaper + 5]} material={m.paint} castShadow raycast={noRaycast}>
                <boxGeometry args={[28, L - 20, 70]} />
              </mesh>
              {/* Zurrösen an den Säulen (D-Ring auf Platte) */}
              {pillarsY
                .filter((y) => sg < 0 || y < d0 - 40 || y > d1 + 40)
                .map((y) => (
                  <group key={`d${y}`} position={[sg * (hw - 16), y, 560]}>
                    <mesh rotation={[0, 0, Math.PI / 2]} material={m.steel} raycast={noRaycast}>
                      <cylinderGeometry args={[26, 26, 3, 18]} />
                    </mesh>
                    <mesh position={[-sg * 4, 0, -22]} rotation={[0, Math.PI / 2, 0]} scale={[1, 1, 0.6]} material={m.steel} raycast={noRaycast}>
                      <torusGeometry args={[22, 3.5, 8, 18, Math.PI]} />
                    </mesh>
                  </group>
                ))}
            </group>
          ))}
          {/* Wandsäulen (Hutprofil) */}
          {[-1, 1].flatMap((sg) =>
            pillarsY
              .filter((y) => sg < 0 || y < d0 - 40 || y > d1 + 40)
              .map((y) => {
                const zb = y > ay0 - 40 && y < ay1 + 40 ? aH + 20 : 0;
                return (
                  <mesh key={`${sg}-${y}`} visible={showSide(sg)} position={[sg * (hw - 7), y, (zb + zTaper) / 2]} material={m.paint} castShadow raycast={noRaycast}>
                    <boxGeometry args={[14, 64, zTaper - zb]} />
                  </mesh>
                );
              }),
          )}
        </>
      )}
      {/* Heckpfosten innen: weißes Blech mit Langlöchern */}
      {[-1, 1].map((sg) => (
        <group key={sg} visible={showSide(sg)}>
          <mesh position={[sg * (rWb / 2 + (hw - rWb / 2) / 2), rDepth / 2 + 5, zTaper / 2]} material={m.wall} raycast={noRaycast}>
            <boxGeometry args={[hw - rWb / 2, rDepth + 10, zTaper]} />
          </mesh>
          {[0.22, 0.42, 0.62, 0.8].map((k) => (
            <mesh key={k} position={[sg * (rWb / 2 + (hw - rWb / 2) / 2), -1, zTaper * k]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1.8, 1]} material={m.hole} raycast={noRaycast}>
              <circleGeometry args={[9, 14]} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Radkästen: gewölbte Blechprägung mit Fächersicken */}
      {!hidden.arches && (
        <>
          <mesh geometry={geos.archLeft} material={m.archPaint} castShadow receiveShadow raycast={noRaycast} />
          <mesh geometry={geos.archRight} material={m.archPaint} castShadow receiveShadow raycast={noRaycast} />
        </>
      )}
      {/* Dach: gewelltes Blech mit Querspriegeln (Löcher in den Spriegeln) */}
      {!hidden.roof && (
        <group>
          <mesh geometry={geos.roof} material={m.roofV} receiveShadow raycast={noRaycast} />
          {/* Laderaumleuchte hinten oben */}
          <mesh position={[0, 130, H - 24]} raycast={noRaycast}>
            <boxGeometry args={[150, 60, 18]} />
            <meshStandardMaterial color="#fff3d6" emissive="#ffe2a8" emissiveIntensity={0.9} roughness={0.3} />
          </mesh>
          {bowsY.map((y, bi) => (
            <group key={y}>
              <mesh geometry={geos.bow} position={[0, y, 0]} scale={[1, bi === bowsY.length - 1 ? 60 / 70 : 1, 1]} material={m.paint} castShadow raycast={noRaycast} />
              {[-0.6, -0.2, 0.2, 0.6].map((k) => (
                <mesh key={k} position={[k * roofHw, y, (roofEdgeZ < H ? geometry.roof(k * roofHw) : H) - 47.5]} rotation={[Math.PI, 0, 0]} scale={[1.7, 1, 1]} material={m.hole} raycast={noRaycast}>
                  <circleGeometry args={[11, 14]} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}
    </group>
  );
}
