/**
 * Touch and small-screen rules: how a finger on a part is told apart from a camera swipe, and how much render work
 * a phone gets. Pure functions so the thresholds are tested and shared by the viewport and the UI.
 */

/** A finger that rests this long on a part without moving picks it up (like the right mouse button). */
export const LONG_PRESS_MS = 380;
/** Movement (CSS px) up to which a resting finger still counts as resting; beyond it the gesture orbits the camera. */
export const TOUCH_SLOP_PX = 9;

export type TouchHold = "pending" | "orbit" | "move";

/**
 * Classifies a single finger that went down on a part: it orbits as soon as it travels further than the slop
 * before the long-press time, it picks the part up once it has rested long enough, and stays undecided until then.
 */
export function classifyTouchHold(elapsedMs: number, travelPx: number): TouchHold {
  if (travelPx > TOUCH_SLOP_PX) return "orbit";
  if (elapsedMs >= LONG_PRESS_MS) return "move";
  return "pending";
}

export interface DeviceInfo {
  /** Primary input is a finger (CSS `pointer: coarse`). */
  touch: boolean;
  /** Shorter side of the viewport in CSS px. */
  shortSide: number;
  /** Longer side of the viewport in CSS px. */
  longSide: number;
  /** window.devicePixelRatio */
  pixelRatio: number;
}

/** Phone-sized layout: a narrow window, or a touch device whose short side is phone-sized (also in landscape). */
export function isCompactLayout(d: Pick<DeviceInfo, "touch" | "shortSide" | "longSide">): boolean {
  if (d.longSide <= 0) return false;
  return d.shortSide < 560 || (!d.touch && d.longSide < 820) || (d.touch && d.longSide < 900);
}

export interface RenderBudget {
  /** Upper bound for the canvas pixel ratio. */
  maxDpr: number;
  /** Multisampling on the default framebuffer (fixed when the canvas is created). */
  antialias: boolean;
  /** "auto" quality may use post-processing and soft shadows. */
  allowHigh: boolean;
  /** Contact shadow under the van (renders the scene a second time every frame). */
  contactShadows: boolean;
  /** Workshop hall around the van as the default when the user never chose. */
  workshopDefault: boolean;
}

/**
 * Render work for the device: phones and tablets have the pixel density of a 4K monitor but a fraction of its GPU
 * and run on battery, so they render at a lower pixel ratio, without post-processing and without the extra shadow
 * pass. A high pixel ratio already hides jagged edges, so multisampling goes as well.
 */
export function renderBudget(d: DeviceInfo): RenderBudget {
  if (!d.touch) return { maxDpr: 1.75, antialias: true, allowHigh: true, contactShadows: true, workshopDefault: true };
  const phone = isCompactLayout(d);
  const maxDpr = Math.min(d.pixelRatio, phone ? 1.5 : 1.75);
  return { maxDpr, antialias: maxDpr < 1.5, allowHigh: false, contactShadows: false, workshopDefault: !phone };
}
