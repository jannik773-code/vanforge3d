import { describe, expect, it } from "vitest";
import { LONG_PRESS_MS, TOUCH_SLOP_PX, classifyTouchHold, isCompactLayout, renderBudget } from "../src/core/touch";

describe("classifyTouchHold", () => {
  it("waits while the finger rests and has not rested long enough", () => {
    expect(classifyTouchHold(0, 0)).toBe("pending");
    expect(classifyTouchHold(LONG_PRESS_MS - 1, TOUCH_SLOP_PX)).toBe("pending");
  });
  it("picks the part up after a long press", () => {
    expect(classifyTouchHold(LONG_PRESS_MS, 2)).toBe("move");
  });
  it("orbits when the finger travels before the long press", () => {
    expect(classifyTouchHold(50, TOUCH_SLOP_PX + 1)).toBe("orbit");
    expect(classifyTouchHold(LONG_PRESS_MS + 100, 40)).toBe("orbit");
  });
});

describe("isCompactLayout", () => {
  it("treats phones as compact in portrait and landscape", () => {
    expect(isCompactLayout({ touch: true, shortSide: 390, longSide: 844 })).toBe(true);
    expect(isCompactLayout({ touch: true, shortSide: 430, longSide: 932 })).toBe(true);
  });
  it("keeps tablets and desktop windows in the full layout", () => {
    expect(isCompactLayout({ touch: true, shortSide: 820, longSide: 1180 })).toBe(false);
    expect(isCompactLayout({ touch: false, shortSide: 900, longSide: 1600 })).toBe(false);
  });
  it("uses the compact layout for a narrow desktop window", () => {
    expect(isCompactLayout({ touch: false, shortSide: 700, longSide: 760 })).toBe(true);
  });
  it("ignores an unknown size", () => {
    expect(isCompactLayout({ touch: false, shortSide: 0, longSide: 0 })).toBe(false);
  });
});

describe("renderBudget", () => {
  it("leaves the desktop budget unchanged", () => {
    const b = renderBudget({ touch: false, shortSide: 1000, longSide: 1900, pixelRatio: 2 });
    expect(b).toEqual({ maxDpr: 1.75, antialias: true, allowHigh: true, contactShadows: true, workshopDefault: true });
  });
  it("lightens the load on a phone", () => {
    const b = renderBudget({ touch: true, shortSide: 390, longSide: 844, pixelRatio: 3 });
    expect(b.maxDpr).toBe(1.5);
    expect(b.allowHigh).toBe(false);
    expect(b.contactShadows).toBe(false);
    expect(b.antialias).toBe(false);
    expect(b.workshopDefault).toBe(false);
  });
  it("keeps multisampling on a low-density touch screen", () => {
    const b = renderBudget({ touch: true, shortSide: 800, longSide: 1280, pixelRatio: 1 });
    expect(b.maxDpr).toBe(1);
    expect(b.antialias).toBe(true);
    expect(b.workshopDefault).toBe(true);
  });
});
