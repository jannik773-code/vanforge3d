import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { BufferGeometry, CanvasTexture, EdgesGeometry, Float32BufferAttribute, Matrix4, Raycaster, Vector2, Vector3, type Camera, type Intersection, type Material, type Mesh, type Object3D } from "three";
import { axisLock, chooseSnap, closestOnSegment, distance, dominantAxis, formatLength, rulerSegments, type MeasureAxis, type MeasureLine, type SnapCandidate, type SnapKind } from "../core/measure";
import type { Vec3 } from "../core/model";
import { useStore } from "../state/store";
import { actions } from "../ui/actions";
import { MEASURE_TEXT } from "../ui/measureText";
import { sceneRootRef } from "./registry";

/** Feature edges of a geometry (crease angle 20°), cached per geometry; large meshes get none. */
const edgeCache = new WeakMap<BufferGeometry, Float32Array | null>();
const MAX_EDGE_SOURCE_VERTICES = 60000;

function featureEdges(geo: BufferGeometry): Float32Array | null {
  if (edgeCache.has(geo)) return edgeCache.get(geo)!;
  let out: Float32Array | null = null;
  const count = geo.getAttribute("position")?.count ?? 0;
  if (count > 0 && count <= MAX_EDGE_SOURCE_VERTICES) {
    const e = new EdgesGeometry(geo, 20);
    out = new Float32Array(e.getAttribute("position").array);
    e.dispose();
  }
  edgeCache.set(geo, out);
  return out;
}

function materialsOf(o: Object3D): Material[] {
  const m = (o as Mesh).material;
  return Array.isArray(m) ? m : m ? [m] : [];
}

/** Measurable surfaces: visible meshes, no helper lines or overlays, no nearly invisible body shell. */
function measurable(o: Object3D): boolean {
  const m = o as Mesh & { isLineSegments2?: boolean; isLine2?: boolean; isInstancedMesh?: boolean };
  if (!m.isMesh || m.isLineSegments2 || m.isLine2 || o.userData.measureOverlay) return false;
  for (let cur: Object3D | null = o; cur; cur = cur.parent) if (!cur.visible) return false;
  // Invisible planning solids stand in for walls/floor/roof when the realistic cargo interior is shown
  if (o.userData.surfaceProxy) return true;
  // Planning solids (walls, arches) count while faintly visible; anything else that is mostly see-through
  // (e.g. the exterior body at high transparency) lets the click pass to what is behind it
  const minOpacity = o.userData.vehicleSolid ? 0.15 : 0.5;
  const mats = materialsOf(o);
  return mats.some((mt) => mt.visible && mt.colorWrite !== false && !(mt.transparent && mt.opacity < minOpacity));
}

export interface MeasureHover {
  point: Vec3;
  kind: SnapKind;
  axis: MeasureAxis | null;
}

/** Projects a point in vehicle coordinates (mm) to canvas pixels. */
function toScreen(p: Vec3, root: Object3D, camera: Camera, rect: DOMRect, tmp: Vector3): { x: number; y: number } {
  tmp.set(p.x, p.y, p.z).applyMatrix4(root.matrixWorld).project(camera);
  return { x: ((tmp.x + 1) / 2) * rect.width, y: ((1 - tmp.y) / 2) * rect.height };
}

/**
 * Picks a measuring point under the cursor: the surface hit, snapped to corners, edge midpoints and edges
 * of the hit object and to the ends of existing lines (unless noSnap).
 */
function pickPoint(cx: number, cy: number, camera: Camera, dom: HTMLElement, noSnap: boolean): { point: Vec3; kind: SnapKind } | null {
  const root = sceneRootRef.current;
  if (!root) return null;
  const rect = dom.getBoundingClientRect();
  const rc = new Raycaster();
  rc.setFromCamera(new Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1), camera);
  const hits: Intersection[] = rc.intersectObject(root, true);
  const hit = hits.find((h) => measurable(h.object));
  if (!hit) return null;
  root.updateWorldMatrix(true, false);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const local = hit.point.clone().applyMatrix4(inv);
  const face: Vec3 = { x: local.x, y: local.y, z: local.z };
  if (noSnap) return { point: face, kind: "face" };

  const tmp = new Vector3();
  const cursor = { x: cx - rect.left, y: cy - rect.top };
  const px = (p: Vec3) => {
    const s = toScreen(p, root, camera, rect, tmp);
    return Math.hypot(s.x - cursor.x, s.y - cursor.y);
  };
  const candidates: SnapCandidate[] = [];
  const ui = useStore.getState().ui;
  for (const l of ui.measureLines) for (const p of [l.a, l.b]) candidates.push({ kind: "point", point: p, px: px(p) });
  if (ui.measureStart) candidates.push({ kind: "point", point: ui.measureStart, px: px(ui.measureStart) });

  const mesh = hit.object as Mesh & { isInstancedMesh?: boolean };
  const edges = mesh.geometry && !mesh.isInstancedMesh ? featureEdges(mesh.geometry) : null;
  if (edges) {
    // Mesh -> vehicle coordinates; compare in that space with the surface point
    const toCad = new Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const a = new Vector3();
    const b = new Vector3();
    const n = Math.min(edges.length / 6, 5000);
    for (let i = 0; i < n; i++) {
      a.fromArray(edges, i * 6).applyMatrix4(toCad);
      b.fromArray(edges, i * 6 + 3).applyMatrix4(toCad);
      const pa: Vec3 = { x: a.x, y: a.y, z: a.z };
      const pb: Vec3 = { x: b.x, y: b.y, z: b.z };
      // Skip edges far away from the hit (cheap pre-filter before projecting)
      const near = closestOnSegment(face, pa, pb);
      if (distance(near, face) > 400) continue;
      const mid: Vec3 = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, z: (pa.z + pb.z) / 2 };
      candidates.push({ kind: "vertex", point: pa, px: px(pa) }, { kind: "vertex", point: pb, px: px(pb) }, { kind: "midpoint", point: mid, px: px(mid) }, { kind: "edge", point: near, px: px(near) });
    }
  }
  const snap = chooseSnap(candidates);
  return snap ? { point: snap.point, kind: snap.kind } : { point: face, kind: "face" };
}

const round1 = (p: Vec3): Vec3 => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, z: Math.round(p.z * 10) / 10 });
const tup = (p: Vec3): [number, number, number] => [p.x, p.y, p.z];

const ORIGIN: Vec3[] = [{ x: 0, y: 0, z: 0 }];
const SNAP_COLOR: Record<SnapKind, string> = { vertex: "#16a34a", midpoint: "#0891b2", edge: "#ea580c", face: "#f5b400", point: "#7c3aed" };
const AXIS_COLOR: Record<MeasureAxis, string> = { x: "#d9534f", y: "#3aa76d", z: "#2f6fe0" };

let dotTexture: CanvasTexture | null = null;
/** Round sprite for the point markers (created once). */
function dotMap(): CanvasTexture {
  if (dotTexture) return dotTexture;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  dotTexture = new CanvasTexture(c);
  return dotTexture;
}

/** Point markers with a constant size in screen pixels, drawn on top of everything. */
function Dots({ points, color, size, renderOrder }: { points: Vec3[]; color: string; size: number; renderOrder: number }) {
  const geo = useMemo(() => new BufferGeometry().setAttribute("position", new Float32BufferAttribute(points.flatMap((p) => [p.x, p.y, p.z]), 3)), [points]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <points geometry={geo} renderOrder={renderOrder} raycast={() => null}>
      <pointsMaterial color={color} size={size} sizeAttenuation={false} map={dotMap()} alphaTest={0.5} depthTest={false} depthWrite={false} transparent />
    </points>
  );
}

/** One measuring line drawn like a folding rule: alternating yellow/white 10 cm links, label in the middle. */
function Ruler({ line, live = false, axis = null, onRemove }: { line: MeasureLine; live?: boolean; axis?: MeasureAxis | null; onRemove?: () => void }) {
  const { a, b } = line;
  const geo = useMemo(() => {
    const segs = rulerSegments(a, b, 100);
    const points: [number, number, number][] = [];
    const colors: [number, number, number][] = [];
    for (const [p, q, i] of segs) {
      const c: [number, number, number] = i % 2 === 0 ? [0.96, 0.71, 0] : [1, 1, 1];
      points.push(tup(p), tup(q));
      colors.push(c, c);
    }
    return { points, colors };
  }, [a, b]);
  const ends = useMemo(() => [a, b], [a, b]);
  const len = distance(a, b);
  const f = formatLength(len);
  const mid: [number, number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
  return (
    <group userData={{ measureOverlay: true }}>
      {/* Dark outline underneath so the rule stays readable on light surfaces. All overlays render in the
          transparent pass without depth test, so the see-through body drawn there cannot cover them. */}
      <Line points={[tup(a), tup(b)]} color="#3b3220" lineWidth={7} depthTest={false} depthWrite={false} transparent renderOrder={30} raycast={() => null} />
      {geo.points.length > 1 && <Line points={geo.points} vertexColors={geo.colors} segments lineWidth={4.5} depthTest={false} depthWrite={false} transparent renderOrder={31} raycast={() => null} />}
      <Dots points={ends} color="#3b3220" size={9} renderOrder={32} />
      {len > 0.5 && (
        <Html position={mid} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className={`scene-label measure ${live ? "live" : ""}`} data-testid={live ? "measure-live" : "measure-label"} style={axis ? { borderColor: AXIS_COLOR[axis] } : undefined}>
            <span className="ml-len">{f.mm}</span> <span className="ml-cm">({f.cm})</span>
            {onRemove && (
              <button className="ml-x" style={{ pointerEvents: "auto" }} title={MEASURE_TEXT.remove} onClick={onRemove} onPointerDown={(e) => e.stopPropagation()} data-testid="measure-remove">
                ×
              </button>
            )}
            <br />
            <small>{axis ? MEASURE_TEXT.axis[axis] : `ΔX ${Math.round(b.x - a.x)} · ΔY ${Math.round(b.y - a.y)} · ΔZ ${Math.round(b.z - a.z)} mm`}</small>
          </div>
        </Html>
      )}
    </group>
  );
}

/** Measuring tool ("Zollstock", key M): click start and end point; finished lines stay until removed. */
export function MeasureTool() {
  const { camera, gl } = useThree();
  const active = useStore((s) => s.ui.measureMode);
  const start = useStore((s) => s.ui.measureStart);
  const lines = useStore((s) => s.ui.measureLines);
  const [hover, setHover] = useState<MeasureHover | null>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!active) {
      setHover(null);
      return;
    }
    const el = gl.domElement;
    let raf = 0;
    let last: { x: number; y: number; shift: boolean; alt: boolean } | null = null;
    /** Resolves the cursor to a point, applying the axis lock (Shift) relative to the start point. */
    const resolve = (x: number, y: number, shift: boolean, alt: boolean): MeasureHover | null => {
      const p = pickPoint(x, y, camera, el, alt);
      const s = useStore.getState().ui.measureStart;
      if (!s) return p ? { ...p, point: round1(p.point), axis: null } : null;
      if (!p) return null;
      if (shift) {
        const axis = dominantAxis(s, p.point);
        return { point: round1(axisLock(s, p.point, axis)), kind: p.kind, axis };
      }
      return { ...p, point: round1(p.point), axis: null };
    };
    const refresh = () => {
      cancelAnimationFrame(raf);
      const l = last;
      raf = requestAnimationFrame(() => setHover(l ? resolve(l.x, l.y, l.shift, l.alt) : null));
    };
    const onMove = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY, shift: e.shiftKey, alt: e.altKey };
      refresh();
    };
    const onKey = (e: KeyboardEvent) => {
      if (!last || (e.key !== "Shift" && e.key !== "Alt")) return;
      last = { ...last, shift: e.shiftKey, alt: e.altKey };
      if (e.key === "Alt") e.preventDefault();
      refresh();
    };
    const onDown = (e: PointerEvent) => {
      down.current = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      const d = down.current;
      down.current = null;
      // A drag turns the camera; only a click places a point
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) return;
      if (e.button === 2) {
        useStore.getState().setUi({ measureStart: null });
        return;
      }
      if (e.button !== 0) return;
      const h = resolve(e.clientX, e.clientY, e.shiftKey, e.altKey);
      if (!h) return;
      const s = useStore.getState().ui.measureStart;
      if (!s) useStore.getState().setUi({ measureStart: h.point });
      else if (distance(s, h.point) > 0.5) actions.addMeasureLine(s, h.point);
    };
    const onLeave = () => {
      last = null;
      setHover(null);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointerleave", onLeave);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    el.style.cursor = "crosshair";
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      el.style.cursor = "";
    };
  }, [active, camera, gl]);

  const startDot = useMemo(() => (start ? [start] : []), [start]);
  const liveLine = useMemo<MeasureLine | null>(() => (active && start && hover ? { id: "live", a: start, b: hover.point } : null), [active, start, hover]);
  return (
    <group userData={{ measureOverlay: true }}>
      {lines.map((l) => (
        <Ruler key={l.id} line={l} {...(active ? { onRemove: () => actions.removeMeasureLine(l.id) } : {})} />
      ))}
      {liveLine && <Ruler line={liveLine} live axis={hover?.axis ?? null} />}
      {active && start && !liveLine && (
        <Dots points={startDot} color="#3b3220" size={9} renderOrder={32} />
      )}
      {active && hover && (
        <group position={tup(hover.point)}>
          <Dots points={ORIGIN} color={SNAP_COLOR[hover.kind]} size={hover.kind === "face" ? 9 : 14} renderOrder={33} />
          {hover.kind !== "face" && (
            <Html center zIndexRange={[21, 0]} style={{ pointerEvents: "none" }}>
              <div className="scene-label snap" style={{ borderColor: SNAP_COLOR[hover.kind], color: SNAP_COLOR[hover.kind] }} data-testid="measure-snap">
                {MEASURE_TEXT.snap[hover.kind]}
              </div>
            </Html>
          )}
        </group>
      )}
    </group>
  );
}
