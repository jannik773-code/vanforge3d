import { BoxGeometry, BufferGeometry, CanvasTexture, Color, ExtrudeGeometry, Float32BufferAttribute, NoColorSpace, Path, RepeatWrapping, Shape, SRGBColorSpace, Vector2, type Texture } from "three";
import { flattenOutline, holePolygon } from "../core/panelCut";
import type { Material, PartNode } from "../core/model";
import type { Sweep } from "../vehicle/roof";
import { loadPhoto, photoUse, type PhotoPixels, type PhotoUse } from "./photoTextures";

/**
 * Prozedurale Oberflächen (komplett offline, keine Bilddateien).
 * Jede Oberfläche ("Look") ist eine kachelbare Funktion (u, v) → Farbe + Höhe. Daraus entstehen eine Farbtextur
 * und eine Höhentextur (Bump-Map), damit Fugen, Maserung, Filz und Paneele auch plastisch wirken.
 * Texturen werden pro Look + Farbe einmal erzeugt und zwischengespeichert.
 */
export type Look = string;
export type Family = "wood" | "mdf" | "metal" | "textile" | "felt" | "foam" | "plastic" | "stone";

type R = () => number;
interface Px {
  r: number;
  g: number;
  b: number;
  /** Höhe 0 (tief) … 1 (hoch) */
  h: number;
}
type Sampler = (u: number, v: number, o: Px) => void;
type RGB = [number, number, number];

interface Finish {
  family: Family;
  /** Kachelgröße in mm (u, v): so groß erscheint ein Texturbild auf dem Bauteil */
  tile: [number, number];
  rough: number;
  metal?: number;
  /** Stärke der Höhenwirkung (≈ mm Relief) */
  bump: number;
  env?: number;
  res?: number;
  make: ((base: RGB, r: R) => Sampler) | null;
}

// ---------------------------------------------------------------- Werkzeuge

/** Deterministischer Zufall, damit Texturen bei jedem Start gleich aussehen. */
function rng(seed: number): R {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

const frac = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** kürzester Abstand auf dem Einheitskreis (für kachelbare Abstände) */
const wd = (a: number, b: number) => {
  const d = a - b;
  return d - Math.round(d);
};
const hexRgb = (hex: string): RGB => {
  const c = new Color(hex);
  return [c.r, c.g, c.b].map((x) => Math.pow(x, 1 / 2.2)) as RGB; // zurück in sRGB-Werte 0..1
};
const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
function put(o: Px, c: RGB, m: number, h: number) {
  o.r = c[0] * m;
  o.g = c[1] * m;
  o.b = c[2] * m;
  o.h = h;
}
function mix(o: Px, a: RGB, b: RGB, t: number, m: number, h: number) {
  o.r = (a[0] + (b[0] - a[0]) * t) * m;
  o.g = (a[1] + (b[1] - a[1]) * t) * m;
  o.b = (a[2] + (b[2] - a[2]) * t) * m;
  o.h = h;
}
const scale = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];

/** Kachelbares Wertrauschen mit cx × cy Zellen. */
function vnoise(r: R, cx: number, cy: number) {
  const g = new Float32Array(cx * cy);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (u: number, v: number) => {
    const x = u * cx;
    const y = v * cy;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const xa = ((x0 % cx) + cx) % cx;
    const ya = ((y0 % cy) + cy) % cy;
    const xb = (xa + 1) % cx;
    const yb = (ya + 1) % cy;
    const a = g[ya * cx + xa]!;
    const b = g[ya * cx + xb]!;
    const c = g[yb * cx + xa]!;
    const d = g[yb * cx + xb]!;
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/** Kachelbares Zellrauschen (Worley): Abstand zum nächsten/zweitnächsten Punkt und Zellkennung. */
function worley(r: R, nx: number, ny = nx) {
  const px = new Float32Array(nx * ny);
  const py = new Float32Array(nx * ny);
  const rnd = new Float32Array(nx * ny);
  for (let i = 0; i < nx * ny; i++) {
    px[i] = r();
    py[i] = r();
    rnd[i] = r();
  }
  const res = { f1: 0, f2: 0, id: 0, dx: 0, dy: 0 };
  return (u: number, v: number) => {
    const x = u * nx;
    const y = v * ny;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let f1 = 9;
    let f2 = 9;
    let id = 0;
    let bdx = 0;
    let bdy = 0;
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i;
        const gy = cy + j;
        const k = (((gy % ny) + ny) % ny) * nx + (((gx % nx) + nx) % nx);
        const dx = gx + px[k]! - x;
        const dy = gy + py[k]! - y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < f1) {
          f2 = f1;
          f1 = d;
          id = rnd[k]!;
          bdx = dx;
          bdy = dy;
        } else if (d < f2) f2 = d;
      }
    res.f1 = f1;
    res.f2 = f2;
    res.id = id;
    res.dx = bdx;
    res.dy = bdy;
    return res;
  };
}

// ---------------------------------------------------------------- Holz

interface WoodOpt {
  /** Jahresringe je Kachel (quer zur Faser) */
  rings: number;
  warp: number;
  contrast: number;
  fiber: number;
  /** Fladerung (Kathedralen-/Bogenzeichnung) */
  cath?: number;
  knots?: number;
  /** Poren (Eiche, Esche) */
  pores?: number;
  /** Risse/Verwitterung */
  cracks?: number;
  /** großflächige Farbschwankung */
  vary?: number;
}

function woodSampler(base: RGB, r: R, o: WoodOpt) {
  const n1 = vnoise(r, 3, 5);
  const n2 = vnoise(r, 6, 18);
  const nf = vnoise(r, 5, 170);
  const nfine = vnoise(r, 22, 300);
  const nlow = vnoise(r, 2, 3);
  const ncr = vnoise(r, 3, 90);
  const arches = Array.from({ length: 3 }, () => ({ u: r(), w: 0.05 + r() * 0.08, a: 0.6 + r() * 0.8 }));
  const knots = Array.from({ length: o.knots ?? 0 }, () => ({ u: r(), v: r(), rad: 0.012 + r() * 0.02 }));
  const late = scale(base, 1);
  return (u: number, v: number, out: Px) => {
    let t = v * o.rings + o.warp * (n1(u, v) * 1.4 + n2(u, v) * 0.5);
    if (o.cath) for (const a of arches) t -= o.cath * a.a * Math.exp(-Math.abs(wd(u, a.u)) / a.w);
    let knot = 0;
    for (const k of knots) {
      const du = wd(u, k.u) / 2.2;
      const dv = wd(v, k.v);
      const d = Math.sqrt(du * du + dv * dv);
      t += 2.2 * Math.exp(-d / (k.rad * 2.5)) * Math.sign(dv || 1);
      knot = Math.max(knot, 1 - smooth(k.rad * 0.45, k.rad, d));
    }
    const ring = frac(t);
    const lw = smooth(0.55, 0.93, ring) * (1 - smooth(0.93, 1, ring)) * 0.85 + smooth(0.86, 0.93, ring) * (1 - smooth(0.93, 0.98, ring)) * 0.15;
    const fib = nf(u, v) - 0.5;
    const fine = nfine(u, v);
    let m = 1 - o.contrast * lw - 0.05 * ring * o.contrast * 2 + o.fiber * fib + (o.vary ?? 0.06) * (nlow(u, v) - 0.5) + 0.07 * (fine - 0.5);
    let h = 0.62 - 0.3 * lw * Math.min(1, o.contrast * 2.5) + 0.15 * fib;
    if (o.pores) {
      const p = smooth(0.7, 0.86, fine) * (0.4 + lw);
      m -= o.pores * p;
      h -= 0.35 * p;
    }
    if (o.cracks) {
      const c = smooth(0.82, 0.9, ncr(u, v)) * smooth(0.6, 0.8, fine);
      m -= o.cracks * c;
      h -= 0.5 * c;
    }
    if (knot > 0) {
      m *= 1 - 0.55 * knot;
      h -= 0.1 * knot;
    }
    out.r = late[0] * m * (1 + 0.04 * lw);
    out.g = late[1] * m;
    out.b = late[2] * m * (1 - 0.1 * lw);
    out.h = h;
  };
}

const W = {
  fine: { rings: 16, warp: 0.25, contrast: 0.12, fiber: 0.12 } as WoodOpt,
  grain: { rings: 26, warp: 0.35, contrast: 0.3, fiber: 0.16, pores: 0.08 } as WoodOpt,
  cathedral: { rings: 30, warp: 0.3, contrast: 0.34, fiber: 0.14, cath: 4, pores: 0.1 } as WoodOpt,
  rift: { rings: 60, warp: 0.12, contrast: 0.32, fiber: 0.18, vary: 0.1 } as WoodOpt,
  knotty: { rings: 24, warp: 0.45, contrast: 0.36, fiber: 0.14, cath: 2.5, knots: 3 } as WoodOpt,
  rustic: { rings: 22, warp: 0.6, contrast: 0.4, fiber: 0.26, cath: 2, knots: 2, cracks: 0.45, vary: 0.2 } as WoodOpt,
  ply: { rings: 8, warp: 1.1, contrast: 0.12, fiber: 0.1, cath: 1.5 } as WoodOpt,
};

/** Bretter/Dielen/Lamellen: Reihen quer zur Faser, optional versetzte Stöße, Fugen/Fasen. */
function boardsSampler(
  base: RGB,
  r: R,
  o: { rows: number; wood: WoodOpt; jointsPerRow: number; grooveV: number; grooveU: number; tone: number; gapColor?: RGB; gapFrac?: number; bevel?: number },
) {
  const wood = woodSampler(base, r, o.wood);
  const rows = Array.from({ length: o.rows }, () => {
    const joints = Array.from({ length: o.jointsPerRow }, (_, i) => (i + r() * 0.8) / Math.max(1, o.jointsPerRow));
    return { joints, offs: Array.from({ length: o.jointsPerRow + 1 }, () => [r() * 7, r() * 7, (r() - 0.5) * 2] as [number, number, number]) };
  });
  const gap = o.gapColor;
  const nGap = vnoise(r, 128, 128);
  return (u: number, v: number, out: Px) => {
    const fv = v * o.rows;
    const ri = Math.floor(fv) % o.rows;
    const lv = fv - Math.floor(fv);
    const row = rows[ri]!;
    // Segment innerhalb der Reihe (Stöße aufsteigend sortiert; hinter dem letzten Stoß = erstes Brett)
    const fu = frac(u);
    let seg = 0;
    let dj = 1;
    for (let k = 0; k < row.joints.length; k++) {
      const j = row.joints[k]!;
      dj = Math.min(dj, Math.abs(wd(u, j)));
      if (fu >= j) seg = k + 1;
    }
    if (seg === row.joints.length) seg = 0;
    const off = row.offs[seg]!;
    // Holz in Brettkoordinaten: ein Brett zeigt einen Ausschnitt der Maserung
    wood(u + off[0], lv / o.rows + off[1], out);
    const tone = 1 + o.tone * off[2];
    out.r *= tone;
    out.g *= tone;
    out.b *= tone;
    // Lücke zwischen Lamellen (Akustikpaneel)
    if (gap && o.gapFrac) {
      const inGap = lv > 1 - o.gapFrac;
      if (inGap) {
        const n = 0.85 + 0.3 * nGap(u, v);
        out.r = gap[0] * n;
        out.g = gap[1] * n;
        out.b = gap[2] * n;
        out.h = 0.02;
        return;
      }
      const lv2 = lv / (1 - o.gapFrac);
      const e = Math.min(lv2, 1 - lv2);
      const bev = smooth(0, o.bevel ?? 0.06, e);
      const sh = 0.82 + 0.18 * bev + (lv2 < 0.5 ? 0.06 * (1 - bev) : -0.04 * (1 - bev));
      out.r *= sh;
      out.g *= sh;
      out.b *= sh;
      out.h = 0.35 + 0.6 * bev * out.h + 0.05;
      return;
    }
    // Fugen: Längsfuge (zwischen Reihen) und Stoßfuge
    const e = Math.min(lv, 1 - lv);
    const gv = 1 - smooth(o.grooveV * 0.5, o.grooveV * 1.6, e);
    const gu = o.jointsPerRow ? 1 - smooth(o.grooveU * 0.5, o.grooveU * 1.6, dj) : 0;
    const g = Math.max(gv, gu);
    if (g > 0) {
      const m = 1 - 0.55 * g;
      out.r *= m;
      out.g *= m;
      out.b *= m;
      out.h = out.h * (1 - g) + 0.0 * g;
    }
  };
}

// ---------------------------------------------------------------- Textilien & Filz

function feltSampler(base: RGB, r: R, melange = 0) {
  const a = vnoise(r, 70, 70);
  const b = vnoise(r, 160, 160);
  const c = vnoise(r, 6, 6);
  const fx = vnoise(r, 240, 30);
  const fy = vnoise(r, 30, 240);
  const light = scale(base, 1.16);
  const dark = scale(base, 0.84);
  return (u: number, v: number, o: Px) => {
    const fib = Math.max(fx(u, v), fy(u, v));
    const w = r() - 0.5;
    const m = 1 + 0.09 * (b(u, v) - 0.5) + 0.07 * (a(u, v) - 0.5) + 0.06 * (c(u, v) - 0.5) + 0.06 * w + 0.05 * (fib - 0.5);
    if (melange) {
      const t = smooth(0.25, 0.85, fib * 0.55 + b(u, v) * 0.3 + a(u, v) * 0.15 + w * 0.15);
      mix(o, dark, light, t * melange + (1 - melange) * 0.5, m, 0.5 + 0.3 * (fib - 0.5) + 0.2 * w);
    } else put(o, base, m, 0.5 + 0.3 * (fib - 0.5) + 0.25 * w);
  };
}

function velourSampler(base: RGB, r: R) {
  const a = vnoise(r, 5, 4);
  const b = vnoise(r, 18, 14);
  const c = vnoise(r, 200, 200);
  return (u: number, v: number, o: Px) => {
    const m = 1 + 0.16 * (a(u, v) - 0.5) + 0.08 * (b(u, v) - 0.5) + 0.06 * (c(u, v) - 0.5) + 0.03 * (r() - 0.5);
    put(o, base, m, 0.5 + 0.3 * (c(u, v) - 0.5));
  };
}

function weaveSampler(base: RGB, r: R, n: number, o2: { slub?: number; depth?: number; twill?: boolean }) {
  const su = vnoise(r, 8, n);
  const sv = vnoise(r, n, 8);
  const fine = vnoise(r, n * 3, n * 3);
  const depth = o2.depth ?? 0.28;
  return (u: number, v: number, o: Px) => {
    const x = u * n;
    const y = v * n;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const lx = x - ix;
    const ly = y - iy;
    const over = o2.twill ? (ix + iy) % 4 < 2 : (ix + iy) % 2 === 0;
    // Faden oben: gewölbt quer zur Laufrichtung
    const across = over ? ly : lx;
    const bulge = Math.sin(Math.PI * across);
    const slub = (over ? su(u, v) : sv(u, v)) - 0.5;
    const m = 1 - depth + depth * 1.25 * bulge + (o2.slub ?? 0.08) * slub + 0.05 * (fine(u, v) - 0.5) + 0.03 * (r() - 0.5);
    put(o, base, m * (over ? 1.03 : 0.97), 0.25 + 0.7 * bulge);
  };
}

function cordSampler(base: RGB, r: R, n: number) {
  const a = vnoise(r, 4, 3);
  const pile = vnoise(r, 300, 40);
  return (u: number, v: number, o: Px) => {
    const rib = Math.pow(Math.sin(Math.PI * frac(v * n)), 0.7);
    const m = 0.62 + 0.45 * rib + 0.1 * (a(u, v) - 0.5) + 0.06 * (pile(u, v) - 0.5) + 0.03 * (r() - 0.5);
    put(o, base, m, rib);
  };
}

function boucleSampler(base: RGB, r: R) {
  const w = worley(r, 46);
  const w2 = worley(r, 90);
  const a = vnoise(r, 6, 6);
  return (u: number, v: number, o: Px) => {
    const c = w(u, v);
    const loop = smooth(0.15, 0.45, c.f1) * (1 - smooth(0.45, 0.75, c.f1));
    const c2 = w2(u, v);
    const m = 0.78 + 0.32 * loop + 0.1 * (c.id - 0.5) + 0.1 * (1 - c2.f1) + 0.06 * (a(u, v) - 0.5);
    put(o, base, m, 0.3 + 0.6 * loop);
  };
}

function carpetLoopSampler(base: RGB, r: R) {
  const n = 64;
  const heather = vnoise(r, 220, 220);
  const a = vnoise(r, 5, 5);
  const light = scale(base, 1.25);
  const dark = scale(base, 0.75);
  return (u: number, v: number, o: Px) => {
    const row = Math.floor(v * n);
    const lu = frac(u * n + (row % 2) * 0.5);
    const lv = frac(v * n);
    const bump = Math.sin(Math.PI * lu) * Math.sin(Math.PI * lv);
    const t = smooth(0.3, 0.7, heather(u, v) + (r() - 0.5) * 0.3);
    mix(o, dark, light, t, 0.72 + 0.38 * bump + 0.06 * (a(u, v) - 0.5), bump);
  };
}

function leatherSampler(base: RGB, r: R, n = 42) {
  const w = worley(r, n);
  const a = vnoise(r, 4, 4);
  const b = vnoise(r, 30, 30);
  return (u: number, v: number, o: Px) => {
    const c = w(u, v);
    const crease = smooth(0, 0.12, c.f2 - c.f1);
    const m = 0.8 + 0.2 * crease + 0.1 * (a(u, v) - 0.5) + 0.05 * (b(u, v) - 0.5) + 0.04 * (c.id - 0.5);
    put(o, base, m, 0.25 + 0.6 * crease - 0.2 * c.f1);
  };
}

/** Wiener Geflecht (Rattan): waagrechte, senkrechte und diagonale Stränge, achteckige Löcher. */
function caneSampler(base: RGB, r: R) {
  const n = 14;
  const fib = vnoise(r, 40, 400);
  const fib2 = vnoise(r, 400, 40);
  const hole: RGB = [0.08, 0.07, 0.06];
  return (u: number, v: number, o: Px) => {
    const x = u * n;
    const y = v * n;
    const band = (t: number, w: number) => {
      const d = Math.abs(frac(t) - 0.5);
      return d < w ? Math.cos((d / w) * Math.PI * 0.5) : 0;
    };
    // Doppelstränge waagrecht/senkrecht
    const hz = Math.max(band(y + 0.5 + 0.11, 0.09), band(y + 0.5 - 0.11, 0.09));
    const vt = Math.max(band(x + 0.5 + 0.11, 0.09), band(x + 0.5 - 0.11, 0.09));
    const d1 = band((x + y) * 0.5 + 0.5, 0.07);
    const d2 = band((x - y) * 0.5 + 0.5, 0.07);
    const s = Math.max(hz, vt, d1, d2);
    if (s <= 0) {
      put(o, hole, 1 + 0.2 * (r() - 0.5), 0);
      return;
    }
    const f = hz >= vt ? fib(u, v) : fib2(u, v);
    const top = d1 > 0 || d2 > 0 ? 1.04 : 1;
    put(o, base, (0.62 + 0.45 * s + 0.12 * (f - 0.5)) * top, 0.3 + 0.7 * s);
  };
}

// ---------------------------------------------------------------- Akustik

function hexSampler(base: RGB, r: R, o2: { gap: number; gapColor: RGB; mix?: RGB; bevel: number; tone: number; felt: boolean }) {
  // spitz nach oben: Kachel = 2 Sechsecke breit (u), eine Doppelreihe hoch (v); Seitenverhältnis √3·2 : 3
  const Rr = 1 / 3; // Umkreisradius in v-Einheiten
  const a = (Rr * Math.sqrt(3)) / 2; // Inkreisradius
  const ax = 2 * Math.sqrt(3) * Rr; // Kachelbreite in denselben Einheiten
  const centers: [number, number][] = [];
  for (let j = -1; j <= 3; j++)
    for (let i = -1; i <= 3; i++) {
      const cy = j * 1.5 * Rr + Rr * 0.5;
      const cx = i * Math.sqrt(3) * Rr + (j % 2 !== 0 ? (Math.sqrt(3) * Rr) / 2 : 0);
      centers.push([cx, cy]);
    }
  const tones = new Map<string, number>();
  const felt = feltSampler(base, r);
  const felt2 = o2.mix ? feltSampler(o2.mix, r) : null;
  return (u: number, v: number, o: Px) => {
    const x = u * ax;
    const y = v;
    let best = 9;
    let bc: [number, number] = [0, 0];
    let bdx = 0;
    let bdy = 0;
    for (const c of centers) {
      const dx = x - c[0];
      const dy = y - c[1];
      const m = Math.max(Math.abs(dx), 0.5 * Math.abs(dx) + (Math.sqrt(3) / 2) * Math.abs(dy));
      if (m < best) {
        best = m;
        bc = c;
        bdx = dx;
        bdy = dy;
      }
    }
    // Kennung kachelbar machen
    const key = `${Math.round(frac(bc[0] / ax + 1e-6) * 1000)}|${Math.round(frac(bc[1] + 1e-6) * 1000)}`;
    let t = tones.get(key);
    if (t === undefined) {
      t = r();
      tones.set(key, t);
    }
    const e = a - best; // Abstand zur Kante (Inkreisradius minus Metrik)
    if (e < o2.gap) {
      put(o, o2.gapColor, 0.9 + 0.2 * (r() - 0.5), 0);
      return;
    }
    const s = o2.mix && t > 0.6 ? felt2! : felt;
    if (o2.felt) s(u, v, o);
    else put(o, o2.mix && t > 0.6 ? o2.mix : base, 1 + 0.03 * (r() - 0.5), 0.8);
    const bev = smooth(o2.gap, o2.gap + o2.bevel, e);
    // Licht von oben links
    const lit = 1 + (1 - bev) * (bdy < 0 ? 0.1 : -0.14) + (1 - bev) * (bdx < 0 ? 0.04 : -0.04);
    const m = lit * (1 + o2.tone * (t - 0.5));
    o.r *= m;
    o.g *= m;
    o.b *= m;
    o.h = 0.2 + 0.8 * bev;
  };
}

function squaresSampler(base: RGB, r: R, n: number, gap: number, gapColor: RGB, pillow: number) {
  const felt = feltSampler(base, r);
  const tones = Array.from({ length: n * n }, () => r());
  return (u: number, v: number, o: Px) => {
    const x = u * n;
    const y = v * n;
    const lx = frac(x);
    const ly = frac(y);
    const e = Math.min(lx, 1 - lx, ly, 1 - ly);
    if (e < gap) {
      put(o, gapColor, 1, 0);
      return;
    }
    felt(u, v, o);
    const t = tones[(Math.floor(y) % n) * n + (Math.floor(x) % n)]!;
    const dome = Math.sin(Math.PI * lx) * Math.sin(Math.PI * ly);
    const lit = 1 + pillow * ((ly < 0.5 ? 0.12 : -0.12) * (1 - smooth(0, 0.3, Math.abs(ly - 0.5) < 0.5 ? Math.min(ly, 1 - ly) : 0)) + (lx < 0.5 ? 0.05 : -0.05) * (1 - smooth(0, 0.3, Math.min(lx, 1 - lx))));
    const m = lit * (1 + 0.06 * (t - 0.5));
    o.r *= m;
    o.g *= m;
    o.b *= m;
    o.h = 0.25 + 0.75 * (pillow ? dome : smooth(gap, gap + 0.06, e));
  };
}

function pyramidSampler(base: RGB, r: R, n: number) {
  const pores = vnoise(r, 220, 220);
  return (u: number, v: number, o: Px) => {
    const x = frac(u * n) * 2 - 1;
    const y = frac(v * n) * 2 - 1;
    let shade: number;
    if (Math.abs(x) > Math.abs(y)) shade = x < 0 ? 1.08 : 0.86;
    else shade = y < 0 ? 1.2 : 0.7;
    const h = 1 - Math.max(Math.abs(x), Math.abs(y));
    put(o, base, shade * (0.92 + 0.12 * pores(u, v) + 0.08 * (r() - 0.5)), h);
  };
}

function waveSampler(base: RGB, r: R, n: number) {
  const pores = vnoise(r, 220, 220);
  return (u: number, v: number, o: Px) => {
    const a = 2 * Math.PI * n;
    const h = (Math.sin(a * u) * Math.sin(a * v) + 1) / 2;
    const gx = Math.cos(a * u) * Math.sin(a * v);
    const gy = Math.sin(a * u) * Math.cos(a * v);
    const shade = 1 + 0.22 * (-gx * 0.5 - gy);
    put(o, base, shade * (0.94 + 0.1 * pores(u, v) + 0.06 * (r() - 0.5)), h);
  };
}

function groovesSampler(base: RGB, r: R, n: number, gw: number) {
  const felt = feltSampler(base, r);
  return (u: number, v: number, o: Px) => {
    felt(u, v, o);
    const lv = frac(v * n);
    const e = Math.min(lv, 1 - lv);
    const g = 1 - smooth(gw * 0.6, gw, e);
    if (g > 0) {
      const m = 1 - 0.55 * g;
      o.r *= m;
      o.g *= m;
      o.b *= m;
      o.h = (1 - g) * 0.7;
    } else o.h = 0.7 + 0.1 * (o.h - 0.5);
  };
}

function perforatedSampler(inner: Sampler, n: number, rad: number, stagger: boolean, holeColor: RGB) {
  return (u: number, v: number, o: Px) => {
    const row = Math.floor(v * n);
    const lu = frac(u * n + (stagger && row % 2 ? 0.5 : 0)) - 0.5;
    const lv = frac(v * n) - 0.5;
    const d = Math.sqrt(lu * lu + lv * lv);
    if (d < rad) {
      const m = 0.8 + 0.4 * (d / rad);
      put(o, holeColor, m, 0);
      return;
    }
    inner(u, v, o);
    const rim = 1 - smooth(rad, rad + 0.06, d);
    if (rim > 0) {
      const m = 1 + (lv > 0 ? 0.12 : -0.12) * rim;
      o.r *= m;
      o.g *= m;
      o.b *= m;
    }
  };
}

// ---------------------------------------------------------------- Stein & Fliesen

function marbleSampler(base: RGB, r: R) {
  const n1 = vnoise(r, 3, 3);
  const n2 = vnoise(r, 7, 7);
  const n3 = vnoise(r, 18, 18);
  const n4 = vnoise(r, 50, 50);
  const dark = luma(base) < 0.4;
  const vein: RGB = dark ? [0.86, 0.85, 0.82] : scale([luma(base), luma(base), luma(base) * 1.02], 0.5);
  return (u: number, v: number, o: Px) => {
    const w = n1(u, v) * 1.3 + n2(u, v) * 0.45 + n3(u, v) * 0.18;
    const s1 = Math.abs(Math.sin(Math.PI * (2 * u + v + w)));
    const s2 = Math.abs(Math.sin(Math.PI * (4 * v - 2 * u + w * 1.7 + n4(u, v) * 0.15)));
    const main = (1 - smooth(0, 0.05, s1)) * 0.8 + (1 - smooth(0, 0.3, s1)) * 0.25;
    const sec = (1 - smooth(0, 0.025, s2)) * 0.6;
    const t = Math.min(1, main * (0.6 + 0.6 * n3(u, v)) + sec * n2(u, v));
    const cloud = 1 + 0.06 * (n2(u, v) - 0.5) + 0.03 * (n4(u, v) - 0.5);
    mix(o, base, vein, t, cloud, 0.6);
  };
}

function terrazzoSampler(base: RGB, r: R, palette: RGB[]) {
  const w1 = worley(r, 16);
  const w2 = worley(r, 46);
  const fine = vnoise(r, 160, 160);
  return (u: number, v: number, o: Px) => {
    const c = w1(u, v);
    const ang = Math.abs(c.dx) * 0.6 + Math.abs(c.dy) * 0.6 + c.f1 * 0.4;
    if (ang < 0.18 + c.id * 0.22 && c.id > 0.25) {
      const col = palette[Math.floor(c.id * 997) % palette.length]!;
      put(o, col, 0.95 + 0.1 * fine(u, v), 0.55);
      return;
    }
    const c2 = w2(u, v);
    if (c2.f1 < 0.16 + c2.id * 0.12 && c2.id > 0.35) {
      const col = palette[Math.floor(c2.id * 631) % palette.length]!;
      put(o, col, 0.95 + 0.1 * fine(u, v), 0.55);
      return;
    }
    put(o, base, 1 + 0.06 * (fine(u, v) - 0.5) + 0.04 * (r() - 0.5), 0.5);
  };
}

function concreteSampler(base: RGB, r: R) {
  const a = vnoise(r, 3, 3);
  const b = vnoise(r, 9, 9);
  const c = vnoise(r, 40, 40);
  const d = vnoise(r, 150, 150);
  return (u: number, v: number, o: Px) => {
    const pore = r() > 0.9965 ? 0.55 : 1;
    const m = (1 + 0.12 * (a(u, v) - 0.5) + 0.08 * (b(u, v) - 0.5) + 0.06 * (c(u, v) - 0.5) + 0.06 * (d(u, v) - 0.5) + 0.03 * (r() - 0.5)) * pore;
    put(o, base, m, pore < 1 ? 0 : 0.5 + 0.3 * (d(u, v) - 0.5));
  };
}

function speckleSampler(base: RGB, r: R, o2: { amount: number; cells: number; spark?: number; palette?: RGB[] }) {
  const a = vnoise(r, o2.cells, o2.cells);
  const b = vnoise(r, o2.cells * 3, o2.cells * 3);
  const low = vnoise(r, 4, 4);
  return (u: number, v: number, o: Px) => {
    if (o2.palette) {
      const x = b(u, v) * 0.6 + a(u, v) * 0.4 + (r() - 0.5) * 0.25;
      const k = smooth(0.35, 0.85, x);
      const i = k < 0.55 ? 0 : k < 0.8 ? 3 % o2.palette.length : k < 0.95 ? 1 : 2 % o2.palette.length;
      put(o, i === 0 ? base : o2.palette[i]!, 1 + 0.06 * (r() - 0.5), x);
      return;
    }
    let m = 1 + o2.amount * (a(u, v) - 0.5) + o2.amount * 0.7 * (b(u, v) - 0.5) + o2.amount * 0.6 * (r() - 0.5) + 0.03 * (low(u, v) - 0.5);
    if (o2.spark && r() > 1 - o2.spark) m *= r() > 0.5 ? 1.35 : 0.65;
    put(o, base, m, 0.5 + (m - 1) * 2);
  };
}

function tilesSampler(base: RGB, r: R, cols: number, rows: number, stagger: boolean, grout: number, groutColor: RGB) {
  const tones = Array.from({ length: cols * rows }, () => r());
  const n = vnoise(r, 60, 60);
  const glaze = vnoise(r, 6, 6);
  return (u: number, v: number, o: Px) => {
    const y = v * rows;
    const iy = Math.floor(y);
    const x = u * cols + (stagger && iy % 2 ? 0.5 : 0);
    const ix = Math.floor(x);
    const lx = x - ix;
    const ly = y - iy;
    const eu = Math.min(lx, 1 - lx) / cols;
    const ev = Math.min(ly, 1 - ly) / rows;
    const edge = Math.min(eu, ev);
    if (edge < grout) {
      put(o, groutColor, 0.95 + 0.1 * n(u, v), 0);
      return;
    }
    const t = tones[(iy % rows) * cols + (((ix % cols) + cols) % cols)]!;
    const bev = smooth(grout, grout * 2.6, edge);
    const lit = 1 + (1 - bev) * (ev < eu ? (ly < 0.5 ? 0.1 : -0.1) : lx < 0.5 ? 0.05 : -0.05);
    put(o, base, lit * (1 + 0.05 * (t - 0.5) + 0.03 * (glaze(u, v) - 0.5)), 0.3 + 0.7 * bev);
  };
}

// ---------------------------------------------------------------- Metall & Sonstiges

function brushedSampler(base: RGB, r: R, amount = 0.08) {
  const a = vnoise(r, 2, 260);
  const b = vnoise(r, 1, 700);
  const c = vnoise(r, 4, 4);
  return (u: number, v: number, o: Px) => {
    const m = 1 + amount * (a(u, v) - 0.5) + amount * 0.6 * (b(u, v) - 0.5) + 0.04 * (c(u, v) - 0.5) + 0.02 * (r() - 0.5);
    put(o, base, m, 0.5 + (b(u, v) - 0.5) * 0.3);
  };
}

function treadSampler(base: RGB, r: R, n: number) {
  const brushed = brushedSampler(base, r, 0.06);
  return (u: number, v: number, o: Px) => {
    brushed(u, v, o);
    const ix = Math.floor(u * n);
    const iy = Math.floor(v * n);
    const lx = frac(u * n) - 0.5;
    const ly = frac(v * n) - 0.5;
    const s = (ix + iy) % 2 === 0 ? 1 : -1;
    // um 45° gedreht
    const a = (lx + s * ly) * Math.SQRT1_2;
    const b = (lx - s * ly) * Math.SQRT1_2;
    const len = 0.32;
    const wid = 0.085;
    const da = Math.max(0, Math.abs(a) - len);
    const d = Math.sqrt(da * da + b * b);
    if (d < wid) {
      const k = 1 - d / wid;
      const lit = 1.12 + 0.22 * (b * s < 0 ? k : -k) * 0.6;
      o.r *= lit;
      o.g *= lit;
      o.b *= lit;
      o.h = 0.4 + 0.6 * Math.sqrt(k);
    } else o.h = 0.2;
  };
}

function hammeredSampler(base: RGB, r: R) {
  const w = worley(r, 14);
  const b = brushedSampler(base, r, 0.04);
  return (u: number, v: number, o: Px) => {
    b(u, v, o);
    const c = w(u, v);
    const m = 0.85 + 0.3 * smooth(0, 0.7, c.f1) + 0.15 * (c.dy < 0 ? 1 : -1) * c.f1 * 0.5;
    o.r *= m;
    o.g *= m;
    o.b *= m;
    o.h = c.f1;
  };
}

function galvanizedSampler(base: RGB, r: R) {
  const w = worley(r, 9);
  const a = vnoise(r, 120, 120);
  return (u: number, v: number, o: Px) => {
    const c = w(u, v);
    const dir = c.id * Math.PI;
    const streak = Math.sin((u * Math.cos(dir) + v * Math.sin(dir)) * 900) * 0.5 + 0.5;
    const m = 1 + 0.16 * (c.id - 0.5) + 0.03 * streak + 0.04 * (a(u, v) - 0.5) - 0.06 * (1 - smooth(0, 0.04, c.f2 - c.f1));
    put(o, base, m, 0.5);
  };
}

function foilSampler(base: RGB, r: R) {
  const w = worley(r, 18);
  const w2 = worley(r, 45);
  return (u: number, v: number, o: Px) => {
    const c = w(u, v);
    const c2 = w2(u, v);
    const crease = 1 - smooth(0, 0.05, c.f2 - c.f1);
    const crease2 = 1 - smooth(0, 0.04, c2.f2 - c2.f1);
    const m = 1 + 0.22 * (c.id - 0.5) + 0.08 * (c2.id - 0.5) - 0.18 * crease - 0.08 * crease2;
    put(o, base, m, 0.5 - 0.4 * crease);
  };
}

function rustSampler(base: RGB, r: R) {
  const a = vnoise(r, 8, 8);
  const b = vnoise(r, 28, 28);
  const c = vnoise(r, 120, 120);
  const dark: RGB = scale(base, 0.65);
  const orange: RGB = [Math.min(1, base[0] * 1.35), base[1] * 1.05, base[2] * 0.7];
  return (u: number, v: number, o: Px) => {
    const x = a(u, v) * 0.5 + b(u, v) * 0.35 + c(u, v) * 0.15;
    const t = smooth(0.35, 0.7, x);
    const spot = r() > 0.985 ? 0.7 : 1;
    mix(o, dark, orange, t, (0.92 + 0.16 * c(u, v)) * spot, x);
  };
}

function osbSampler(base: RGB, r: R) {
  const n = 7;
  const strands: { x: number; y: number; ang: number; len: number; wid: number; tone: number; z: number }[][] = [];
  for (let i = 0; i < n * n; i++)
    strands.push(
      Array.from({ length: 4 }, () => ({
        x: r(),
        y: r(),
        ang: (r() - 0.5) * 0.9,
        len: (0.09 + r() * 0.08) * n,
        wid: (0.018 + r() * 0.022) * n,
        tone: 0.72 + r() * 0.5,
        z: r(),
      })),
    );
  const fib = vnoise(r, 30, 300);
  const gapC = scale(base, 0.45);
  return (u: number, v: number, o: Px) => {
    const x = u * n;
    const y = v * n;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let bestZ = -1;
    let tone = 0;
    let along = 0;
    for (let j = -2; j <= 2; j++)
      for (let i = -2; i <= 2; i++) {
        const gx = cx + i;
        const gy = cy + j;
        const k = (((gy % n) + n) % n) * n + (((gx % n) + n) % n);
        for (const s of strands[k]!) {
          const dx = x - (gx + s.x);
          const dy = y - (gy + s.y);
          const ca = Math.cos(s.ang);
          const sa = Math.sin(s.ang);
          const a = dx * ca + dy * sa;
          const b = -dx * sa + dy * ca;
          if (Math.abs(a) < s.len && Math.abs(b) < s.wid && s.z > bestZ) {
            bestZ = s.z;
            tone = s.tone;
            along = b / s.wid;
          }
        }
      }
    if (bestZ < 0) {
      put(o, gapC, 1, 0.1);
      return;
    }
    put(o, base, tone * (0.9 + 0.2 * fib(u, v)) * (1 - 0.08 * Math.abs(along)), 0.4 + bestZ * 0.6);
  };
}

function corkSampler(base: RGB, r: R) {
  const w = worley(r, 70);
  const w2 = worley(r, 25);
  return (u: number, v: number, o: Px) => {
    const c = w(u, v);
    const c2 = w2(u, v);
    const edge = smooth(0, 0.12, c.f2 - c.f1);
    let m = 0.78 + 0.4 * c.id * 0.8 + 0.12 * (c2.id - 0.5);
    if (c.id > 0.93) m *= 0.55;
    put(o, base, m * (0.85 + 0.15 * edge), 0.3 + 0.6 * edge);
  };
}

function bambooSampler(base: RGB, r: R) {
  const rows = 28;
  const fib = vnoise(r, 6, 400);
  const nodes = Array.from({ length: rows }, () => [r(), r()] as [number, number]);
  const tones = Array.from({ length: rows }, () => r());
  return (u: number, v: number, o: Px) => {
    const ri = Math.floor(v * rows) % rows;
    const lv = frac(v * rows);
    const nd = nodes[ri]!;
    const dn = Math.min(Math.abs(wd(u, nd[0])), Math.abs(wd(u, nd[1])));
    const node = 1 - smooth(0.002, 0.007, dn);
    const e = Math.min(lv, 1 - lv);
    const seam = 1 - smooth(0.01, 0.04, e);
    const m = (1 + 0.12 * (fib(u, v) - 0.5) + 0.08 * (tones[ri]! - 0.5)) * (1 - 0.35 * node) * (1 - 0.25 * seam);
    put(o, base, m, 0.6 - 0.3 * node - 0.4 * seam);
  };
}

function charredSampler(base: RGB, r: R) {
  const w = worley(r, 10, 34);
  const a = vnoise(r, 4, 60);
  const sheen = vnoise(r, 8, 8);
  return (u: number, v: number, o: Px) => {
    const c = w(u, v);
    const crack = 1 - smooth(0, 0.06, c.f2 - c.f1);
    const m = (0.8 + 0.5 * c.id * sheen(u, v) + 0.15 * (a(u, v) - 0.5)) * (1 - 0.8 * crack);
    put(o, base, m, 0.7 - 0.7 * crack + 0.1 * c.f1);
  };
}

function coinSampler(base: RGB, r: R, n: number) {
  const a = vnoise(r, 90, 90);
  return (u: number, v: number, o: Px) => {
    const lx = frac(u * n) - 0.5;
    const ly = frac(v * n) - 0.5;
    const d = Math.sqrt(lx * lx + ly * ly);
    const rad = 0.3;
    const m0 = 1 + 0.06 * (a(u, v) - 0.5);
    if (d < rad) {
      const rim = smooth(rad - 0.08, rad, d);
      const lit = 1.08 + rim * (ly < 0 ? 0.22 : -0.25);
      put(o, base, m0 * lit, 1 - rim * 0.4);
    } else put(o, base, m0 * 0.92, 0.2);
  };
}

function diamondSampler(base: RGB, r: R, n: number) {
  const a = vnoise(r, 8, 8);
  return (u: number, v: number, o: Px) => {
    const s = Math.abs(Math.sin(Math.PI * n * (u + v))) * Math.abs(Math.sin(Math.PI * n * (u - v)));
    put(o, base, 0.9 + 0.18 * s + 0.08 * (a(u, v) - 0.5), s);
  };
}

function plainSampler(base: RGB, r: R, amount: number, cells = 60) {
  const a = vnoise(r, cells, cells);
  return (u: number, v: number, o: Px) => {
    const m = 1 + amount * (a(u, v) - 0.5) + amount * 0.5 * (r() - 0.5);
    put(o, base, m, 0.5 + (a(u, v) - 0.5));
  };
}

function woolSampler(base: RGB, r: R) {
  const dirs = [vnoise(r, 300, 25), vnoise(r, 25, 300), vnoise(r, 120, 120)];
  const low = vnoise(r, 5, 5);
  return (u: number, v: number, o: Px) => {
    const f = Math.max(dirs[0]!(u, v), dirs[1]!(u, v)) * 0.7 + dirs[2]!(u, v) * 0.3;
    put(o, base, 0.75 + 0.45 * f + 0.1 * (low(u, v) - 0.5), f);
  };
}

// ---------------------------------------------------------------- Katalog der Oberflächen

const BLACK_FELT: RGB = [0.1, 0.1, 0.105];
const GREY_FELT: RGB = [0.36, 0.37, 0.38];
const F: Record<string, Finish> = {
  // Holz
  wood: { family: "wood", tile: [700, 700], rough: 0.6, bump: 0.25, make: (b, r) => woodSampler(b, r, W.grain) },
  "wood-fine": { family: "wood", tile: [700, 700], rough: 0.55, bump: 0.15, make: (b, r) => woodSampler(b, r, W.fine) },
  "wood-cathedral": { family: "wood", tile: [800, 800], rough: 0.55, bump: 0.3, make: (b, r) => woodSampler(b, r, W.cathedral) },
  "wood-rift": { family: "wood", tile: [700, 700], rough: 0.5, bump: 0.25, make: (b, r) => woodSampler(b, r, W.rift) },
  "wood-knotty": { family: "wood", tile: [900, 900], rough: 0.6, bump: 0.3, make: (b, r) => woodSampler(b, r, W.knotty) },
  "wood-rustic": { family: "wood", tile: [900, 900], rough: 0.8, bump: 0.8, make: (b, r) => woodSampler(b, r, W.rustic) },
  plywood: { family: "wood", tile: [900, 900], rough: 0.6, bump: 0.15, make: (b, r) => woodSampler(b, r, W.ply) },
  planks: { family: "wood", tile: [720, 720], rough: 0.6, bump: 1.4, make: (b, r) => boardsSampler(b, r, { rows: 6, wood: W.grain, jointsPerRow: 0, grooveV: 0.035, grooveU: 0, tone: 0.07 }) },
  "planks-knotty": { family: "wood", tile: [720, 720], rough: 0.62, bump: 1.4, make: (b, r) => boardsSampler(b, r, { rows: 6, wood: W.knotty, jointsPerRow: 0, grooveV: 0.035, grooveU: 0, tone: 0.1 }) },
  "floor-planks": { family: "wood", tile: [1300, 1300], rough: 0.45, bump: 0.8, res: 1024, make: (b, r) => boardsSampler(b, r, { rows: 7, wood: W.grain, jointsPerRow: 1, grooveV: 0.012, grooveU: 0.0018, tone: 0.09 }) },
  butcherblock: { family: "wood", tile: [700, 700], rough: 0.5, bump: 0.4, res: 1024, make: (b, r) => boardsSampler(b, r, { rows: 16, wood: W.rift, jointsPerRow: 2, grooveV: 0.006, grooveU: 0.0012, tone: 0.24 }) },
  slats: { family: "wood", tile: [600, 600], rough: 0.6, bump: 3, make: (b, r) => boardsSampler(b, r, { rows: 15, wood: W.grain, jointsPerRow: 0, grooveV: 0, grooveU: 0, tone: 0.08, gapColor: BLACK_FELT, gapFrac: 13 / 40 }) },
  "slats-grey": { family: "wood", tile: [600, 600], rough: 0.6, bump: 3, make: (b, r) => boardsSampler(b, r, { rows: 15, wood: W.fine, jointsPerRow: 0, grooveV: 0, grooveU: 0, tone: 0.06, gapColor: GREY_FELT, gapFrac: 13 / 40 }) },
  "slats-narrow": { family: "wood", tile: [600, 600], rough: 0.6, bump: 2.5, make: (b, r) => boardsSampler(b, r, { rows: 24, wood: W.rift, jointsPerRow: 0, grooveV: 0, grooveU: 0, tone: 0.1, gapColor: BLACK_FELT, gapFrac: 0.38 }) },
  bamboo: { family: "wood", tile: [700, 700], rough: 0.45, bump: 0.4, make: bambooSampler },
  osb: { family: "wood", tile: [700, 700], rough: 0.75, bump: 0.8, make: osbSampler },
  cork: { family: "wood", tile: [250, 250], rough: 0.85, bump: 0.6, make: corkSampler },
  charred: { family: "wood", tile: [500, 500], rough: 0.9, bump: 1.2, make: charredSampler },
  "perforated-wood": { family: "wood", tile: [256, 256], rough: 0.55, bump: 2, make: (b, r) => perforatedSampler(woodSampler(b, r, W.fine), 16, 0.18, false, BLACK_FELT) },
  // Platten/Oberflächen
  mdf: { family: "mdf", tile: [400, 400], rough: 0.8, bump: 0.1, make: (b, r) => speckleSampler(b, r, { amount: 0.08, cells: 120 }) },
  hpl: { family: "plastic", tile: [400, 400], rough: 0.35, bump: 0.05, make: (b, r) => plainSampler(b, r, 0.02, 80) },
  painted: { family: "mdf", tile: [400, 400], rough: 0.4, bump: 0.08, make: (b, r) => plainSampler(b, r, 0.03, 70) },
  screenprint: { family: "wood", tile: [200, 200], rough: 0.5, bump: 0.6, make: (b, r) => diamondSampler(b, r, 24) },
  // Filz/Teppich/Polster
  felt: { family: "felt", tile: [220, 220], rough: 0.97, bump: 0.25, make: (b, r) => feltSampler(b, r) },
  "felt-melange": { family: "felt", tile: [220, 220], rough: 0.97, bump: 0.25, make: (b, r) => feltSampler(b, r, 1) },
  velour: { family: "textile", tile: [400, 400], rough: 0.92, bump: 0.15, make: velourSampler },
  "carpet-loop": { family: "felt", tile: [160, 160], rough: 0.97, bump: 0.6, make: carpetLoopSampler },
  textile: { family: "textile", tile: [80, 80], rough: 0.9, bump: 0.25, make: (b, r) => weaveSampler(b, r, 40, {}) },
  linen: { family: "textile", tile: [90, 90], rough: 0.92, bump: 0.25, make: (b, r) => weaveSampler(b, r, 46, { slub: 0.18, depth: 0.22 }) },
  canvas: { family: "textile", tile: [80, 80], rough: 0.9, bump: 0.3, make: (b, r) => weaveSampler(b, r, 30, { depth: 0.32, twill: true }) },
  cord: { family: "textile", tile: [120, 120], rough: 0.85, bump: 0.6, make: (b, r) => cordSampler(b, r, 30) },
  boucle: { family: "textile", tile: [150, 150], rough: 0.95, bump: 0.6, make: boucleSampler },
  leather: { family: "textile", tile: [160, 160], rough: 0.55, bump: 0.25, make: (b, r) => leatherSampler(b, r) },
  cane: { family: "wood", tile: [180, 180], rough: 0.55, bump: 1, make: caneSampler },
  // Akustik
  "acoustic-hex": { family: "felt", tile: [346, 300], rough: 0.97, bump: 2.5, make: (b, r) => hexSampler(b, r, { gap: 0.012, gapColor: BLACK_FELT, bevel: 0.05, tone: 0.05, felt: true }) },
  "acoustic-hex-mix": {
    family: "felt",
    tile: [346, 300],
    rough: 0.97,
    bump: 2.5,
    make: (b, r) => hexSampler(b, r, { gap: 0.012, gapColor: BLACK_FELT, mix: [Math.min(1, b[0] * 1.18), Math.min(1, b[1] * 1.18), Math.min(1, b[2] * 1.18)], bevel: 0.05, tone: 0.04, felt: true }),
  },
  "acoustic-squares": { family: "felt", tile: [600, 600], rough: 0.97, bump: 2.5, make: (b, r) => squaresSampler(b, r, 2, 0.008, BLACK_FELT, 1) },
  "acoustic-grooves": { family: "felt", tile: [600, 600], rough: 0.97, bump: 2.5, make: (b, r) => groovesSampler(b, r, 15, 0.12) },
  "acoustic-pyramid": { family: "foam", tile: [200, 200], rough: 0.98, bump: 3, make: (b, r) => pyramidSampler(b, r, 4) },
  "acoustic-wave": { family: "foam", tile: [200, 200], rough: 0.98, bump: 3, make: (b, r) => waveSampler(b, r, 3) },
  // Stein/Fliesen
  marble: { family: "stone", tile: [1200, 1200], rough: 0.25, bump: 0.05, res: 1024, make: marbleSampler },
  terrazzo: {
    family: "stone",
    tile: [500, 500],
    rough: 0.3,
    bump: 0.05,
    make: (b, r) =>
      terrazzoSampler(b, r, luma(b) > 0.5 ? [[0.28, 0.28, 0.3], [0.72, 0.42, 0.32], [0.95, 0.94, 0.9], [0.55, 0.56, 0.55], [0.82, 0.66, 0.5]] : [[0.9, 0.89, 0.86], [0.62, 0.36, 0.28], [0.45, 0.46, 0.47], [0.75, 0.62, 0.45]]),
  },
  concrete: { family: "stone", tile: [900, 900], rough: 0.75, bump: 0.25, make: concreteSampler },
  granite: { family: "stone", tile: [400, 400], rough: 0.25, bump: 0.05, make: (b, r) => speckleSampler(b, r, { amount: 0, cells: 140, palette: [b, scale(b, 2.2), [0.75, 0.74, 0.72], scale(b, 0.5)] }) },
  quartz: { family: "stone", tile: [400, 400], rough: 0.22, bump: 0.03, make: (b, r) => speckleSampler(b, r, { amount: 0.03, cells: 120, spark: 0.01 }) },
  "tiles-subway": { family: "stone", tile: [600, 600], rough: 0.18, bump: 1.2, make: (b, r) => tilesSampler(b, r, 4, 8, true, 0.003, luma(b) > 0.5 ? [0.72, 0.72, 0.7] : [0.85, 0.85, 0.83]) },
  "tiles-mosaic": { family: "stone", tile: [300, 300], rough: 0.2, bump: 1, make: (b, r) => tilesSampler(b, r, 12, 12, false, 0.004, luma(b) > 0.5 ? [0.7, 0.7, 0.68] : [0.85, 0.85, 0.83]) },
  "tiles-hex": { family: "stone", tile: [346, 300], rough: 0.3, bump: 1, make: (b, r) => hexSampler(b, r, { gap: 0.014, gapColor: [0.82, 0.81, 0.78], bevel: 0.03, tone: 0.08, felt: false }) },
  // Metall
  metal: { family: "metal", tile: [250, 250], rough: 0.32, metal: 0.9, bump: 0.05, env: 1.1, make: (b, r) => brushedSampler(b, r) },
  powder: { family: "metal", tile: [250, 250], rough: 0.6, metal: 0.3, bump: 0.08, env: 0.6, make: (b, r) => plainSampler(b, r, 0.035, 90) },
  tread: { family: "metal", tile: [200, 200], rough: 0.35, metal: 0.85, bump: 2, env: 1.1, make: (b, r) => treadSampler(b, r, 6) },
  "perforated-metal": { family: "metal", tile: [150, 150], rough: 0.35, metal: 0.85, bump: 1.5, env: 1.1, make: (b, r) => perforatedSampler(brushedSampler(b, r), 12, 0.22, true, [0.06, 0.06, 0.06]) },
  hammered: { family: "metal", tile: [300, 300], rough: 0.3, metal: 0.9, bump: 1, env: 1.1, make: hammeredSampler },
  galvanized: { family: "metal", tile: [400, 400], rough: 0.38, metal: 0.85, bump: 0.05, env: 1.0, make: galvanizedSampler },
  foil: { family: "metal", tile: [400, 400], rough: 0.4, metal: 0.8, bump: 0.6, env: 1.0, make: foilSampler },
  rust: { family: "metal", tile: [600, 600], rough: 0.85, metal: 0.2, bump: 0.3, env: 0.4, make: rustSampler },
  // Kunststoff/Schaum/Dämmung
  plastic: { family: "plastic", tile: [300, 300], rough: 0.45, bump: 0.05, make: (b, r) => speckleSampler(b, r, { amount: 0.02, cells: 60 }) },
  "rubber-coin": { family: "plastic", tile: [200, 200], rough: 0.7, bump: 1.5, make: (b, r) => coinSampler(b, r, 8) },
  "plastic-grain": { family: "plastic", tile: [120, 120], rough: 0.6, bump: 0.25, make: (b, r) => leatherSampler(b, r, 60) },
  glass: { family: "plastic", tile: [300, 300], rough: 0.08, bump: 0, make: null },
  foam: { family: "foam", tile: [150, 150], rough: 0.95, bump: 0.3, make: (b, r) => speckleSampler(b, r, { amount: 0.1, cells: 90 }) },
  "foam-rubber": { family: "foam", tile: [150, 150], rough: 0.8, bump: 0.3, make: (b, r) => concreteSampler(b, r) },
  wool: { family: "felt", tile: [250, 250], rough: 0.98, bump: 0.6, make: woolSampler },
};

/** Alle verfügbaren Oberflächen-Kennungen (für Tests/Editor). */
export const LOOKS = Object.keys(F);

export function lookOf(mat: Material | undefined): Look {
  if (!mat) return "plastic";
  if (mat.finish && F[mat.finish]) return mat.finish;
  if (mat.id === "mdf") return "mdf";
  if (mat.id === "felt" || mat.id.startsWith("felt-")) return "felt";
  switch (mat.kind) {
    case "wood":
      return "wood";
    case "metal":
      return "metal";
    case "textile":
      return "textile";
    case "foam":
      return "foam";
    default:
      return "plastic";
  }
}

const fin = (look: Look): Finish => F[look] ?? F.plastic!;
export function familyOf(look: Look): Family {
  return fin(look).family;
}

/** Kachelgröße der Textur in mm (u, v). */
export function tileOf(look: Look): [number, number] {
  // A photographed scan replaces the procedural surface at its real size
  const u = photoUse(look);
  if (u && u.mode === "replace") return [u.tileMm, u.tileMm];
  return fin(look).tile;
}
/** Kompatibilität: Kachelgröße (u) je Look. */
export const TILE_MM: Record<string, number> = new Proxy({} as Record<string, number>, { get: (_t, k: string) => tileOf(k)[0] });

const SIZE = 512;
export interface SurfaceTextures {
  map: Texture;
  /** Height map (kept for callers that still use bump mapping) */
  bump: Texture;
  /** Tangent-space normal map derived from the height map: works in the rasterizer and in the path tracer */
  normal: Texture;
  /** Roughness variation (green channel, multiplied with the material roughness): grooves and pores are duller */
  roughness: Texture;
}
const cache = new Map<string, SurfaceTextures | null>();

/**
 * Derives a tileable tangent-space normal map and a roughness map from a height canvas.
 * `reliefMm` is the height difference between 0 and 1, `pxMm` the size of one texel in mm, so the slopes are real.
 */
function deriveMaps(hc: HTMLCanvasElement, reliefMm: number, pxMm: number): { n: HTMLCanvasElement; r: HTMLCanvasElement } | null {
  const w = hc.width;
  const h = hc.height;
  const hctx = hc.getContext("2d");
  if (!hctx) return null;
  const src = hctx.getImageData(0, 0, w, h).data;
  const H = (x: number, y: number) => src[((((y % h) + h) % h) * w + (((x % w) + w) % w)) * 4]! / 255;
  const n = document.createElement("canvas");
  n.width = w;
  n.height = h;
  const r = document.createElement("canvas");
  r.width = w;
  r.height = h;
  const nctx = n.getContext("2d");
  const rctx = r.getContext("2d");
  if (!nctx || !rctx) return null;
  const nimg = nctx.createImageData(w, h);
  const rimg = rctx.createImageData(w, h);
  const nd = nimg.data;
  const rd = rimg.data;
  const k = reliefMm / (2 * pxMm);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Sobel-like central differences; image y grows downwards while v grows upwards
      const dx = (H(x + 1, y) - H(x - 1, y)) * k;
      const dy = (H(x, y - 1) - H(x, y + 1)) * k;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * w + x) * 4;
      nd[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      nd[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      nd[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      nd[i + 3] = 255;
      const hv = H(x, y);
      const rv = Math.min(1, 0.82 + (0.5 - hv) * 0.36 + Math.min(0.25, Math.hypot(dx, dy) * 0.08));
      rd[i] = rd[i + 1] = rd[i + 2] = rv * 255;
      rd[i + 3] = 255;
    }
  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  return { n, r };
}

function paint(look: Look, color: string, w: number, h: number, span = 1): { c: HTMLCanvasElement; hc: HTMLCanvasElement } | null {
  const f = fin(look);
  if (!f.make || typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const hc = document.createElement("canvas");
  hc.width = w;
  hc.height = h;
  const ctx = c.getContext("2d");
  const hctx = hc.getContext("2d");
  if (!ctx || !hctx) return null;
  const key = `${look}|${color}`;
  const r = rng([...key].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7));
  const s = f.make(hexRgb(color), r);
  const img = ctx.createImageData(w, h);
  const himg = hctx.createImageData(w, h);
  const o: Px = { r: 0, g: 0, b: 0, h: 0.5 };
  const d = img.data;
  const hd = himg.data;
  for (let y = 0; y < h; y++) {
    // Bild-y nach oben = v (Textur-Ursprung unten links)
    const v = ((h - 1 - y) + 0.5) / h * span;
    for (let x = 0; x < w; x++) {
      const u = ((x + 0.5) / w) * span;
      s(u, v, o);
      const i = (y * w + x) * 4;
      d[i] = o.r * 255;
      d[i + 1] = o.g * 255;
      d[i + 2] = o.b * 255;
      d[i + 3] = 255;
      const hv = clamp01(o.h) * 255;
      hd[i] = hv;
      hd[i + 1] = hv;
      hd[i + 2] = hv;
      hd[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  hctx.putImageData(himg, 0, 0);
  return { c, hc };
}

/** Farb- und Höhentextur; null, wenn kein Canvas verfügbar ist (z. B. Unit-Tests) oder der Look glatt ist. */
export function texturesFor(look: Look, color: string): SurfaceTextures | null {
  const key = `${look}|${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const f = fin(look);
  const res = f.res ?? SIZE;
  // Kachel nicht quadratisch (Sechsecke): Bildseiten im Verhältnis der Kachel
  const w = res;
  const h = Math.round((res * f.tile[1]) / f.tile[0]);
  const p = paint(look, color, w, h);
  if (!p) {
    if (typeof document !== "undefined") cache.set(key, null);
    return null;
  }
  const map = new CanvasTexture(p.c);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  const bump = new CanvasTexture(p.hc);
  bump.wrapS = bump.wrapT = RepeatWrapping;
  bump.colorSpace = NoColorSpace;
  bump.anisotropy = 8;
  const derived = deriveMaps(p.hc, Math.max(0.05, f.bump), f.tile[0] / w);
  const mk = (c: HTMLCanvasElement) => {
    const t = new CanvasTexture(c);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.colorSpace = NoColorSpace;
    t.anisotropy = 8;
    return t;
  };
  const out: SurfaceTextures = { map, bump, normal: derived ? mk(derived.n) : bump, roughness: derived ? mk(derived.r) : bump };
  // Photographed scan: repaint the same canvases once it is decoded, the material picks it up via needsUpdate
  const use = photoUse(look);
  if (use && derived) {
    void loadPhoto(use)
      .then((px) => {
        applyPhoto(use, px, f, color, p.c, derived.n, derived.r);
        map.needsUpdate = true;
        out.normal.needsUpdate = true;
        out.roughness.needsUpdate = true;
        photoListeners.forEach((fn) => fn());
      })
      .catch(() => {
        /* keep the procedural surface */
      });
  }
  cache.set(key, out);
  return out;
}

/** Called whenever a photographed scan has been applied (e.g. to refresh swatches or the path tracer). */
export const photoListeners = new Set<() => void>();

/** Paints a photographed scan into the colour, normal and roughness canvases of a look (see photoTextures.ts). */
function applyPhoto(use: PhotoUse, px: PhotoPixels, f: Finish, color: string, c: HTMLCanvasElement, n: HTMLCanvasElement, r: HTMLCanvasElement) {
  const W = c.width;
  const H = c.height;
  const cctx = c.getContext("2d");
  const nctx = n.getContext("2d");
  const rctx = r.getContext("2d");
  if (!cctx || !nctx || !rctx) return;
  const cimg = cctx.getImageData(0, 0, W, H);
  const nimg = nctx.getImageData(0, 0, W, H);
  const rimg = rctx.getImageData(0, 0, W, H);
  const cd = cimg.data;
  const nd = nimg.data;
  const rd = rimg.data;
  const target = hexRgb(color);
  const pm = px.color.mean;
  const ratio = [0, 1, 2].map((k) => 1 + (target[k]! / Math.max(0.02, pm[k]!) - 1) * use.tint);
  const meanLum = Math.max(0.02, luma(pm));
  const meanRough = Math.max(0.05, px.rough.mean[1]);
  // detail mode: whole number of scan repeats per pattern tile, so the canvas stays seamless
  const reps = use.mode === "replace" ? [1, 1] : [Math.max(1, Math.round(f.tile[0] / use.tileMm)), Math.max(1, Math.round(f.tile[1] / use.tileMm))];
  const at = (img: { w: number; h: number; data: Uint8ClampedArray }, x: number, y: number) => {
    const sx = Math.floor(((x * reps[0]!) / W) * img.w) % img.w;
    const sy = Math.floor(((y * reps[1]!) / H) * img.h) % img.h;
    return (sy * img.w + sx) * 4;
  };
  const amt = use.detail ?? 0.8;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const ci = at(px.color, x, y);
      const ni = at(px.normal, x, y);
      const ri = at(px.rough, x, y);
      const pr = px.color.data[ci]! / 255;
      const pg = px.color.data[ci + 1]! / 255;
      const pb = px.color.data[ci + 2]! / 255;
      const rough = px.rough.data[ri + 1]! / 255 / meanRough;
      // scan normal (OpenGL convention, -1..1)
      const sx = px.normal.data[ni]! / 127.5 - 1;
      const sy = px.normal.data[ni + 1]! / 127.5 - 1;
      const sz = px.normal.data[ni + 2]! / 127.5 - 1;
      if (use.mode === "replace") {
        cd[i] = Math.min(255, pr * ratio[0]! * 255);
        cd[i + 1] = Math.min(255, pg * ratio[1]! * 255);
        cd[i + 2] = Math.min(255, pb * ratio[2]! * 255);
        nd[i] = px.normal.data[ni]!;
        nd[i + 1] = px.normal.data[ni + 1]!;
        nd[i + 2] = px.normal.data[ni + 2]!;
        rd[i] = rd[i + 1] = rd[i + 2] = Math.min(255, rough * 0.82 * 255);
      } else {
        const k = 1 + (luma([pr, pg, pb]) / meanLum - 1) * amt;
        cd[i] = Math.min(255, cd[i]! * k);
        cd[i + 1] = Math.min(255, cd[i + 1]! * k);
        cd[i + 2] = Math.min(255, cd[i + 2]! * k);
        // whiteout blend of the pattern normal and the scan normal
        const ax = nd[i]! / 127.5 - 1;
        const ay = nd[i + 1]! / 127.5 - 1;
        const az = nd[i + 2]! / 127.5 - 1;
        const bx = ax + sx * amt;
        const by = ay + sy * amt;
        const bz = az * (1 + (sz - 1) * amt);
        const len = Math.hypot(bx, by, bz) || 1;
        nd[i] = (bx / len) * 127.5 + 127.5;
        nd[i + 1] = (by / len) * 127.5 + 127.5;
        nd[i + 2] = (bz / len) * 127.5 + 127.5;
        rd[i] = rd[i + 1] = rd[i + 2] = Math.min(255, rd[i]! * (1 + (rough - 1) * amt));
      }
    }
  cctx.putImageData(cimg, 0, 0);
  nctx.putImageData(nimg, 0, 0);
  rctx.putImageData(rimg, 0, 0);
}

/** Nur die Farbtextur (ältere Aufrufer). */
export function textureFor(look: Look, color: string): Texture | null {
  return texturesFor(look, color)?.map ?? null;
}

const swatches = new Map<string, string>();
/** Kleines Vorschaubild (Data-URL) für die Materialauswahl; zeigt etwa eine halbe Kachel. */
export function swatchUrl(look: Look, color: string, px = 72): string | null {
  const key = `${look}|${color}|${px}`;
  const hit = swatches.get(key);
  if (hit) return hit;
  const f = fin(look);
  const span = f.tile[0] > 500 ? 0.5 : 1;
  const p = paint(look, color, px, px, span);
  if (!p) return null;
  const url = p.c.toDataURL("image/png");
  swatches.set(key, url);
  return url;
}

/** Physikalische Oberflächenwerte je Look. */
export function surfaceOf(look: Look): { roughness: number; metalness: number; bump: number; env: number } {
  const f = fin(look);
  return { roughness: f.rough, metalness: f.metal ?? 0, bump: f.bump, env: f.env ?? 0.35 };
}

/** Achse der Maserung: bei "width" die kürzere, sonst die längere Plattenkante. */
export function grainAxis(node: Pick<PartNode, "size" | "thicknessAxis" | "grain">): 0 | 1 | 2 {
  const s = [node.size.x, node.size.y, node.size.z];
  const t = node.thicknessAxis === "x" ? 0 : node.thicknessAxis === "y" ? 1 : 2;
  const [a, b] = ([0, 1, 2] as const).filter((i) => i !== t) as [0 | 1 | 2, 0 | 1 | 2];
  const longer = s[a]! >= s[b]! ? a : b;
  const shorter = longer === a ? b : a;
  return node.grain === "width" ? shorter : longer;
}

/**
 * Quader mit UVs in echtem Maßstab (mm / Kachelgröße), damit Maserung auf allen
 * Bauteilen gleich groß erscheint und entlang der Maserungsachse läuft.
 */
export function makeBoxGeometry(size: { x: number; y: number; z: number }, tileMm: number | [number, number], grain: 0 | 1 | 2, seed: string): BoxGeometry {
  const [tu, tv] = typeof tileMm === "number" ? [tileMm, tileMm] : tileMm;
  const g = new BoxGeometry(size.x, size.y, size.z);
  const pos = g.attributes.position!;
  const nor = g.attributes.normal!;
  const uv = g.attributes.uv!;
  const half = [size.x / 2, size.y / 2, size.z / 2];
  let h = 0;
  for (const ch of seed) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  const ou = (h % 997) / 997;
  const ov = ((h >>> 10) % 991) / 991;
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const n = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i)), Math.abs(nor.getZ(i))];
    const normalAxis = n[0]! > 0.5 ? 0 : n[1]! > 0.5 ? 1 : 2;
    const others = [0, 1, 2].filter((k) => k !== normalAxis);
    const uAxis = others.includes(grain) ? grain : others[0]!;
    const vAxis = others.find((k) => k !== uAxis)!;
    uv.setXY(i, (p[uAxis]! + half[uAxis]!) / tu + ou, (p[vAxis]! + half[vAxis]!) / tv + ov);
  }
  uv.needsUpdate = true;
  return g;
}

/**
 * Bent part of the ceiling (vehicle/roof.ts): cross-section extruded along Y, centred like makeBoxGeometry.
 * UVs run along the developed width, so boards and slats keep their size on the curve.
 */
export function makeSweepGeometry(sweep: Sweep, size: { x: number; y: number; z: number }, tileMm: number | [number, number], grain: 0 | 1 | 2, seed: string): BufferGeometry {
  const [tu, tv] = typeof tileMm === "number" ? [tileMm, tileMm] : tileMm;
  let h = 0;
  for (const ch of seed) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  const ou = (h % 997) / 997;
  const ov = ((h >>> 10) % 991) / 991;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const y0 = -size.y / 2;
  const y1 = size.y / 2;
  type Pt = { x: number; z: number };
  const ribbon = (line: Pt[], flip: boolean) => {
    const base = pos.length / 3;
    let s = 0;
    line.forEach((p, i) => {
      if (i) s += Math.hypot(p.x - line[i - 1]!.x, p.z - line[i - 1]!.z);
      for (const y of [y0, y1]) {
        pos.push(p.x - size.x / 2, y, p.z - size.z / 2);
        const along = grain === 1 ? y - y0 : s;
        const across = grain === 1 ? s : y - y0;
        uv.push(along / tu + ou, across / tv + ov);
      }
      if (!i) return;
      const a = base + 2 * (i - 1);
      idx.push(...(flip ? [a, a + 1, a + 2, a + 1, a + 3, a + 2] : [a, a + 2, a + 1, a + 1, a + 2, a + 3]));
    });
  };
  const { outer, inner } = sweep;
  const n = outer.length - 1;
  ribbon(outer, false);
  ribbon(inner, true);
  ribbon([inner[0]!, outer[0]!], false);
  ribbon([outer[n]!, inner[n]!], false);
  // End faces (rear and front edge of the sheet)
  for (const [y, front] of [[y0, false], [y1, true]] as const) {
    const base = pos.length / 3;
    outer.forEach((p, i) => {
      for (const q of [p, inner[i]!]) {
        pos.push(q.x - size.x / 2, y, q.z - size.z / 2);
        uv.push(q.x / tu + ou, q.z / tv + ov);
      }
      if (!i) return;
      const a = base + 2 * (i - 1);
      idx.push(...(front ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]));
    });
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Zugeschnittene Platte: Kontur mit Radien und Ausschnitten, extrudiert auf die Plattenstärke.
 * Die Geometrie liegt (wie der Quader) im Bereich 0 … size des Bauteils; UVs wie bei makeBoxGeometry.
 */
export function makeCutGeometry(node: Pick<PartNode, "size" | "thicknessAxis" | "cut">, tileMm: number | [number, number], grain: 0 | 1 | 2, seed: string): BufferGeometry {
  const cut = node.cut!;
  const outline = flattenOutline(cut.outline);
  const shape = new Shape(outline.map((p) => new Vector2(p.u, p.v)));
  for (const h of cut.holes ?? []) shape.holes.push(new Path(holePolygon(h).map((p) => new Vector2(p.u, p.v))));
  const t = node.size[node.thicknessAxis];
  const g = new ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 1 });
  // Ebene (u, v, w) -> Bauteilachsen; immer eine Drehung (Determinante +1), damit die Flächen außen bleiben
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const v = pos.getY(i);
    const w = pos.getZ(i);
    if (node.thicknessAxis === "z") pos.setXYZ(i, u, v, w);
    else if (node.thicknessAxis === "x") pos.setXYZ(i, w, u, v);
    else pos.setXYZ(i, u, t - w, v);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  const [tu, tv] = typeof tileMm === "number" ? [tileMm, tileMm] : tileMm;
  let hh = 0;
  for (const ch of seed) hh = (hh * 33 + ch.charCodeAt(0)) >>> 0;
  const ou = (hh % 997) / 997;
  const ov = ((hh >>> 10) % 991) / 991;
  const nor = g.attributes.normal!;
  const uv = g.attributes.uv!;
  for (let i = 0; i < pos.count; i++) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const n = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i)), Math.abs(nor.getZ(i))];
    const normalAxis = n[0]! >= n[1]! && n[0]! >= n[2]! ? 0 : n[1]! >= n[2]! ? 1 : 2;
    const others = [0, 1, 2].filter((k) => k !== normalAxis);
    const uAxis = others.includes(grain) ? grain : others[0]!;
    const vAxis = others.find((k) => k !== uAxis)!;
    uv.setXY(i, p[uAxis]! / tu + ou, p[vAxis]! / tv + ov);
  }
  uv.needsUpdate = true;
  return g;
}
