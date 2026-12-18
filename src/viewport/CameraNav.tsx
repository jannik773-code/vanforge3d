import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Mesh, Raycaster, Vector2, Vector3, type Camera, type Material, type Object3D, type Scene } from "three";
import { useStore } from "../state/store";
import { easeFraction, flySpeedFor, keyZoomStep, floorLimit, inFootprint, maxPolarAngle, rotateSpeedFor, TELEPORT_DISTANCE, wheelStep, type Footprint } from "../core/cameraNav";

interface Orbit {
  target: Vector3;
  update: () => void;
  rotateSpeed: number;
  maxPolarAngle: number;
}

/** Keyboard camera: W/S forward/back, A/D sideways, Q/E down/up, R/F zoom in/out, Shift = faster. */
const flyKeys = new Set<string>();
function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

const isOrtho = (c: Camera) => !!(c as { isOrthographicCamera?: boolean }).isOrthographicCamera;

function visibleInWorld(o: Object3D | null): boolean {
  for (let p = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

function seeThrough(m: Material | Material[]): boolean {
  const list = Array.isArray(m) ? m : [m];
  return list.every((x) => !x.visible || (x.transparent && x.opacity < 0.35));
}

/**
 * Distance to the first visible surface along a ray. Unlike pointer picking this also hits meshes whose
 * `raycast` is switched off for clicks (cargo floor, walls), but skips sky domes, instanced vegetation,
 * see-through body panels and everything cut away by the section plane.
 */
function surfaceDistance(scene: Scene, raycaster: Raycaster, clipping: { distanceToPoint: (p: Vector3) => number }[]): number | null {
  const hits: { distance: number; point: Vector3 }[] = [];
  const meshRaycast = Mesh.prototype.raycast;
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || (mesh as unknown as { isInstancedMesh?: boolean }).isInstancedMesh) return;
    if (!mesh.geometry || seeThrough(mesh.material)) return;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const r = (mesh.geometry.boundingSphere?.radius ?? 0) * mesh.matrixWorld.getMaxScaleOnAxis();
    if (r > 40) return; // sky domes and ground discs
    meshRaycast.call(mesh, raycaster, hits as never);
  });
  hits.sort((a, b) => a.distance - b.distance);
  for (const h of hits) {
    if (clipping.some((pl) => pl.distanceToPoint(h.point) < 0)) continue;
    // Hidden parents are only checked for actual hits (cheaper than for every mesh)
    if (!visibleInWorld((h as unknown as { object: Object3D }).object)) continue;
    return h.distance;
  }
  return null;
}

/**
 * Camera navigation for the perspective view, tuned for close range:
 * - wheel zoom moves towards the cursor, slows down near surfaces and keeps the pivot on the surface,
 * - pressing a mouse button re-centres the orbit pivot on the surface in the middle of the view, so orbiting
 *   up close turns the view around what you are looking at instead of swinging the camera through the van,
 * - rotate and keyboard speed scale with the pivot distance, keyboard flight accelerates and brakes smoothly,
 * - the camera stays above the ground and above the cargo floor.
 * The orthographic views keep the plain OrbitControls zoom.
 */
export function CameraNav({ groundY, cargoFloorY, roofY, footprint }: { groundY: number; cargoFloorY: number; roofY: number; footprint: Footprint | null }) {
  const { camera, gl, controls, scene } = useThree();
  const pending = useRef(new Vector3());
  const velocity = useRef(new Vector3());
  const prevPos = useRef(new Vector3(Number.NaN, 0, 0));
  const zoomProbe = useRef<{ at: number; surface: number | null }>({ at: 0, surface: null });
  const probeCenter = useRef<(() => number | null) | null>(null);
  const view = useStore((s) => s.ui.view);
  const viewNonce = useStore((s) => s.ui.viewNonce);
  const focusNonce = useStore((s) => s.ui.focusNonce);

  // A view preset or focus jump discards any glide still in progress
  useEffect(() => {
    pending.current.set(0, 0, 0);
    velocity.current.set(0, 0, 0);
    prevPos.current.set(Number.NaN, 0, 0);
  }, [view, viewNonce, focusNonce]);

  // Mouse: zoom to cursor and pivot on the surface
  useEffect(() => {
    const el = gl.domElement;
    const ray = new Raycaster();
    const ndc = new Vector2();
    const castFrom = (x: number, y: number, offset?: Vector3) => {
      ndc.set(x, y);
      ray.setFromCamera(ndc, camera);
      if (offset) ray.ray.origin.add(offset);
      ray.near = 0;
      ray.far = 200;
      return surfaceDistance(scene, ray, gl.clippingPlanes);
    };
    const onWheel = (e: WheelEvent) => {
      const ctrl = controls as unknown as Orbit | null;
      if (!ctrl || isOrtho(camera)) return;
      e.preventDefault();
      // On touch devices OrbitControls zoom is on for the pinch; a wheel (trackpad, mouse) stays ours
      e.stopImmediatePropagation();
      // Trackpads send many small steps, mouse wheels few big ones
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const notches = Math.max(-3, Math.min(3, px / 100));
      if (notches === 0) return;
      const r = el.getBoundingClientRect();
      // Cast from where the camera will be once the pending glide is done, so fast wheel spins don't overshoot
      const hit = castFrom(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1, pending.current);
      // The pivot travels with the glide, so its distance to the current camera is the final orbit radius
      const pivot = camera.position.distanceTo(ctrl.target);
      // Nothing under the cursor (sky): fly on at a moderate pace instead of stalling at the old pivot
      const step = wheelStep(hit ?? Math.max(pivot, 1), notches);
      pending.current.addScaledVector(ray.ray.direction, notches < 0 ? step : -step);
      // Pivot on the current view axis at the depth of the surface under the cursor: the view direction stays put,
      // and the glide in useFrame carries the pivot along with the camera
      const fwd = camera.getWorldDirection(new Vector3());
      const depth = Math.max(0.05, (hit ?? pivot) + (notches < 0 ? -step : step));
      ctrl.target.copy(camera.position).addScaledVector(fwd, depth);
      ctrl.update();
    };
    const onPointerDown = (e: PointerEvent) => {
      const ctrl = controls as unknown as Orbit | null;
      if (!ctrl || isOrtho(camera)) return;
      if (e.pointerType === "touch" && !e.isPrimary) return;
      let d = castFrom(0, 0, pending.current);
      if (d === null) return;
      // Inside the van, never orbit around something far outside (e.g. a tree seen through the open rear door):
      // that would swing the camera out through the walls. A short radius turns the view in place.
      const p = camera.position;
      if (inFootprint(p.x, p.z, footprint) && p.y >= cargoFloorY && p.y <= roofY) d = Math.min(d, 0.9);
      const fwd = camera.getWorldDirection(new Vector3());
      // Re-centring along the current view axis does not move the picture, it only changes the orbit radius
      ctrl.target.copy(camera.position).addScaledVector(fwd, Math.max(0.05, d));
      ctrl.update();
    };
    probeCenter.current = () => castFrom(0, 0, pending.current);
    // Capture phase: runs before the OrbitControls listener on the same element
    el.addEventListener("wheel", onWheel, { passive: false, capture: true });
    el.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => {
      el.removeEventListener("wheel", onWheel, { capture: true });
      el.removeEventListener("pointerdown", onPointerDown, { capture: true });
    };
  }, [camera, gl, controls, scene, footprint, cargoFloorY, roofY]);

  // Development server only: camera state for automated checks
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __vfCamState?: () => unknown }).__vfCamState = () => {
      const t = (controls as unknown as Orbit | null)?.target;
      return { pos: camera.position.toArray(), target: t?.toArray(), pivot: t ? camera.position.distanceTo(t) : null };
    };
  }, [camera, controls]);

  // Keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector(".modal-back")) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "q", "e", "r", "f"].includes(k)) {
        flyKeys.add(k);
        e.preventDefault();
      }
      if (e.key === "Shift") flyKeys.add("shift");
    };
    const up = (e: KeyboardEvent) => {
      flyKeys.delete(e.key.toLowerCase());
      if (e.key === "Shift") flyKeys.delete("shift");
    };
    const clear = () => flyKeys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, []);

  useFrame((_, rawDt) => {
    const ctrl = controls as unknown as Orbit | null;
    const dt = Math.min(rawDt, 0.05);
    const ortho = isOrtho(camera);
    const pivot = ctrl ? camera.position.distanceTo(ctrl.target) : 2;
    const move = new Vector3();

    // Keyboard flight with smooth acceleration and braking
    const want = new Vector3();
    const fwd = camera.getWorldDirection(new Vector3());
    const up = new Vector3(0, 1, 0);
    // Forward in the ground plane (perspective); in orthographic views "W" = screen up
    let forward = fwd.clone().setY(0);
    if (ortho || forward.lengthSq() < 1e-6) forward = camera.up.clone().applyQuaternion(camera.quaternion);
    if (ortho && Math.abs(forward.y) > 0.9 && Math.abs(fwd.y) < 0.1) forward = up.clone();
    forward.normalize();
    const right = new Vector3().crossVectors(fwd, camera.up).normalize();
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    if (flyKeys.has("w")) want.add(forward);
    if (flyKeys.has("s")) want.sub(forward);
    if (flyKeys.has("d")) want.add(right);
    if (flyKeys.has("a")) want.sub(right);
    if (flyKeys.has("e")) want.add(up);
    if (flyKeys.has("q")) want.sub(up);
    if (want.lengthSq() > 0) {
      const speed = ortho ? (flyKeys.has("shift") ? 4 : 1.4) * (180 / Math.max(1, (camera as unknown as { zoom: number }).zoom)) : flySpeedFor(pivot, flyKeys.has("shift"));
      want.normalize().multiplyScalar(speed);
    }
    velocity.current.lerp(want, easeFraction(dt, want.lengthSq() > 0 ? 10 : 14));
    if (velocity.current.lengthSq() < 1e-8) velocity.current.set(0, 0, 0);
    move.addScaledVector(velocity.current, dt);

    // R/F: zoom along the view axis towards the surface in the middle of the view (slows down like the wheel)
    const zoomDir = (flyKeys.has("r") ? 1 : 0) - (flyKeys.has("f") ? 1 : 0);
    if (zoomDir !== 0 && ctrl) {
      if (ortho) {
        const oc = camera as unknown as { zoom: number; updateProjectionMatrix: () => void };
        oc.zoom = Math.min(4000, Math.max(20, oc.zoom * Math.exp(zoomDir * (flyKeys.has("shift") ? 3 : 1.5) * dt)));
        oc.updateProjectionMatrix();
      } else {
        const now = performance.now();
        // Re-cast a few times per second only; the surface depth hardly changes between frames
        if (now - zoomProbe.current.at > 120) {
          zoomProbe.current.at = now;
          zoomProbe.current.surface = probeCenter.current?.() ?? null;
        }
        const surface = zoomProbe.current.surface ?? Math.max(pivot, 1);
        const step = keyZoomStep(surface, zoomDir, dt, flyKeys.has("shift"));
        if (zoomProbe.current.surface !== null) zoomProbe.current.surface = Math.max(0, surface - zoomDir * step);
        if (step > 0) {
          const zfwd = camera.getWorldDirection(new Vector3());
          camera.position.addScaledVector(zfwd, zoomDir * step);
          // Keep the pivot on the surface ahead, so orbiting afterwards turns around what is in view
          ctrl.target.copy(camera.position).addScaledVector(zfwd, Math.max(0.05, zoomProbe.current.surface ?? pivot - zoomDir * step));
          ctrl.update();
        }
      }
    } else zoomProbe.current.at = 0;

    // Wheel glide
    if (pending.current.lengthSq() > 1e-10) {
      const part = pending.current.clone().multiplyScalar(easeFraction(dt));
      if (pending.current.lengthSq() < 1e-8) part.copy(pending.current);
      pending.current.sub(part);
      move.add(part);
    }

    if (move.lengthSq() > 0) {
      camera.position.add(move);
      ctrl?.target.add(move);
    }

    if (!ortho && ctrl) {
      // Keep the camera above the ground and the cargo floor (navigation only, not view jumps)
      const prev = prevPos.current;
      if (!Number.isNaN(prev.x) && prev.distanceTo(camera.position) < TELEPORT_DISTANCE) {
        const minY = floorLimit(prev.y, camera.position.x, camera.position.z, groundY, cargoFloorY, footprint);
        if (camera.position.y < minY) {
          // Lift the pivot by the same amount, so pressing Q on the floor does not tilt the view downwards
          ctrl.target.y += minY - camera.position.y;
          camera.position.y = minY;
        }
      }
      const inside = inFootprint(camera.position.x, camera.position.z, footprint) && camera.position.y >= cargoFloorY;
      const floorY = inside && inFootprint(ctrl.target.x, ctrl.target.z, footprint) ? cargoFloorY : groundY;
      const dist = camera.position.distanceTo(ctrl.target);
      const limit = maxPolarAngle(ctrl.target.y, dist, floorY);
      // Only tighten the limit if the camera already satisfies it, otherwise OrbitControls would snap it
      const polar = Math.acos(Math.max(-1, Math.min(1, (camera.position.y - ctrl.target.y) / Math.max(dist, 1e-6))));
      ctrl.maxPolarAngle = polar <= limit + 1e-3 ? limit : Math.PI;
      ctrl.rotateSpeed = rotateSpeedFor(dist);
      if (move.lengthSq() > 0) ctrl.update();
    }
    prevPos.current.copy(camera.position);
  });
  return null;
}
