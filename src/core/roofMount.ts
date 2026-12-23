import { worldBoxes } from "./buildGenerator";
import type { Project, Vec3 } from "./model";
import { findProduct } from "./products";
import type { VehicleGeometry } from "../vehicle/geometry";
import { measurementsOf, need } from "../vehicle/resolve";

/**
 * Placing solar modules on the outside of the roof above the cargo space. Everything comes from the vehicle data:
 * outer roof height = vehicle height minus sill height, usable width = width under the roof.
 */

/** Air between roof skin and module: cooling, and room for the brackets */
export const ROOF_GAP = 50;
const SPACING = 20;
/** Distance to the edges of the roof: sideways and to the rear and front end of the cargo space */
const MARGIN_X = 10;
const MARGIN_Y = 30;
const STEP = 20;
/** Outside of the roof is at least this far above the inner height (sheet metal and bows) */
const MIN_ROOF_BUILD = 40;

/** Highest point of the roof skin above the cargo floor */
export function outerRoofZ(project: Pick<Project, "vehicle">, geom: VehicleGeometry): number {
  const ms = measurementsOf(project);
  return Math.max(need(ms, "ext.height").v - need(ms, "door.rearSillHeight").v, geom.dims.H + MIN_ROOF_BUILD);
}

/** Vehicle height above the road with a part whose top is at `topZ` */
const heightWithRoofLoad = (project: Pick<Project, "vehicle">, topZ: number): number => {
  const ms = measurementsOf(project);
  return Math.max(need(ms, "ext.height").v, topZ + need(ms, "door.rearSillHeight").v);
};

/** Weight of the modules on the roof and the resulting vehicle height; null without modules */
export function roofLoad(project: Project): { kg: number; heightMm: number } | null {
  const boxes = worldBoxes(project, "day").filter((b) => findProduct(b.node.productId)?.kind === "solar");
  if (!boxes.length) return null;
  return { kg: boxes.reduce((t, b) => t + findProduct(b.node.productId)!.weightKg, 0), heightMm: heightWithRoofLoad(project, Math.max(...boxes.map((b) => b.max.z))) };
}

export interface RoofSpot {
  position: Vec3;
  size: Vec3;
}

/**
 * Finds places for `count` equal modules: symmetrical rows across the roof, long side along or across the van, around
 * everything that is already up there (roof vent, roof tent, other modules). Returns fewer when the roof is full.
 */
export function roofSpots(project: Project, geom: VehicleGeometry, module: Vec3, count: number): RoofSpot[] {
  const z = outerRoofZ(project, geom) + ROOF_GAP;
  const width = (geom.dims.roofW ?? geom.dims.W) - 2 * MARGIN_X;
  const y1 = geom.dims.L - MARGIN_Y;
  const taken = worldBoxes(project, "day").concat(worldBoxes(project, "night")).filter((b) => b.max.z > z - ROOF_GAP);
  const long = Math.max(module.x, module.y);
  const short = Math.min(module.x, module.y);
  let best: RoofSpot[] = [];
  for (const [w, d] of [
    [short, long],
    [long, short],
  ] as const) {
    const maxCols = Math.floor((width + SPACING) / (w + SPACING));
    for (let cols = 1; cols <= maxCols; cols++) {
      const left = -(cols * w + (cols - 1) * SPACING) / 2;
      const spots: RoofSpot[] = [];
      for (let c = 0; c < cols; c++) {
        const x = Math.round(left + c * (w + SPACING));
        let y = MARGIN_Y;
        while (y + d <= y1) {
          const hit = taken.some((b) => b.min.x < x + w + SPACING && b.max.x > x - SPACING && b.min.y < y + d + SPACING && b.max.y > y - SPACING);
          if (hit) y += STEP;
          else {
            spots.push({ position: { x, y, z }, size: { x: w, y: d, z: module.z } });
            y += d + SPACING;
          }
        }
      }
      // Fill row by row from the back, so that a part of the modules stays compact
      spots.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
      if (spots.length > best.length) best = spots;
      if (best.length >= count) return best.slice(0, count);
    }
  }
  return best;
}
