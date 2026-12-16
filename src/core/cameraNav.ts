/**
 * Camera navigation tuning (pure math, scene units = metres).
 *
 * Everything that makes close-range navigation pleasant is derived from one number: the distance from the
 * camera to what it is looking at (the orbit pivot, which sits on the surface under the view axis).
 * Close to a surface, rotation, keyboard flight and wheel steps all slow down; far away they speed up again.
 */

/** Closest the wheel zoom gets to the surface under the cursor (m). */
export const MIN_SURFACE_DISTANCE = 0.06;
/** Height the camera keeps above floors and the ground (m). */
export const FLOOR_MARGIN = 0.05;
/** Camera jumps larger than this in one frame are view changes, not navigation, and are never clamped (m). */
export const TELEPORT_DISTANCE = 0.5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function smoothstep(e0: number, e1: number, x: number) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** OrbitControls rotateSpeed for a pivot distance: calm look-around up close, the usual orbit from far away. */
export function rotateSpeedFor(distance: number): number {
  return 0.35 + 0.5 * smoothstep(0.25, 4, distance);
}

/** Keyboard flight speed (m/s) for a pivot distance; Shift triples it. */
export function flySpeedFor(distance: number, fast: boolean): number {
  const base = clamp(distance * 0.7, 0.15, 1.4);
  return fast ? base * 3 : base;
}

/**
 * Distance the camera moves along the cursor ray for one wheel gesture.
 * Zooming in covers a fixed share of the distance to the surface and never passes MIN_SURFACE_DISTANCE,
 * so approaching a wall slows down instead of diving through it. Zooming out is a bit quicker.
 * @param surface distance to the surface under the cursor (or to the pivot if nothing is hit)
 * @param notches signed wheel notches, negative = zoom in
 */
export function wheelStep(surface: number, notches: number): number {
  const k = Math.min(3, Math.abs(notches));
  if (k === 0) return 0;
  if (notches < 0) {
    const room = Math.max(0, surface - MIN_SURFACE_DISTANCE);
    return Math.min(room, (surface * 0.2 + 0.005) * k);
  }
  return (surface * 0.25 + 0.04) * k;
}

/**
 * Distance to move in one frame while R (dir 1, in) or F (dir -1, out) is held: about 1.2 surface distances per
 * second, so the approach slows down near the surface and stops at MIN_SURFACE_DISTANCE. Shift doubles the pace.
 */
export function keyZoomStep(surface: number, dir: number, dt: number, fast: boolean): number {
  const rate = (fast ? 2.4 : 1.2) * Math.min(dt, 0.05);
  if (dir > 0) return Math.min(Math.max(0, surface - MIN_SURFACE_DISTANCE), (surface + 0.02) * rate);
  if (dir < 0) return (surface + 0.3) * rate;
  return 0;
}

/** Fraction of a pending camera offset to apply this frame (exponential smoothing, frame-rate independent). */
export function easeFraction(dt: number, rate = 14): number {
  return 1 - Math.exp(-rate * clamp(dt, 0, 0.1));
}

/** Horizontal footprint (scene x/z) of the cargo floor. */
export interface Footprint {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

export function inFootprint(x: number, z: number, f: Footprint | null): boolean {
  return !!f && x >= f.xMin && x <= f.xMax && z >= f.zMin && z <= f.zMax;
}

/**
 * Largest orbit polar angle (from straight up) that keeps the camera above `floorY` when orbiting a pivot at
 * `targetY` with radius `distance`. Returns PI (no limit) when the pivot itself is below the floor.
 */
export function maxPolarAngle(targetY: number, distance: number, floorY: number, margin = FLOOR_MARGIN): number {
  if (targetY < floorY - 1e-3 || distance <= 1e-6) return Math.PI;
  const h = floorY + margin - targetY;
  return Math.acos(clamp(h / distance, -1, 1));
}

/**
 * Lowest allowed camera height after a move from `prevY` to the new position (x, z).
 * The ground is always a floor; the cargo floor only counts if the camera was above it before (so looking at the
 * underbody from below keeps working). Returns -Infinity if nothing limits the camera.
 */
export function floorLimit(prevY: number, x: number, z: number, groundY: number, cargoFloorY: number, footprint: Footprint | null): number {
  let limit = groundY + FLOOR_MARGIN;
  if (inFootprint(x, z, footprint) && prevY >= cargoFloorY - 0.02) limit = Math.max(limit, cargoFloorY + FLOOR_MARGIN);
  return limit;
}
