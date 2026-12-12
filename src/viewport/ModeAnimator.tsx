import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import type { Material, Object3D } from "three";
import type { Transform } from "../core/model";
import { DEG2RAD } from "../core/units";
import { useStore } from "../state/store";
import { modePlayback, type PlaybackItem } from "../state/modePlayback";
import { objectRegistry } from "./registry";

/** Hub beim Aus-/Einblenden (mm) */
const FADE_RISE = 80;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return a + d * t;
}

function setTransform(o: Object3D, t: Transform, dz = 0) {
  o.position.set(t.position.x, t.position.y, t.position.z + dz);
  o.rotation.set(t.rotation.x * DEG2RAD, t.rotation.y * DEG2RAD, t.rotation.z * DEG2RAD, "XYZ");
}

interface Orig {
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
}

function materialsOf(o: Object3D): Material[] {
  const out: Material[] = [];
  o.traverse((c) => {
    const m = (c as unknown as { material?: Material | Material[] }).material;
    if (Array.isArray(m)) out.push(...m);
    else if (m) out.push(m);
  });
  return out;
}

function setOpacity(o: Object3D, f: number) {
  for (const m of materialsOf(o)) {
    const ud = m.userData as { __vfOrig?: Orig };
    if (!ud.__vfOrig) ud.__vfOrig = { opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite };
    const orig = ud.__vfOrig;
    const wantTransparent = f < 0.999 || orig.transparent;
    if (m.transparent !== wantTransparent) {
      m.transparent = wantTransparent;
      m.needsUpdate = true;
    }
    m.opacity = orig.opacity * f;
    m.depthWrite = f < 0.999 ? false : orig.depthWrite;
  }
}

function restoreOpacity(o: Object3D) {
  for (const m of materialsOf(o)) {
    const ud = m.userData as { __vfOrig?: Orig };
    const orig = ud.__vfOrig;
    if (!orig) continue;
    m.opacity = orig.opacity;
    if (m.transparent !== orig.transparent) {
      m.transparent = orig.transparent;
      m.needsUpdate = true;
    }
    m.depthWrite = orig.depthWrite;
    delete ud.__vfOrig;
  }
}

/** Lage eines verschobenen Teils zum Zeitpunkt e (0..1), mit optionalem Hub über Hindernisse. */
function movePose(it: PlaybackItem, e: number): Transform {
  const a = it.from;
  const b = it.to;
  const rot = (t: number) => ({ x: lerpAngle(a.rotation.x, b.rotation.x, t), y: lerpAngle(a.rotation.y, b.rotation.y, t), z: lerpAngle(a.rotation.z, b.rotation.z, t) });
  const lift = it.lift ?? 0;
  if (lift <= 0) {
    return {
      position: { x: a.position.x + (b.position.x - a.position.x) * e, y: a.position.y + (b.position.y - a.position.y) * e, z: a.position.z + (b.position.z - a.position.z) * e },
      rotation: rot(e),
    };
  }
  // anheben → hinüber (mit Drehung) → absenken
  const top = Math.max(a.position.z, b.position.z) + lift;
  if (e < 1 / 3) {
    const k = e * 3;
    return { position: { x: a.position.x, y: a.position.y, z: a.position.z + (top - a.position.z) * k }, rotation: rot(0) };
  }
  if (e < 2 / 3) {
    const k = (e - 1 / 3) * 3;
    return { position: { x: a.position.x + (b.position.x - a.position.x) * k, y: a.position.y + (b.position.y - a.position.y) * k, z: top }, rotation: rot(k) };
  }
  const k = (e - 2 / 3) * 3;
  return { position: { x: b.position.x, y: b.position.y, z: top + (b.position.z - top) * k }, rotation: rot(1) };
}

function finish() {
  const pb = modePlayback.current;
  modePlayback.current = null;
  if (!pb) return;
  const { project } = useStore.getState();
  const mode = project.mode ?? "day";
  const byId = new Map(project.nodes.map((n) => [n.id, n]));
  for (const it of pb.items) {
    const o = objectRegistry.get(it.nodeId);
    const n = byId.get(it.nodeId);
    if (!o || !n) continue;
    restoreOpacity(o);
    setTransform(o, n.transform);
    o.visible = n.visible && (!n.modeOnly || n.modeOnly === mode);
  }
}

/** Spielt die Umbau-Animation ab (siehe state/modePlayback.ts). */
export function ModeAnimator() {
  useEffect(() => {
    modePlayback.finish = finish;
    return () => {
      finish();
      modePlayback.finish = null;
    };
  }, []);
  useFrame(() => {
    const pb = modePlayback.current;
    if (!pb) return;
    const t = performance.now() - pb.start;
    if (t >= pb.total) {
      finish();
      return;
    }
    for (const it of pb.items) {
      const o = objectRegistry.get(it.nodeId);
      if (!o) continue;
      const k = Math.min(1, Math.max(0, (t - it.start) / it.duration));
      const e = ease(k);
      if (it.kind === "move") {
        setTransform(o, movePose(it, e));
      } else if (it.kind === "out") {
        o.visible = k < 1;
        setTransform(o, it.to, FADE_RISE * e);
        setOpacity(o, 1 - e);
      } else if (it.kind === "in") {
        o.visible = k > 0;
        setTransform(o, it.to, FADE_RISE * (1 - e));
        setOpacity(o, e);
      }
    }
  });
  return null;
}
