import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { OrthographicCamera, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from "three";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { SCENE_SCALE, formatMm } from "../core/units";
import type { Vec3 } from "../core/model";
import {
  fromUV,
  parseTyped,
  planeNormal,
  pointAt,
  polylineLength,
  rectFromCorners,
  snapPoint,
  thinStroke,
  toUV,
  type SketchPlane,
  type SnapResult,
  type UV,
} from "../core/sketch";
import { actions } from "../ui/actions";
import { cadToThree, worldToCad } from "./registry";

/** Laufende (noch nicht übernommene) Zeichnung – kein Undo-Eintrag, bis sie fertig ist. */
interface Draft {
  points: UV[];
  stroke: UV[] | null;
  cursor: SnapResult | null;
  typed: string;
  shift: boolean;
}
export const useSketchDraft = create<Draft & { set: (p: Partial<Draft>) => void; reset: () => void }>((set) => ({
  points: [],
  stroke: null,
  cursor: null,
  typed: "",
  shift: false,
  set: (p) => set(p),
  reset: () => set({ points: [], stroke: null, cursor: null, typed: "" }),
}));

/** Tatsächliche Ebene: Lage aus dem nutzbaren Innenraum (fertiger Boden, Innenwand). */
export function useResolvedPlane(): SketchPlane {
  const plane = useStore((s) => s.ui.sketchPlane);
  const usable = useVehicle().geometry?.usable;
  return useMemo(() => {
    if (plane.kind === "floor") return { kind: "floor", offset: usable?.finishedFloorZ ?? 0 };
    if (plane.kind === "wallLeft") return { kind: "wallLeft", offset: -(usable?.clearWidthMax ?? 1630) / 2 };
    if (plane.kind === "wallRight") return { kind: "wallRight", offset: (usable?.clearWidthMax ?? 1630) / 2 };
    return plane;
  }, [plane, usable]);
}

const samePlane = (a: SketchPlane, b: SketchPlane) => a.kind === b.kind && Math.abs(a.offset - b.offset) < 1e-6;

function finish(plane: SketchPlane, kind: "line" | "free" | "rect", pts: UV[], closed: boolean) {
  const st = useStore.getState();
  if (pts.length < 2) return;
  actions.addSketch({ kind, plane, points: pts.map((q) => fromUV(plane, q)), closed, color: st.ui.sketchColor, visible: true });
}

/** Zeichen-Interaktion und Darstellung (im Szenen-Wurzelknoten, Fahrzeugkoordinaten). */
export function SketchLayer() {
  const tool = useStore((s) => s.ui.sketchTool);
  const sketches = useStore((s) => s.project.sketches);
  const settings = useStore((s) => s.project.settings);
  const color = useStore((s) => s.ui.sketchColor);
  const plane = useResolvedPlane();
  const draft = useSketchDraft();
  const { camera, gl, size } = useThree();

  // Ebenenwechsel/Werkzeugwechsel verwirft die laufende Zeichnung
  useEffect(() => useSketchDraft.getState().reset(), [tool, plane.kind, plane.offset]);

  useEffect(() => {
    if (!tool) return;
    const el = gl.domElement;
    const raycaster = new Raycaster();
    const p0 = cadToThree(fromUV(plane, { u: 0, v: 0 }));
    const n = planeNormal(plane);
    const nW = cadToThree({ x: n.x, y: n.y, z: n.z }).normalize();
    const worldPlane = new Plane().setFromNormalAndCoplanarPoint(nW, p0);
    const rawAt = (ev: PointerEvent): UV | null => {
      const r = el.getBoundingClientRect();
      raycaster.setFromCamera(new Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
      const hit = raycaster.ray.intersectPlane(worldPlane, new Vector3());
      return hit ? toUV(plane, worldToCad(hit)) : null;
    };
    // Fangradius ≈ 12 Pixel in mm
    const pxToMm = () => {
      if ((camera as OrthographicCamera).isOrthographicCamera) {
        const c = camera as OrthographicCamera;
        return (c.top - c.bottom) / c.zoom / size.height / SCENE_SCALE;
      }
      const c = camera as PerspectiveCamera;
      const d = camera.position.distanceTo(p0);
      return (2 * d * Math.tan(((c.fov ?? 45) * Math.PI) / 360)) / size.height / SCENE_SCALE;
    };
    const snapCandidates = (): UV[] => {
      const d = useSketchDraft.getState();
      const own = (useStore.getState().project.sketches ?? []).filter((s) => s.visible && samePlane(s.plane, plane)).flatMap((s) => s.points.map((p) => toUV(plane, p)));
      return [...own, ...d.points];
    };
    const snapped = (raw: UV, shift: boolean): SnapResult => {
      const d = useSketchDraft.getState();
      const grid = settings.snapEnabled ? settings.gridMm : 0;
      const start = tool === "line" ? d.points[d.points.length - 1] ?? null : null;
      return snapPoint(raw, start, { grid: shift ? 0 : grid, angleStep: shift || tool !== "line" ? 0 : 15, points: snapCandidates(), pointRadius: 12 * pxToMm() });
    };
    const onDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      const raw = rawAt(ev);
      if (!raw) return;
      const d = useSketchDraft.getState();
      if (tool === "free") {
        el.setPointerCapture(ev.pointerId);
        d.set({ stroke: [raw] });
        return;
      }
      const c = snapped(raw, ev.shiftKey);
      if (tool === "rect") {
        if (d.points.length === 0) d.set({ points: [c.p], typed: "" });
        else {
          const a = d.points[0]!;
          if (Math.abs(c.p.u - a.u) > 0.5 && Math.abs(c.p.v - a.v) > 0.5) finish(plane, "rect", rectFromCorners(a, c.p), true);
          d.reset();
        }
        return;
      }
      // Linie / Linienzug
      const pts = d.points;
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (first && pts.length >= 3 && Math.hypot(c.p.u - first.u, c.p.v - first.v) < 1e-6) {
        finish(plane, "line", pts, true);
        d.reset();
        return;
      }
      if (last && Math.hypot(c.p.u - last.u, c.p.v - last.v) < 1e-6) {
        // Doppelklick / Klick auf letzten Punkt beendet den Linienzug
        finish(plane, "line", pts, false);
        d.reset();
        return;
      }
      d.set({ points: [...pts, c.p], typed: "" });
    };
    const onMove = (ev: PointerEvent) => {
      const raw = rawAt(ev);
      if (!raw) return;
      const d = useSketchDraft.getState();
      if (tool === "free" && d.stroke) {
        d.set({ stroke: [...d.stroke, raw] });
        return;
      }
      d.set({ cursor: snapped(raw, ev.shiftKey), shift: ev.shiftKey });
    };
    const onUp = (ev: PointerEvent) => {
      const d = useSketchDraft.getState();
      if (tool === "free" && d.stroke) {
        if (el.hasPointerCapture(ev.pointerId)) el.releasePointerCapture(ev.pointerId);
        const pts = thinStroke(d.stroke, 4);
        if (pts.length >= 2) finish(plane, "free", pts, false);
        d.set({ stroke: null });
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const d = useSketchDraft.getState();
      const k = ev.key;
      const stop = () => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      };
      if (/^[0-9.,<;*x×-]$/i.test(k) && (k.toLowerCase() !== "x" || d.typed.length > 0)) {
        d.set({ typed: d.typed + k });
        stop();
      } else if (k === "Backspace" && d.typed) {
        d.set({ typed: d.typed.slice(0, -1) });
        stop();
      } else if (k === "Enter") {
        stop();
        applyTyped(plane, tool);
      } else if (k === "Escape") {
        stop();
        if (d.typed) d.set({ typed: "" });
        else if (tool === "line" && d.points.length >= 2) {
          finish(plane, "line", d.points, false);
          d.reset();
        } else if (d.points.length) d.reset();
        else useStore.getState().setUi({ sketchTool: null });
      }
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    window.addEventListener("keydown", onKey, true);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [tool, plane, camera, gl, size.height, settings.gridMm, settings.snapEnabled]);

  const visible = (sketches ?? []).filter((s) => s.visible);
  const last = draft.points[draft.points.length - 1];
  const preview = previewPoint(draft, tool);
  return (
    <group renderOrder={20}>
      {visible.map((s) => {
        const pts = s.closed ? [...s.points, s.points[0]!] : s.points;
        return (
          <group key={s.id}>
            <Line points={pts.map(tup)} color={s.color} lineWidth={2.5} depthTest={false} renderOrder={20} />
            {s.kind !== "free" &&
              segments(s.points, s.closed)
                .filter(([a, b]) => dist2(a, b) >= 40)
                .map(([a, b], i) => <SegLabel key={i} a={a} b={b} />)}
            {s.kind === "free" && s.points.length > 1 && (
              <Html position={tup(s.points[s.points.length - 1]!)} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
                <div className="scene-label sketch">{formatMm(Math.round(polylineLength(s.points, false)))}</div>
              </Html>
            )}
          </group>
        );
      })}
      {tool && draft.stroke && draft.stroke.length > 1 && <Line points={draft.stroke.map((q) => tup(fromUV(plane, q)))} color={color} lineWidth={2.5} depthTest={false} renderOrder={21} />}
      {tool && draft.points.length > 1 && <Line points={draft.points.map((q) => tup(fromUV(plane, q)))} color={color} lineWidth={2.5} depthTest={false} renderOrder={21} />}
      {tool === "line" && last && preview && (
        <>
          <Line points={[tup(fromUV(plane, last)), tup(fromUV(plane, preview))]} color={color} lineWidth={2} dashed dashSize={25} gapSize={15} depthTest={false} renderOrder={21} />
          <Html position={tup(fromUV(plane, preview))} zIndexRange={[25, 0]} style={{ pointerEvents: "none" }}>
            <div className="scene-label sketch live">
              {formatMm(Math.round(Math.hypot(preview.u - last.u, preview.v - last.v) * 10) / 10)} · {Math.round(angleOf(last, preview))}°
            </div>
          </Html>
        </>
      )}
      {tool === "rect" && last && preview && (
        <>
          <Line points={[...rectFromCorners(last, preview), last].map((q) => tup(fromUV(plane, q)))} color={color} lineWidth={2} dashed dashSize={25} gapSize={15} depthTest={false} renderOrder={21} />
          <Html position={tup(fromUV(plane, preview))} zIndexRange={[25, 0]} style={{ pointerEvents: "none" }}>
            <div className="scene-label sketch live">
              {formatMm(Math.abs(Math.round(preview.u - last.u)))} × {formatMm(Math.abs(Math.round(preview.v - last.v)))}
            </div>
          </Html>
        </>
      )}
      {tool && tool !== "free" && draft.cursor && (
        <mesh position={cadToLocal(fromUV(plane, draft.cursor.p))} renderOrder={22}>
          <sphereGeometry args={[draft.cursor.kind === "point" ? 22 : 12, 16, 12]} />
          <meshBasicMaterial color={draft.cursor.kind === "point" ? "#16a34a" : color} depthTest={false} transparent opacity={0.9} />
        </mesh>
      )}
    </group>
  );
}

/** Vorschaupunkt: eingetippte Länge hat Vorrang vor der Mausposition. */
function previewPoint(d: Draft, tool: string | null): UV | null {
  const last = d.points[d.points.length - 1];
  if (!d.cursor) return null;
  const typed = parseTyped(d.typed);
  if (tool === "line" && last && typed?.length !== undefined) return pointAt(last, typed.length, typed.angle ?? angleOf(last, d.cursor.p));
  if (tool === "rect" && last && typed?.w !== undefined && typed.h !== undefined) {
    const su = Math.sign(d.cursor.p.u - last.u) || 1;
    const sv = Math.sign(d.cursor.p.v - last.v) || 1;
    return { u: last.u + su * typed.w, v: last.v + sv * typed.h };
  }
  return d.cursor.p;
}

function applyTyped(plane: SketchPlane, tool: string | null) {
  const d = useSketchDraft.getState();
  const p = previewPoint(d, tool);
  const typed = parseTyped(d.typed);
  if (!p || !typed) {
    d.set({ typed: "" });
    return;
  }
  if (tool === "line" && d.points.length) d.set({ points: [...d.points, p], typed: "" });
  else if (tool === "rect" && d.points.length) {
    finish(plane, "rect", rectFromCorners(d.points[0]!, p), true);
    d.reset();
  } else d.set({ typed: "" });
}

function angleOf(a: UV, b: UV): number {
  let r = (Math.atan2(b.v - a.v, b.u - a.u) * 180) / Math.PI;
  if (r < 0) r += 360;
  return r;
}

const tup = (p: Vec3): [number, number, number] => [p.x, p.y, p.z];
const cadToLocal = (p: Vec3): [number, number, number] => [p.x, p.y, p.z];
const dist2 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function segments(pts: Vec3[], closed: boolean): [Vec3, Vec3][] {
  const out: [Vec3, Vec3][] = [];
  for (let i = 1; i < pts.length; i++) out.push([pts[i - 1]!, pts[i]!]);
  if (closed && pts.length > 2) out.push([pts[pts.length - 1]!, pts[0]!]);
  return out;
}

function SegLabel({ a, b }: { a: Vec3; b: Vec3 }) {
  const mid: [number, number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2];
  return (
    <Html position={mid} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
      <div className="scene-label sketch">{formatMm(Math.round(dist2(a, b) * 10) / 10)}</div>
    </Html>
  );
}
