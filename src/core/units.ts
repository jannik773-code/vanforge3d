import { numberLocale } from "./i18n";
/**
 * Einheiten und Koordinatensystem von VanForge 3D.
 *
 * Interne konstruktive Einheit: Millimeter (mm).
 * Fahrzeug-Koordinatensystem (rechtshändig):
 *   X = Fahrzeugbreite, positiv nach RECHTS (Beifahrerseite / Schiebetürseite), 0 = Fahrzeugmittelebene
 *   Y = Längsrichtung, positiv nach VORNE (Fahrtrichtung), 0 = hintere Ladekante (Ende des Laderaumbodens an der Hecköffnung)
 *   Z = Höhe, positiv nach OBEN, 0 = Oberkante Laderaumboden (Blech, ohne Ausbauschichten)
 *
 * Die Darstellung (Three.js, Y-oben, Meter) wird ausschließlich über einen einzigen Wurzel-Knoten
 * angepasst (siehe SCENE_ROOT_*). Konstruktionsdaten werden nie in Szeneneinheiten gespeichert.
 */
export const MM_PER_M = 1000;

/** Maßstab der Darstellung: 1 mm Konstruktion = 0,001 Szeneneinheiten (Meter). */
export const SCENE_SCALE = 1 / MM_PER_M;

/** Rotation des Wurzelknotens: CAD Z-oben -> Three.js Y-oben (−90° um X). */
export const SCENE_ROOT_ROTATION: [number, number, number] = [-Math.PI / 2, 0, 0];

/** Geometrische Vergleichstoleranz in mm (numerisches Rauschen, keine Fertigungstoleranz). */
export const GEOM_EPS_MM = 1e-3;

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function mmToM(mm: number): number {
  return mm / MM_PER_M;
}
export function mToMm(m: number): number {
  return m * MM_PER_M;
}

/** Rundet auf ein Raster in mm. Raster <= 0 bedeutet: keine Rundung. */
export function snap(valueMm: number, gridMm: number): number {
  if (!(gridMm > 0)) return valueMm;
  // Division/Multiplikation mit anschließender Bereinigung, um Fließkommareste (z. B. 0.30000000000000004) zu vermeiden.
  const r = Math.round(valueMm / gridMm) * gridMm;
  return roundTo(r, 6);
}

/** Rundet auf n Nachkommastellen (zur Bereinigung von Fließkommaresten, nicht zur Konstruktion). */
export function roundTo(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Formatiert mm für die deutsche Oberfläche, z. B. 1234.5 -> "1.234,5 mm". */
export function formatMm(v: number, digits = 1): string {
  return `${v.toLocaleString(numberLocale(), { minimumFractionDigits: 0, maximumFractionDigits: digits })} mm`;
}
