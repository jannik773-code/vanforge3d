import { create } from "zustand";

/**
 * Effective render quality of the viewport, decided in `Viewport` from the user's preference and the detected
 * renderer: `high` = post-processing, soft shadows and no CAD edge lines on furniture; `software` = no GPU.
 */
export const useRenderInfo = create<{ high: boolean; software: boolean }>(() => ({ high: true, software: false }));
