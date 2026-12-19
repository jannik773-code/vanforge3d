import { type AnimationClip, type BufferGeometry, type Group, type Material, Mesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from "three-mesh-bvh";
import browserUrl from "../assets/vehicle/proace-city-l2-browser.glb?url";
import detailedUrl from "../assets/vehicle/proace-city-l2-detailed.glb?url";

/**
 * Loads the vehicle reference model (assets/vehicles/proace-city-l2, compressed runtime copy in
 * src/assets/vehicle). Only one variant is kept in memory: loading the other one disposes the first.
 * Rendering only: collision uses src/vehicle/geometry.ts and the contour extracted from the same model.
 */
export type AssetVariant = "browser" | "detailed";

const URLS: Record<AssetVariant, string> = { browser: browserUrl, detailed: detailedUrl };

export interface VehicleAsset {
  variant: AssetVariant;
  scene: Group;
  animations: AnimationClip[];
  triangles: number;
  meshes: number;
}

// three-mesh-bvh: BVH-accelerated raycasts (camera navigation and picking against ~1 M triangles)
Mesh.prototype.raycast = acceleratedRaycast;
let current: { variant: AssetVariant; promise: Promise<VehicleAsset> } | null = null;
let loaded: VehicleAsset | null = null;

function dispose(a: VehicleAsset) {
  a.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const g = m.geometry as BufferGeometry & { boundsTree?: unknown };
    if (g.boundsTree) disposeBoundsTree.call(g);
    g.dispose();
    for (const mat of ([] as Material[]).concat(m.material)) mat.dispose();
  });
}

/** Builds the raycast BVHs in small batches so the first frame is not blocked. */
function buildBvhLater(scene: Group) {
  const meshes: Mesh[] = [];
  scene.traverse((o) => {
    if ((o as Mesh).isMesh) meshes.push(o as Mesh);
  });
  let i = 0;
  const step = () => {
    const end = Math.min(meshes.length, i + 40);
    for (; i < end; i++) {
      const g = meshes[i]!.geometry as BufferGeometry & { boundsTree?: unknown };
      if (!g.boundsTree && g.index) computeBoundsTree.call(g);
    }
    if (i < meshes.length) setTimeout(step, 0);
  };
  setTimeout(step, 0);
}

/**
 * Decodes a base64 data URL without fetch(). The single-file browser build inlines the GLBs as data URLs, and the
 * claude.ai artifact sandbox blocks fetch() even for data: URLs ("Failed to fetch").
 */
export function dataUrlToArrayBuffer(url: string): ArrayBuffer {
  const comma = url.indexOf(",");
  const bin = atob(url.slice(comma + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function loadGltf(loader: GLTFLoader, url: string) {
  if (!url.startsWith("data:")) return loader.loadAsync(url);
  return new Promise<Awaited<ReturnType<GLTFLoader["loadAsync"]>>>((resolve, reject) => {
    // Let the UI show "loading" before the synchronous decode
    setTimeout(() => {
      try {
        loader.parse(dataUrlToArrayBuffer(url), "", resolve, reject);
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    }, 0);
  });
}

export function loadVehicleAsset(variant: AssetVariant): Promise<VehicleAsset> {
  if (current?.variant === variant) return current.promise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const promise = loadGltf(loader, URLS[variant]).then((gltf) => {
    let triangles = 0;
    let meshes = 0;
    gltf.scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      meshes++;
      const g = m.geometry;
      triangles += (g.index ? g.index.count : g.getAttribute("position").count) / 3;
    });
    const asset: VehicleAsset = { variant, scene: gltf.scene, animations: gltf.animations, triangles: Math.round(triangles), meshes };
    // Never keep both variants: free the previous one once the new one is ready
    if (loaded && loaded !== asset) dispose(loaded);
    loaded = asset;
    buildBvhLater(gltf.scene);
    return asset;
  });
  current = { variant, promise };
  promise.catch(() => {
    if (current?.promise === promise) current = null;
  });
  return promise;
}
