import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { EquirectangularReflectionMapping, PMREMGenerator, type Texture } from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";

/**
 * Image-based lighting from real HDR panoramas (CC0, Poly Haven via @pmndrs/assets, embedded offline).
 *
 * The rasterizer gets a prefiltered PMREM texture; the path tracer ("Foto rendern") needs the raw equirectangular
 * panorama, so the active one is published in `activeEnvironment`.
 */
export type HdriName = "forest" | "night" | "park" | "sky" | "studio" | "warehouse";

const loaders: Record<HdriName, () => Promise<{ default: string }>> = {
  forest: () => import("@pmndrs/assets/hdri/forest.exr.js"),
  night: () => import("@pmndrs/assets/hdri/night.exr.js"),
  park: () => import("@pmndrs/assets/hdri/park.exr.js"),
  sky: () => import("@pmndrs/assets/hdri/sky.exr.js"),
  studio: () => import("@pmndrs/assets/hdri/studio.exr.js"),
  warehouse: () => import("@pmndrs/assets/hdri/warehouse.exr.js"),
};

const cache = new Map<HdriName, Promise<Texture>>();
export function loadHdri(name: HdriName): Promise<Texture> {
  let p = cache.get(name);
  if (!p) {
    p = loaders[name]().then(async (m) => {
      const tex = await new EXRLoader().loadAsync(m.default);
      tex.mapping = EquirectangularReflectionMapping;
      return tex;
    });
    cache.set(name, p);
  }
  return p;
}

/** The equirectangular panorama currently lighting the scene, with its intensity and rotation (radians around Y). */
export const activeEnvironment: { texture: Texture | null; intensity: number; rotationY: number } = { texture: null, intensity: 1, rotationY: 0 };

/** Sets `scene.environment` from an HDRI; keeps the last one while the next is loading. */
export function HdriEnvironment({ name, intensity, rotationY = 0 }: { name: HdriName; intensity: number; rotationY?: number }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    let disposed = false;
    let env: Texture | null = null;
    const pmrem = new PMREMGenerator(gl);
    loadHdri(name)
      .then((tex) => {
        if (disposed) return;
        env = pmrem.fromEquirectangular(tex).texture;
        scene.environment = env;
        scene.environmentIntensity = intensity;
        scene.environmentRotation.set(0, rotationY, 0);
        activeEnvironment.texture = tex;
        activeEnvironment.intensity = intensity;
        activeEnvironment.rotationY = rotationY;
        invalidate();
      })
      .catch(() => {
        /* without the HDRI the scene keeps its direct lights */
      });
    return () => {
      disposed = true;
      if (env && scene.environment === env) scene.environment = null;
      env?.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate, name, intensity, rotationY]);
  return null;
}
