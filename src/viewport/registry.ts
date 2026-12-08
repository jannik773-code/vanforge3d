import type { Object3D } from "three";
import { create } from "zustand";
import { Vector3 } from "three";
import { SCENE_SCALE } from "../core/units";
import type { Vec3 } from "../core/model";

/** Zuordnung Knoten-ID -> Three-Objekt (äußere Gruppe des Knotens, ohne Gelenkanteil). */
export const objectRegistry = new Map<string, Object3D>();

/** Zähler, damit Komponenten bei Registrierung neu rendern können. */
export const useRegistryVersion = create<{ v: number; bump: () => void }>((set) => ({ v: 0, bump: () => set((s) => ({ v: s.v + 1 })) }));

/** Wurzelobjekt der CAD-Szene (mm, Z-oben) – für Umrechnungen Welt <-> Fahrzeugkoordinaten. */
export const sceneRootRef: { current: Object3D | null } = { current: null };

export function cadToThree(p: Vec3): Vector3 {
  return new Vector3(p.x * SCENE_SCALE, p.z * SCENE_SCALE, -p.y * SCENE_SCALE);
}

export function worldToCad(p: Vector3): Vec3 {
  const root = sceneRootRef.current;
  if (root) {
    const v = root.worldToLocal(p.clone());
    return { x: v.x, y: v.y, z: v.z };
  }
  return { x: p.x / SCENE_SCALE, y: -p.z / SCENE_SCALE, z: p.y / SCENE_SCALE };
}

/** Zeitstempel des letzten Zeigerereignisses, das ein Bauteil getroffen hat (für Klick-Durchreichung durch die Karosserie). */
export const partPointer = { lastTimeStamp: -1 };
