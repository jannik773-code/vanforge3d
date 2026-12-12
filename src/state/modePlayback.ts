import type { ModeAnimStep, Transform } from "../core/model";

/** Ein laufender Schritt der Umbau-Animation (Lagen im Elternsystem des Knotens, mm/Grad). */
export interface PlaybackItem extends ModeAnimStep {
  from: Transform;
  to: Transform;
}

export interface Playback {
  start: number;
  total: number;
  items: PlaybackItem[];
}

/**
 * Laufende Umbau-Animation. Das Projekt ist beim Start schon im Zielzustand; der Viewport
 * (viewport/ModeAnimator.tsx) überschreibt pro Frame Lage, Sichtbarkeit und Deckkraft der betroffenen
 * Three-Objekte und stellt am Ende den Projektzustand wieder her. Kein React-State: keine Neuberechnung pro Frame.
 */
export const modePlayback: { current: Playback | null; finish: (() => void) | null } = { current: null, finish: null };
