import { create } from "zustand";
import { isCompactLayout, renderBudget, type DeviceInfo, type RenderBudget } from "../core/touch";

/** Bottom sheet that is open in the compact (phone) layout. */
export type MobileSheet = "library" | "properties" | "menu" | null;

interface DeviceState extends DeviceInfo {
  compact: boolean;
  sheet: MobileSheet;
  /** Touch replacement for Ctrl/Shift while dragging: a picked-up part moves up and down instead of on the floor. */
  heightDrag: boolean;
  setSheet: (sheet: MobileSheet) => void;
  setHeightDrag: (on: boolean) => void;
}

function readDevice(): DeviceInfo {
  const w = globalThis.window;
  if (!w) return { touch: false, shortSide: 0, longSide: 0, pixelRatio: 1 };
  const touch = !!w.matchMedia?.("(pointer: coarse)").matches;
  const width = w.innerWidth;
  const height = w.innerHeight;
  return { touch, shortSide: Math.min(width, height), longSide: Math.max(width, height), pixelRatio: w.devicePixelRatio || 1 };
}

const initial = readDevice();

export const useDevice = create<DeviceState>((set) => ({
  ...initial,
  compact: isCompactLayout(initial),
  sheet: null,
  heightDrag: false,
  setSheet: (sheet) => set({ sheet }),
  setHeightDrag: (heightDrag) => set({ heightDrag }),
}));

/** Render budget decided once at startup (antialiasing cannot change after the canvas exists). */
export const startupBudget: RenderBudget = renderBudget(initial);

if (globalThis.window) {
  const update = () => {
    const d = readDevice();
    const compact = isCompactLayout(d);
    useDevice.setState((s) => ({ ...d, compact, sheet: compact ? s.sheet : null }));
  };
  globalThis.window.addEventListener("resize", update);
  globalThis.window.matchMedia?.("(pointer: coarse)").addEventListener?.("change", update);
}
