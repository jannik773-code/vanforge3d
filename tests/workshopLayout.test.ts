import { describe, expect, it } from "vitest";
import { BAY, HALL, wallVisible } from "../src/core/workshopLayout";

describe("workshop layout", () => {
  it("shows every wall from inside the hall", () => {
    for (const side of ["left", "right", "front", "rear", "ceiling"] as const) expect(wallVisible(side, 0, 1.6, 0)).toBe(true);
  });

  it("hides only the walls between an outside camera and the hall", () => {
    // high above and behind the rear right corner
    const cam = [HALL.halfWidth + 1, HALL.height + 2, HALL.rear + 1] as const;
    expect(wallVisible("right", ...cam)).toBe(false);
    expect(wallVisible("rear", ...cam)).toBe(false);
    expect(wallVisible("ceiling", ...cam)).toBe(false);
    expect(wallVisible("left", ...cam)).toBe(true);
    expect(wallVisible("front", ...cam)).toBe(true);
  });

  it("keeps the parking bay inside the hall with room around the van", () => {
    expect(BAY.halfWidth).toBeLessThan(HALL.halfWidth - 1.5);
    expect(BAY.front).toBeGreaterThan(HALL.front + 1.5);
    expect(BAY.rear).toBeLessThan(HALL.rear - 1.5);
  });

  it("leaves room for the default perspective and photo cameras", () => {
    // photo view: about 4.3 m right of the van axis, 1.65 m above the ground
    expect(wallVisible("right", 4.3, 1.65, 3)).toBe(true);
    expect(HALL.height).toBeGreaterThan(3.5);
  });
});
