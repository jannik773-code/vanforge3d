import { smoothstep, vnoise } from "./noise";

/**
 * Anordnung der Landschaft relativ zur Fahrzeugmitte am Boden (Meter, Three-Koordinaten:
 * x = rechts/Schiebetürseite, z = nach hinten, y = oben; Fahrzeugfront zeigt nach −z).
 * Dieselben Formeln nutzt der Boden-Shader (GLSL-Kopie in Scenery.tsx).
 */
export const LAKE = { x: -52, z: -78, rx: 34, rz: 18 };
export const FIRE = { x: 5.3, z: 0.9 };

/** Fahrspur, über die das Fahrzeug gekommen ist (führt nach hinten, +z). */
export function trackX(z: number): number {
  return 6 * Math.sin((z - 1.5) * 0.045) * smoothstep(0, 22, z - 1.5);
}

/** 0 = Wiese, 1 = Erde/Kies (Stellplatz, Fahrspur, Feuerstelle). */
export function dirtMask(x: number, z: number): number {
  const n = vnoise(x * 1.3, z * 1.3) - 0.5;
  const e = (x / 2.15) ** 2 + (z / 3.75) ** 2 + n * 0.35;
  let m = 1 - smoothstep(0.72, 1.1, e);
  if (z > 0.5) {
    const px = Math.abs(x - trackX(z));
    const rut = 1 - smoothstep(0.16, 0.34, Math.abs(px - 0.78) + n * 0.12);
    m = Math.max(m, rut * (1 - smoothstep(35, 70, z)));
  }
  const fd = Math.hypot(x - FIRE.x, z - FIRE.z);
  m = Math.max(m, 1 - smoothstep(0.9, 1.5, fd + n * 0.4));
  return m;
}

/** Geländehöhe (m) – in Fahrzeugnähe eben, weiter draußen sanfte Hügel, Mulde für den See. */
export function terrainHeight(x: number, z: number, fbm2: (x: number, z: number) => number): number {
  const r = Math.hypot(x, z);
  let h = (fbm2(x / 140, z / 140) - 0.45) * 26 * smoothstep(40, 220, r);
  h += (fbm2(x / 35 + 7, z / 35 - 3) - 0.5) * 2.2 * smoothstep(12, 45, r);
  const le = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
  const lakeBlend = 1 - smoothstep(0.85, 1.6, le);
  h = h * (1 - lakeBlend) + (-1.4 + le * 1.1) * lakeBlend;
  return h;
}
