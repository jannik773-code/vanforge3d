import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { AnimationMixer, type AnimationAction, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import { create } from "zustand";
import { useStore, type DoorTargets, type VehicleZoneToggle } from "../state/store";
import { ALWAYS_VISIBLE, DOOR_NODES, doorClipTime, isOuterSkin, partToggle, type DoorNode, type ModelPartToggle } from "../vehicle/modelParts";
import { AssetPackMissingError } from "./assetPack";
import { loadVehicleAsset, type AssetVariant, type VehicleAsset } from "./vehicleAsset";
import { tr } from "../core/i18n";

/** Load state of the vehicle reference model, shown in the vehicle panel and the viewport controls. */
export interface AssetStatus {
  variant: AssetVariant | null;
  status: "off" | "loading" | "ready" | "error";
  error: string | null;
  triangles: number;
  meshes: number;
  /** Renderer statistics of the whole frame, sampled about once per second */
  drawCalls: number;
  frameTris: number;
  fps: number;
  geometries: number;
}

export const useAssetStatus = create<AssetStatus>(() => ({ variant: null, status: "off", error: null, triangles: 0, meshes: 0, drawCalls: 0, frameTris: 0, fps: 0, geometries: 0 }));

/** Loads the requested variant (null = none); falls back visibly when loading fails. */
export function useVehicleAsset(variant: AssetVariant | null): VehicleAsset | null {
  const [asset, setAsset] = useState<VehicleAsset | null>(null);
  useEffect(() => {
    if (!variant) {
      useAssetStatus.setState({ variant: null, status: "off", error: null });
      setAsset(null);
      return;
    }
    let alive = true;
    useAssetStatus.setState({ variant, status: "loading", error: null });
    loadVehicleAsset(variant).then(
      (a) => {
        if (!alive) return;
        setAsset(a);
        useAssetStatus.setState({ variant, status: "ready", triangles: a.triangles, meshes: a.meshes, error: null });
      },
      (e: unknown) => {
        if (!alive) return;
        setAsset(null);
        const msg = e instanceof Error ? e.message : String(e);
        useAssetStatus.setState({ variant, status: "error", error: msg });
        useStore
          .getState()
          .toast(
            "error",
            e instanceof AssetPackMissingError
              ? tr("Fahrzeugmodell fehlt: Der Ordner „vehicles“ muss neben der HTML-Datei liegen ({0}). Es wird das vereinfachte Modell angezeigt.", e.url)
              : tr("Fahrzeugmodell konnte nicht geladen werden ({0}). Es wird das vereinfachte Modell angezeigt.", msg),
          );
      },
    );
    return () => {
      alive = false;
    };
  }, [variant]);
  return asset && asset.variant === variant ? asset : null;
}

interface Entry {
  mesh: Mesh;
  toggle: ModelPartToggle | null;
  outer: boolean;
}

interface Prepared {
  entries: Entry[];
  doors: { node: Object3D; toggle: ModelPartToggle; action: AnimationAction | null; key: keyof DoorTargets }[];
  mixer: AnimationMixer;
  materials: Material[];
}

const DOOR_TARGET: Record<DoorNode, keyof DoorTargets> = { DOOR_SLIDE_RIGHT: "slide", DOOR_REAR_LEFT: "rearLeft", DOOR_REAR_RIGHT: "rearRight" };

/** Classifies the nodes once per loaded asset and gives every mesh its own material instance per role. */
function prepare(asset: VehicleAsset): Prepared {
  const entries: Entry[] = [];
  const clones = new Map<Material, { inner: Material; outer: Material }>();
  asset.scene.updateMatrixWorld(true);
  asset.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const ancestors: string[] = [];
    for (let p: Object3D | null = mesh.parent; p; p = p.parent) ancestors.push(p.name);
    const group = (mesh.userData.component_group as string | undefined) ?? undefined;
    const toggle = partToggle(group, ancestors);
    const outer = isOuterSkin(group ?? "", mesh.name);
    const src = mesh.material as Material;
    let pair = clones.get(src);
    if (!pair) {
      pair = { inner: src.clone(), outer: src.clone() };
      clones.set(src, pair);
    }
    mesh.material = outer ? pair.outer : pair.inner;
    // Planning view stays bright and shadow-free inside; the outer skin throws the shadow onto the ground
    mesh.castShadow = outer;
    mesh.receiveShadow = false;
    entries.push({ mesh, toggle, outer });
  });
  const mixer = new AnimationMixer(asset.scene);
  const doors = (Object.keys(DOOR_NODES) as DoorNode[]).flatMap((name) => {
    const node = asset.scene.getObjectByName(name);
    if (!node) return [];
    const clip = asset.animations.find((c) => c.name === DOOR_NODES[name].clip);
    const action = clip ? mixer.clipAction(clip) : null;
    if (action) {
      action.play();
      action.paused = true;
      action.time = doorClipTime(0);
    }
    return [{ node, toggle: DOOR_NODES[name].toggle, action, key: DOOR_TARGET[name] }];
  });
  mixer.update(0);
  const materials = [...clones.values()].flatMap((p) => [p.inner, p.outer]);
  return { entries, doors, mixer, materials };
}

export interface VehicleModelProps {
  asset: VehicleAsset;
  hidden: Record<VehicleZoneToggle, boolean>;
  xray: boolean;
  /** Outer skin hidden (interior view or exterior switched off) */
  exteriorOff: boolean;
  transparency: number;
}

/**
 * Vehicle reference model in vehicle coordinates. The glTF file is in metres, Y up, -Z forward with the origin at
 * the rear sill on the raw floor: one rotation (+90° about X) and one scale (×1000) map it onto VanForge's
 * millimetre frame (X right, Y forward, Z up) with the same origin. No other normalisation is applied.
 */
export function VehicleModel({ asset, hidden, xray, exteriorOff, transparency }: VehicleModelProps) {
  const prep = useMemo(() => prepare(asset), [asset]);
  useEffect(() => () => prep.materials.forEach((m) => m.dispose()), [prep]);

  // Visibility and transparency per component group
  useEffect(() => {
    const isHidden = (t: ModelPartToggle | null) => !!t && !ALWAYS_VISIBLE.includes(t) && !!hidden[t as VehicleZoneToggle];
    const outerOpacity = xray ? 0.1 : Math.max(0.06, 1 - transparency / 100);
    for (const e of prep.entries) {
      let visible = !isHidden(e.toggle);
      if (e.outer) visible = visible && !exteriorOff && !hidden.exterior && transparency < 100;
      e.mesh.visible = visible;
    }
    for (const d of prep.doors) d.node.visible = !hidden[d.toggle as VehicleZoneToggle];
    const seen = new Set<Material>();
    for (const e of prep.entries) {
      const m = e.mesh.material as MeshStandardMaterial;
      if (seen.has(m)) continue;
      seen.add(m);
      const opacity = e.outer ? outerOpacity : xray ? 0.18 : 1;
      m.transparent = opacity < 1;
      m.opacity = opacity;
      m.depthWrite = opacity > 0.6;
      m.needsUpdate = true;
    }
  }, [prep, hidden, xray, exteriorOff, transparency]);

  // Hook for automated UI tests: door poses and visibility of the model nodes (vehicle mm / degrees)
  useEffect(() => {
    const w = window as unknown as { __vanforgeVehicleModel?: () => unknown };
    w.__vanforgeVehicleModel = () => ({
      variant: asset.variant,
      meshes: prep.entries.length,
      visibleMeshes: prep.entries.filter((e) => e.mesh.visible && (!e.mesh.parent || e.mesh.parent.visible)).length,
      doors: Object.fromEntries(prep.doors.map((d) => [d.node.name, { visible: d.node.visible, x: Math.round(d.node.position.x * 1000), y: Math.round(-d.node.position.z * 1000), yawDeg: Math.round((2 * Math.atan2(d.node.quaternion.y, d.node.quaternion.w) * 180) / Math.PI) }])),
      hidden: prep.entries.filter((e) => !e.mesh.visible).map((e) => e.mesh.name),
    });
    return () => void delete w.__vanforgeVehicleModel;
  }, [asset, prep]);

  // Doors: continuous 0…1 along the modelled clip (first half = opening), eased toward the target
  const doorTargets = useStore((s) => s.ui.doors);
  const pos = useRef<DoorTargets>({ ...doorTargets });
  const first = useRef(true);
  const { invalidate } = useThree();
  useFrame((_, dt) => {
    let changed = first.current;
    first.current = false;
    for (const d of prep.doors) {
      const target = doorTargets[d.key];
      const cur = pos.current[d.key];
      if (Math.abs(target - cur) < 1e-4) continue;
      const step = Math.min(Math.abs(target - cur), dt / 1.2);
      pos.current[d.key] = cur + Math.sign(target - cur) * step;
      changed = true;
    }
    if (!changed) return;
    for (const d of prep.doors) if (d.action) d.action.time = doorClipTime(pos.current[d.key]);
    prep.mixer.update(0);
    invalidate();
  });

  return (
    <group rotation={[Math.PI / 2, 0, 0]} scale={1000} userData={{ vehicleModel: asset.variant }}>
      <primitive object={asset.scene} />
    </group>
  );
}

/** Samples renderer statistics (draw calls, triangles, frame rate) for the vehicle panel. */
export function RenderStats() {
  const { gl } = useThree();
  const acc = useRef({ t: 0, frames: 0 });
  useEffect(() => {
    // Count all passes of a frame (post-processing renders several times); reset at the start of each frame
    gl.info.autoReset = false;
    return () => void (gl.info.autoReset = true);
  }, [gl]);
  useFrame((_, dt) => {
    const calls = gl.info.render.calls;
    const tris = gl.info.render.triangles;
    gl.info.reset();
    acc.current.t += dt;
    acc.current.frames++;
    if (acc.current.t < 1) return;
    const fps = acc.current.frames / acc.current.t;
    acc.current = { t: 0, frames: 0 };
    useAssetStatus.setState({ drawCalls: calls, frameTris: tris, fps: Math.round(fps), geometries: gl.info.memory.geometries });
  });
  return null;
}
