import { describe, expect, it } from "vitest";
import { FLOOR_MARGIN, MIN_SURFACE_DISTANCE, flySpeedFor, keyZoomStep, floorLimit, maxPolarAngle, rotateSpeedFor, wheelStep } from "../src/core/cameraNav";

const footprint = { xMin: -0.8, xMax: 0.8, zMin: -2, zMax: 0 };

describe("close-range camera navigation", () => {
  it("rotates and flies slower close to the pivot than far away", () => {
    expect(rotateSpeedFor(0.1)).toBeLessThan(rotateSpeedFor(1));
    expect(rotateSpeedFor(1)).toBeLessThan(rotateSpeedFor(6));
    expect(rotateSpeedFor(0.1)).toBeGreaterThan(0.2);
    expect(flySpeedFor(0.2, false)).toBeLessThan(0.2);
    expect(flySpeedFor(10, false)).toBe(1.4);
    expect(flySpeedFor(10, true)).toBeCloseTo(4.2);
  });

  it("wheel zoom slows down near a surface and never passes the minimum distance", () => {
    let d = 1;
    for (let i = 0; i < 200; i++) d -= wheelStep(d, -3);
    expect(d).toBeGreaterThanOrEqual(MIN_SURFACE_DISTANCE - 1e-9);
    expect(d).toBeLessThan(MIN_SURFACE_DISTANCE + 0.01);
    expect(wheelStep(0.3, -1)).toBeLessThan(wheelStep(3, -1));
    expect(wheelStep(MIN_SURFACE_DISTANCE, -1)).toBe(0);
    expect(wheelStep(0.06, 1)).toBeGreaterThan(0);
    expect(wheelStep(1, 0)).toBe(0);
  });

  it("R/F keyboard zoom approaches a surface smoothly and stops in front of it", () => {
    let d = 2;
    for (let i = 0; i < 600; i++) d -= keyZoomStep(d, 1, 1 / 60, false);
    expect(d).toBeGreaterThanOrEqual(MIN_SURFACE_DISTANCE - 1e-9);
    expect(d).toBeLessThan(MIN_SURFACE_DISTANCE + 0.02);
    expect(keyZoomStep(0.2, 1, 1 / 60, false)).toBeLessThan(keyZoomStep(2, 1, 1 / 60, false));
    expect(keyZoomStep(0.2, 1, 1 / 60, true)).toBeGreaterThan(keyZoomStep(0.2, 1, 1 / 60, false));
    expect(keyZoomStep(MIN_SURFACE_DISTANCE, -1, 1 / 60, false)).toBeGreaterThan(0);
  });

  it("limits the orbit so the camera stays above the floor", () => {
    // pivot on the floor: camera may go down to just above horizontal
    const a = maxPolarAngle(0, 1, 0);
    expect(a).toBeLessThan(Math.PI / 2);
    expect(Math.cos(a)).toBeCloseTo(FLOOR_MARGIN);
    // pivot high above the floor: orbiting below the pivot is allowed
    expect(maxPolarAngle(1, 0.5, 0)).toBe(Math.PI);
    // pivot below the floor (underbody): no limit
    expect(maxPolarAngle(-0.3, 1, 0)).toBe(Math.PI);
  });

  it("keeps the camera above the cargo floor only when it came from above", () => {
    expect(floorLimit(0.5, 0, -1, -0.56, 0, footprint)).toBeCloseTo(FLOOR_MARGIN);
    // looking at the underbody from below stays possible
    expect(floorLimit(0.01, 0, -1, -0.56, 0, footprint)).toBeCloseTo(FLOOR_MARGIN);
    expect(floorLimit(-0.3, 0, -1, -0.56, 0, footprint)).toBeCloseTo(-0.56 + FLOOR_MARGIN);
    // outside the van only the ground counts
    expect(floorLimit(0.5, 2, -1, -0.56, 0, footprint)).toBeCloseTo(-0.56 + FLOOR_MARGIN);
  });
});
