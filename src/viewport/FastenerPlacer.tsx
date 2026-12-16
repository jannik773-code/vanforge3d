import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { DoubleSide, Matrix4, Quaternion, Raycaster, Vector2, Vector3, type Intersection, type Material, type Mesh, type Object3D } from "three";
import { findFastener } from "../core/fasteners";
import { fastenerTransformAt } from "../core/project";
import { DEG2RAD } from "../core/units";
import type { Vec3 } from "../core/model";
import { useStore } from "../state/store";
import { actions } from "../ui/actions";
import { FastenerModel } from "./fastenerModel";
import { sceneRootRef } from "./registry";
import { tr } from "../core/i18n";

/** Treffer beim Setzen: Punkt und Flächennormale (Fahrzeugkoordinaten), Trägerknoten (null = Karosserie) */
export interface SurfaceHit {
  at: Vec3;
  normal: Vec3;
  parentId: string | null;
  label: string;
}

/** Bildschirmpunkt → Fläche (für Drag & Drop aus der Bibliothek und das Setzwerkzeug) */
export const surfacePick: { at: ((clientX: number, clientY: number) => SurfaceHit | null) | null } = { at: null };

function materialsOf(o: Object3D): Material[] {
  const m = (o as Mesh).material;
  return Array.isArray(m) ? m : m ? [m] : [];
}

/** Nur sichtbare, deckende Flächen zählen (keine unsichtbaren Klickflächen, kein fast durchsichtiges Außenblech). */
function usable(o: Object3D): boolean {
  if (!(o as Mesh).isMesh) return false;
  if (o.userData.fastener) return false;
  for (let cur: Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) return false;
  // Realistischer Laderaum sichtbar: die unsichtbaren Planungsflächen stehen für Wand/Boden/Dach
  if (o.userData.surfaceProxy) return true;
  const mats = materialsOf(o);
  if (mats.length === 0) return false;
  return mats.some((m) => m.visible && m.colorWrite !== false && !(m.transparent && m.opacity < 0.3));
}

function ownerNode(o: Object3D, ids: Set<string>): string | null {
  for (let cur: Object3D | null = o; cur; cur = cur.parent) {
    if (typeof cur.userData.nodeId === "string" && ids.has(cur.userData.nodeId)) return cur.userData.nodeId;
    if (cur.name && ids.has(cur.name)) return cur.name;
  }
  return null;
}

export function FastenerPlacer() {
  const { camera, gl } = useThree();
  const tool = useStore((s) => s.ui.fastenerTool);
  const spec = findFastener(tool ?? undefined);
  const [hover, setHover] = useState<SurfaceHit | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const rc = new Raycaster();
    const pick = (cx: number, cy: number): SurfaceHit | null => {
      const root = sceneRootRef.current;
      if (!root) return null;
      const rect = gl.domElement.getBoundingClientRect();
      rc.setFromCamera(new Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1), camera);
      const hits: Intersection[] = rc.intersectObject(root, true);
      const ids = new Set(useStore.getState().project.nodes.map((n) => n.id));
      const inv = new Matrix4().copy(root.matrixWorld).invert();
      for (const h of hits) {
        if (!h.face || !usable(h.object)) continue;
        const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
        // Doppelseitige Flächen: Normale zeigt immer zur Kamera
        if (n.dot(rc.ray.direction) > 0) n.negate();
        const p = h.point.clone().applyMatrix4(inv);
        const nc = n.transformDirection(inv);
        const owner = ownerNode(h.object, ids);
        const node = owner ? useStore.getState().project.nodes.find((x) => x.id === owner) : undefined;
        const r = (v: number) => Math.round(v * 10) / 10;
        return {
          at: { x: r(p.x), y: r(p.y), z: r(p.z) },
          normal: { x: nc.x, y: nc.y, z: nc.z },
          parentId: owner,
          label: node ? node.name : String(h.object.userData.label ?? tr("Karosserie")),
        };
      }
      return null;
    };
    surfacePick.at = pick;
    return () => {
      surfacePick.at = null;
    };
  }, [camera, gl]);

  useEffect(() => {
    if (!tool) {
      setHover(null);
      return;
    }
    const el = gl.domElement;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      const { clientX, clientY } = e;
      raf = requestAnimationFrame(() => setHover(surfacePick.at?.(clientX, clientY) ?? null));
    };
    const onDown = (e: PointerEvent) => {
      if (e.button === 0) down.current = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const d = down.current;
      down.current = null;
      if (e.button !== 0 || !d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      const id = useStore.getState().ui.fastenerTool;
      const hit = surfacePick.at?.(e.clientX, e.clientY);
      if (id && hit) actions.placeFastener(id, hit);
    };
    const onLeave = () => setHover(null);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointerleave", onLeave);
    el.style.cursor = "crosshair";
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", onLeave);
      el.style.cursor = "";
    };
  }, [tool, gl]);

  const t = useMemo(() => (spec && hover ? fastenerTransformAt(spec, hover.at, hover.normal) : null), [spec, hover]);
  const ring = useMemo(() => {
    if (!hover) return null;
    // Markierungsring in der Fläche (bleibt auch aus der Entfernung sichtbar)
    const n = new Vector3(hover.normal.x, hover.normal.y, hover.normal.z).normalize();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), n);
    return { pos: [hover.at.x + n.x * 0.3, hover.at.y + n.y * 0.3, hover.at.z + n.z * 0.3] as [number, number, number], q: [q.x, q.y, q.z, q.w] as [number, number, number, number] };
  }, [hover]);
  if (!spec || !hover || !t || !ring) return null;
  const R = Math.max(10, spec.headD * 1.4);
  return (
    <group>
      <group position={[t.position.x, t.position.y, t.position.z]} rotation={[t.rotation.x * DEG2RAD, t.rotation.y * DEG2RAD, t.rotation.z * DEG2RAD, "XYZ"]}>
        <FastenerModel spec={spec} ghost />
      </group>
      <mesh position={ring.pos} quaternion={ring.q} raycast={() => {}} renderOrder={20}>
        <ringGeometry args={[R, R + Math.max(1.5, R * 0.12), 40]} />
        <meshBasicMaterial color="#2f7dff" side={DoubleSide} transparent opacity={0.9} depthTest={false} />
      </mesh>
    </group>
  );
}
