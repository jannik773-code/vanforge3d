import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { type BufferGeometry, DirectionalLight, DoubleSide, Matrix4, Vector3, Mesh, type Material, MeshStandardMaterial, PointLight, Scene, SpotLight, type Object3D, type InstancedMesh } from "three";
import { WebGLPathTracer } from "three-gpu-pathtracer";
import { create } from "zustand";
import { useStore } from "../../state/store";
import { activeEnvironment } from "./environment";

/**
 * "Foto rendern": progressive path tracing of the current view (three-gpu-pathtracer, WebGL).
 *
 * Light bounces between all surfaces, so the result has real indirect light, colour bleeding from wood onto the
 * white walls, soft area shadows and correct reflections in paint, chrome and glass. Each frame adds one sample;
 * after a few hundred samples the picture is noise-free. Moving the camera restarts the accumulation.
 *
 * The path tracer only understands MeshStandardMaterial/MeshPhysicalMaterial. The scene is therefore copied into a
 * separate render scene containing just those meshes (sky shaders, lines, labels and invisible click proxies are
 * left out); sky and distant scenery come from the HDR panorama instead.
 */

export const usePhotoProgress = create<{ samples: number; preparing: boolean; error: string | null }>(() => ({ samples: 0, preparing: true, error: null }));

/** Instanced meshes up to this count are expanded (fasteners, small repeats); grass and forests are skipped. */
const MAX_INSTANCES = 64;

/**
 * Materials the path tracer can use. Decals drawn with polygon offset (door gaps, seams) are left out: they rely on
 * the rasterizer's depth bias and would show up as stripes where they lie in the painted surface.
 */
function isPbr(m: Material | Material[]): boolean {
  const list = Array.isArray(m) ? m : [m];
  return list.every((x) => (x as MeshStandardMaterial).isMeshStandardMaterial && x.visible && x.colorWrite !== false && !x.polygonOffset && !(x.transparent && x.opacity < 0.02));
}

const fixedGeometry = new WeakMap<BufferGeometry, BufferGeometry>();
const twoSided = new WeakMap<Material, Material>();

/**
 * Two-sided copy of a material. Together with `windingFixed` the path tracer then shades every surface from the side
 * the ray comes from, like the rasterizer does, regardless of which way the procedural geometry faces.
 */
function doubleSided(m: Material | Material[]): Material | Material[] {
  if (Array.isArray(m)) return m.map((x) => doubleSided(x) as Material);
  if (m.side === DoubleSide) return m;
  let c = twoSided.get(m);
  if (!c) {
    c = m.clone();
    c.side = DoubleSide;
    twoSided.set(m, c);
  }
  return c;
}

/**
 * The path tracer decides front and back of a triangle from its winding and flips the shading normal for back hits.
 * Some procedural body parts are wound against their vertex normals (harmless in the rasterizer), which turns those
 * triangles black in the photo. This copy re-winds every triangle to agree with its vertex normals.
 */
function windingFixed(g: BufferGeometry): BufferGeometry {
  const hit = fixedGeometry.get(g);
  if (hit) return hit;
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  if (!pos || !nor) return g;
  const out = g.clone();
  const idx = out.index ? out.index.array : null;
  const count = idx ? idx.length : pos.count;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  const vn = new Vector3();
  let flipped = 0;
  const swapAttr = (i: number, j: number) => {
    for (const name of Object.keys(out.attributes)) {
      const at = out.attributes[name]!;
      for (let k = 0; k < at.itemSize; k++) {
        const t = at.array[i * at.itemSize + k]!;
        (at.array as Float32Array)[i * at.itemSize + k] = at.array[j * at.itemSize + k]!;
        (at.array as Float32Array)[j * at.itemSize + k] = t;
      }
    }
  };
  for (let t = 0; t + 2 < count; t += 3) {
    const i0 = idx ? idx[t]! : t;
    const i1 = idx ? idx[t + 1]! : t + 1;
    const i2 = idx ? idx[t + 2]! : t + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    n.subVectors(c, b).cross(a.clone().sub(b));
    vn.fromBufferAttribute(nor, i0).add(c.fromBufferAttribute(nor, i1)).add(b.fromBufferAttribute(nor, i2));
    if (n.dot(vn) < 0) {
      flipped++;
      if (idx) {
        (idx as Uint32Array)[t + 1] = i2;
        (idx as Uint32Array)[t + 2] = i1;
      } else swapAttr(i1, i2);
    }
  }
  const result = flipped > 0 ? out : g;
  if (result === g) out.dispose();
  fixedGeometry.set(g, result);
  return result;
}

/** Copies every visible PBR mesh and light of `scene` into a flat scene with world transforms baked in. */
export function buildRenderScene(scene: Scene): Scene {
  const out = new Scene();
  scene.updateMatrixWorld(true);
  const tmp = new Matrix4();
  const visit = (o: Object3D, visible: boolean) => {
    const vis = visible && o.visible;
    if (!vis) return;
    const mesh = o as Mesh;
    if (mesh.isMesh && mesh.geometry && isPbr(mesh.material)) {
      const inst = o as InstancedMesh;
      if (inst.isInstancedMesh) {
        if (inst.count <= MAX_INSTANCES) {
          for (let i = 0; i < inst.count; i++) {
            inst.getMatrixAt(i, tmp);
            const c = new Mesh(windingFixed(inst.geometry), doubleSided(inst.material));
            c.matrixAutoUpdate = false;
            c.matrix.multiplyMatrices(inst.matrixWorld, tmp);
            c.matrixWorld.copy(c.matrix);
            out.add(c);
          }
        }
      } else if (mesh.geometry.attributes.position && mesh.geometry.attributes.normal) {
        const c = new Mesh(windingFixed(mesh.geometry), doubleSided(mesh.material));
        c.matrixAutoUpdate = false;
        c.matrix.copy(mesh.matrixWorld);
        c.matrixWorld.copy(mesh.matrixWorld);
        out.add(c);
      }
    }
    const light = o as DirectionalLight | PointLight | SpotLight;
    if ((light as DirectionalLight).isDirectionalLight || (light as PointLight).isPointLight || (light as SpotLight).isSpotLight) {
      const c = light.clone(false);
      c.matrixAutoUpdate = false;
      c.matrix.copy(light.matrixWorld);
      c.matrixWorld.copy(light.matrixWorld);
      const t = (light as DirectionalLight).target;
      if (t) {
        const ct = (c as DirectionalLight).target;
        t.updateMatrixWorld();
        ct.matrixAutoUpdate = false;
        ct.matrix.copy(t.matrixWorld);
        ct.matrixWorld.copy(t.matrixWorld);
        out.add(ct);
      }
      out.add(c);
    }
    for (const ch of o.children) visit(ch, vis);
  };
  for (const ch of scene.children) visit(ch, true);
  const env = activeEnvironment.texture;
  if (env) {
    out.environment = env;
    out.environmentIntensity = activeEnvironment.intensity;
    out.environmentRotation.set(0, activeEnvironment.rotationY, 0);
    out.background = env;
    out.backgroundIntensity = activeEnvironment.intensity;
    out.backgroundRotation.set(0, activeEnvironment.rotationY, 0);
  }
  return out;
}

export function PhotoRenderer() {
  const { gl, scene, camera, size } = useThree();
  const tracer = useMemo(() => {
    const t = new WebGLPathTracer(gl);
    t.tiles.set(2, 2);
    t.bounces = 6;
    t.transmissiveBounces = 4;
    t.filterGlossyFactor = 0.4;
    t.minSamples = 1;
    t.renderDelay = 0;
    t.fadeDuration = 300;
    t.textureSize.set(512, 512);
    // While the first samples come in, show the normal rasterized view underneath.
    t.rasterizeSceneCallback = () => gl.render(scene, camera);
    return t;
  }, [gl, scene, camera]);
  const lastCam = useRef(new Matrix4());
  const built = useRef(false);

  // Rebuild the render scene when the design or what is shown changes (after door animations have settled).
  const project = useStore((s) => s.project);
  const hidden = useStore((s) => s.ui.hidden);
  const doors = useStore((s) => `${s.ui.slideDoorOpen}|${s.ui.rearDoorOpen}|${s.ui.windowsOpen}|${s.ui.bodyTransparency}|${s.ui.theme}|${s.ui.scenery}`);
  useEffect(() => {
    usePhotoProgress.setState({ samples: 0, preparing: true, error: null });
    const id = setTimeout(() => {
      try {
        const rs = buildRenderScene(scene);
        tracer.setScene(rs, camera);
        lastCam.current.copy(camera.matrixWorld);
        built.current = true;
        usePhotoProgress.setState({ preparing: false });
      } catch (e) {
        usePhotoProgress.setState({ preparing: false, error: (e as Error).message });
      }
    }, 900);
    return () => clearTimeout(id);
  }, [tracer, scene, camera, project, hidden, doors]);

  useEffect(() => () => tracer.dispose(), [tracer]);
  useEffect(() => {
    if (built.current) tracer.updateCamera();
  }, [tracer, size]);

  useFrame(() => {
    if (!built.current) {
      gl.render(scene, camera);
      return;
    }
    if (!lastCam.current.equals(camera.matrixWorld)) {
      lastCam.current.copy(camera.matrixWorld);
      tracer.setCamera(camera);
    }
    tracer.renderSample();
    const n = Math.floor(tracer.samples);
    if (n !== usePhotoProgress.getState().samples) usePhotoProgress.setState({ samples: n });
  }, 1);
  return null;
}
