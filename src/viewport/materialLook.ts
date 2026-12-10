import { BoxGeometry, CanvasTexture, Color, RepeatWrapping, SRGBColorSpace, type Texture } from "three";
import type { Material, PartNode } from "../core/model";

/**
 * Prozedurale Oberflächen (komplett offline, keine Bilddateien):
 * Holz mit Maserung, gebürstetes Metall, Stoffgewebe, Filz, Schaum, Kunststoff.
 * Texturen werden pro Materialart + Farbe einmal erzeugt und zwischengespeichert.
 */
export type Look = "wood" | "mdf" | "metal" | "textile" | "felt" | "foam" | "plastic";

const cache = new Map<string, Texture>();
const SIZE = 512;

/** Deterministischer Zufall, damit Texturen bei jedem Start gleich aussehen. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export function lookOf(mat: Material | undefined): Look {
  if (!mat) return "plastic";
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

/** Kachelgröße der Textur in mm (wie groß ein Texturbild auf dem Bauteil erscheint). */
export const TILE_MM: Record<Look, number> = { wood: 700, mdf: 400, metal: 250, textile: 80, felt: 200, foam: 150, plastic: 300 };

function shade(c: Color, f: number): string {
  const h = { h: 0, s: 0, l: 0 };
  c.getHSL(h);
  const out = new Color().setHSL(h.h, h.s, Math.min(1, Math.max(0, h.l * f)));
  return `#${out.getHexString()}`;
}

function noise(ctx: CanvasRenderingContext2D, r: () => number, amount: number, alpha: number) {
  const img = ctx.getImageData(0, 0, SIZE, SIZE);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * amount;
    img.data[i] = img.data[i]! + n;
    img.data[i + 1] = img.data[i + 1]! + n;
    img.data[i + 2] = img.data[i + 2]! + n;
    img.data[i + 3] = 255 * alpha + (img.data[i + 3]! * (1 - alpha));
  }
  ctx.putImageData(img, 0, 0);
}

function paintWood(ctx: CanvasRenderingContext2D, base: Color, r: () => number) {
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Maserung läuft entlang u (Bild-x). Wellige Jahresringe + feine Fasern.
  for (let i = 0; i < 70; i++) {
    const y0 = r() * SIZE;
    const amp = 2 + r() * 10;
    const freq = (1 + Math.floor(r() * 3)) * (Math.PI * 2) / SIZE;
    const phase = r() * Math.PI * 2;
    const dark = r() < 0.35;
    ctx.strokeStyle = shade(base, dark ? 0.68 + r() * 0.1 : 1.05 + r() * 0.05);
    ctx.globalAlpha = dark ? 0.45 + r() * 0.35 : 0.3;
    ctx.lineWidth = dark ? 0.8 + r() * 2.2 : 1 + r() * 3;
    ctx.beginPath();
    for (let x = -4; x <= SIZE + 4; x += 4) {
      const y = y0 + Math.sin(x * freq + phase) * amp + Math.sin(x * freq * 3.1 + phase) * amp * 0.25;
      if (x === -4) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // nahtlos in v: Linie auch um SIZE versetzt zeichnen
    ctx.save();
    ctx.translate(0, y0 > SIZE / 2 ? -SIZE : SIZE);
    ctx.stroke();
    ctx.restore();
  }
  // feine Fasern
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < 900; i++) {
    const x = r() * SIZE;
    const y = r() * SIZE;
    ctx.strokeStyle = shade(base, r() < 0.5 ? 0.8 : 1.1);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 8 + r() * 30, y + (r() - 0.5) * 1.2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  noise(ctx, r, 10, 1);
}

function paintMetal(ctx: CanvasRenderingContext2D, base: Color, r: () => number) {
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, SIZE, SIZE);
  // gebürstet: viele feine horizontale Striche
  for (let i = 0; i < 1600; i++) {
    const y = r() * SIZE;
    ctx.strokeStyle = shade(base, 0.85 + r() * 0.3);
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 0.5 + r() * 0.8;
    ctx.beginPath();
    const x = r() * SIZE;
    ctx.moveTo(x - 200, y);
    ctx.lineTo(x + 200, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  noise(ctx, r, 6, 1);
}

function paintTextile(ctx: CanvasRenderingContext2D, base: Color, r: () => number) {
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Leinwandbindung: abwechselnd helle/dunkle Kett- und Schussfäden
  const step = 8;
  for (let y = 0; y < SIZE; y += step) {
    for (let x = 0; x < SIZE; x += step) {
      const odd = ((x + y) / step) % 2 === 0;
      ctx.fillStyle = shade(base, odd ? 1.12 : 0.86);
      ctx.globalAlpha = 0.55;
      if (odd) ctx.fillRect(x, y + 1, step, step - 2);
      else ctx.fillRect(x + 1, y, step - 2, step);
    }
  }
  ctx.globalAlpha = 1;
  noise(ctx, r, 14, 1);
}

function paintSpeckle(ctx: CanvasRenderingContext2D, base: Color, r: () => number, dots: number, size: number, amount: number) {
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < dots; i++) {
    ctx.fillStyle = shade(base, 0.8 + r() * 0.4);
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.arc(r() * SIZE, r() * SIZE, 0.5 + r() * size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  noise(ctx, r, amount, 1);
}

/** Liefert die Textur oder null, wenn kein Canvas verfügbar ist (z. B. Unit-Tests). */
export function textureFor(look: Look, color: string): Texture | null {
  const key = `${look}|${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const base = new Color(color);
  const r = rng([...key].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) | 0, 7));
  switch (look) {
    case "wood":
      paintWood(ctx, base, r);
      break;
    case "mdf":
      paintSpeckle(ctx, base, r, 2500, 0.8, 8);
      break;
    case "metal":
      paintMetal(ctx, base, r);
      break;
    case "textile":
      paintTextile(ctx, base, r);
      break;
    case "felt":
      paintSpeckle(ctx, base, r, 6000, 1.2, 18);
      break;
    case "foam":
      paintSpeckle(ctx, base, r, 3000, 2.2, 10);
      break;
    default:
      paintSpeckle(ctx, base, r, 400, 0.6, 4);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

/** Physikalische Oberflächenwerte je Materialart. */
export function surfaceOf(look: Look): { roughness: number; metalness: number } {
  switch (look) {
    case "metal":
      return { roughness: 0.32, metalness: 0.9 };
    case "wood":
      return { roughness: 0.62, metalness: 0 };
    case "mdf":
      return { roughness: 0.8, metalness: 0 };
    case "plastic":
      return { roughness: 0.45, metalness: 0 };
    default:
      return { roughness: 0.95, metalness: 0 };
  }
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
export function makeBoxGeometry(size: { x: number; y: number; z: number }, tileMm: number, grain: 0 | 1 | 2, seed: string): BoxGeometry {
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
    uv.setXY(i, (p[uAxis]! + half[uAxis]!) / tileMm + ou, (p[vAxis]! + half[vAxis]!) / tileMm + ov);
  }
  uv.needsUpdate = true;
  return g;
}
