import { useEffect, useMemo, useRef, useState } from "react";
import { useVanShape } from "./windowModel";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { GizmoHelper, GizmoViewport, Grid, Html, Line, OrbitControls, OrthographicCamera, PerformanceMonitor, PerspectiveCamera, TransformControls } from "@react-three/drei";
import { BackSide, Box3, MOUSE, NeutralToneMapping, Plane, Raycaster, Vector2, Vector3, type Group } from "three";
import { SCENE_ROOT_ROTATION, SCENE_SCALE, snap, DEG2RAD, RAD2DEG, roundTo } from "../core/units";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { VehicleView } from "./VehicleView";
import { NodesView } from "./NodesView";
import { ModeAnimator } from "./ModeAnimator";
import { cadToThree, objectRegistry, sceneRootRef, useRegistryVersion, worldToCad } from "./registry";
import { findNode } from "../core/project";
import { formatMm } from "../core/units";
import { SketchLayer } from "./SketchLayer";
import { FastenerPlacer } from "./FastenerPlacer";
import { MmGrid } from "./MmGrid";
import { FastenerBar, PhotoBar, SketchPalette, VehicleControls } from "../ui/ViewportOverlays";
import { Scenery } from "./scenery/Scenery";
import { projectMode } from "../core/modes";
import { vanDims } from "./VanModel";
import { tr } from "../core/i18n";
import { HdriEnvironment } from "./render/environment";
import { photoListeners, texturesFor, tileOf } from "./materialLook";
import { Effects } from "./render/Effects";
import { useRenderInfo } from "./render/quality";
import { PhotoRenderer } from "./render/PhotoRenderer";
import { SoftShadows } from "@react-three/drei";

/**
 * Studio ohne Natur-Szenerie: heller Himmelsverlauf und Boden mit sichtbarem Horizont,
 * damit man bei offenen Türen von innen nach draußen schauen kann (statt in eine graue Fläche).
 */
function StudioSky({ dark, groundY }: { dark: boolean; groundY: number }) {
  const uniforms = useMemo(
    () => ({
      uTop: { value: new Vector3() },
      uHorizon: { value: new Vector3() },
    }),
    [],
  );
  const hex = (c: string) => new Vector3(parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255);
  uniforms.uTop.value.copy(hex(dark ? "#0e1117" : "#a9c4e2"));
  // Studio floor: light concrete at real scale (2 m per texture tile on a 280 m disc)
  const ground = useMemo(() => {
    const t = texturesFor("concrete", "#b9bbb8");
    if (!t) return null;
    const out = { map: t.map.clone(), normal: t.normal.clone(), roughness: t.roughness.clone() };
    const rep = (280 * 1000) / tileOf("concrete")[0];
    for (const x of Object.values(out)) x.repeat.set(rep, rep);
    return out;
  }, []);
  // the clones share the canvases; refresh them when the photographed scan has been painted in
  useEffect(() => {
    if (!ground) return;
    const fn = () => Object.values(ground).forEach((t) => (t.needsUpdate = true));
    photoListeners.add(fn);
    return () => void photoListeners.delete(fn);
  }, [ground]);
  uniforms.uHorizon.value.copy(hex(dark ? "#262b33" : "#eef2f5"));
  return (
    <group>
      <mesh renderOrder={-10} raycast={() => {}}>
        <sphereGeometry args={[150, 32, 16]} />
        <shaderMaterial
          side={BackSide}
          depthWrite={false}
          uniforms={uniforms}
          vertexShader={"varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"}
          fragmentShader={"uniform vec3 uTop; uniform vec3 uHorizon; varying vec3 vDir; void main() { float h = clamp(vDir.y, 0.0, 1.0); gl_FragColor = vec4(mix(uHorizon, uTop, pow(h, 0.6)), 1.0); }"}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, groundY - 0.002, 0]} receiveShadow raycast={() => {}}>
        <circleGeometry args={[140, 64]} />
        <meshStandardMaterial color={dark ? "#3a3f46" : "#ffffff"} map={ground?.map ?? null} normalMap={ground?.normal ?? null} roughnessMap={ground?.roughness ?? null} roughness={0.95} />
      </mesh>
    </group>
  );
}

/** Kamera-Voreinstellungen in Fahrzeugkoordinaten (mm): Ziel = Laderaummitte */
function viewTarget(L: number, H: number) {
  return cadToThree({ x: 0, y: L / 2 + 300, z: H / 2 });
}

function CameraRig({ L, H, sill }: { L: number; H: number; sill: number }) {
  const view = useStore((s) => s.ui.view);
  const nonce = useStore((s) => s.ui.viewNonce);
  const focusNonce = useStore((s) => s.ui.focusNonce);
  const { camera, controls } = useThree();
  useEffect(() => {
    const ctrl = controls as unknown as { target: Vector3; update: () => void } | null;
    const t = viewTarget(L, H);
    const d = 5.5;
    const pos: Record<string, Vector3> = {
      persp: new Vector3(t.x + 3.2, t.y + 2.4, t.z + 3.6),
      top: new Vector3(t.x, t.y + d, t.z + 0.0001),
      left: new Vector3(t.x - d, t.y, t.z),
      right: new Vector3(t.x + d, t.y, t.z),
      front: new Vector3(t.x, t.y, t.z - d),
      rear: new Vector3(t.x, t.y, t.z + d),
      eye: cadToThree({ x: 0, y: -350, z: 1050 }),
      // Außen in Stehhöhe (ca. 1,65 m über Boden), schräg von hinten rechts – wie ein Foto vom Stellplatz
      outside: cadToThree({ x: 4300, y: -2600, z: 1650 - sill }),
    };
    let target = t;
    if (view === "eye") target = cadToThree({ x: 0, y: L, z: 800 });
    if (view === "outside") target = cadToThree({ x: 0, y: L * 0.55, z: 520 - sill * 0.3 });
    camera.position.copy(pos[view]!);
    camera.up.set(0, 1, 0);
    if ("zoom" in camera && (camera as { isOrthographicCamera?: boolean }).isOrthographicCamera) {
      (camera as unknown as { zoom: number; updateProjectionMatrix: () => void }).zoom = 180;
      (camera as unknown as { updateProjectionMatrix: () => void }).updateProjectionMatrix();
    }
    camera.lookAt(target);
    if (ctrl) {
      ctrl.target.copy(target);
      ctrl.update();
    }
  }, [view, nonce, camera, controls, L, H, sill]);
  // Fokus auf Auswahl
  useEffect(() => {
    if (!focusNonce) return;
    const sel = useStore.getState().selection;
    const ctrl = controls as unknown as { target: Vector3; update: () => void } | null;
    const box = new Box3();
    for (const id of sel) {
      const o = objectRegistry.get(id);
      if (o) box.expandByObject(o);
    }
    if (box.isEmpty() || !ctrl) return;
    const c = box.getCenter(new Vector3());
    const size = box.getSize(new Vector3()).length();
    const dir = new Vector3().subVectors(camera.position, ctrl.target).normalize();
    camera.position.copy(c.clone().add(dir.multiplyScalar(Math.max(0.8, size * 2.2))));
    ctrl.target.copy(c);
    ctrl.update();
  }, [focusNonce, camera, controls]);
  return null;
}

/** Tastatur-Kamerasteuerung: W/S vor/zurück, A/D seitlich, Q/E runter/hoch, Shift = schneller. */
const flyKeys = new Set<string>();
function isTypingTarget(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}
export /**
 * Mausrad-Zoom in der Perspektive: zum Mauszeiger hin, mit Mindestschritt statt asymptotischer Annäherung.
 * Nah am Drehpunkt wandert der Drehpunkt mit (man "fliegt" weiter hinein); rauszoomen ist aus der Nähe genauso zügig.
 */
function WheelZoom() {
  const { camera, gl, controls } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    const ray = new Raycaster();
    const ndc = new Vector2();
    const onWheel = (e: WheelEvent) => {
      const ctrl = controls as unknown as { target: Vector3; update: () => void } | null;
      if (!ctrl) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const dir = ray.ray.direction;
      const d = camera.position.distanceTo(ctrl.target);
      // Trackpads liefern viele kleine Schritte, Mausräder wenige große
      const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const notches = Math.max(-3, Math.min(3, px / 100));
      if (notches === 0) return;
      const zoomIn = notches < 0;
      const k = Math.abs(notches);
      // Schrittweite in Szeneneinheiten (Meter): Anteil der Entfernung + Mindestschritt 1,5 cm rein, 5 cm raus
      const step = (zoomIn ? d * 0.15 + 0.015 : d * 0.25 + 0.05) * k;
      const move = dir.clone().multiplyScalar(zoomIn ? step : -step);
      camera.position.add(move);
      // Drehpunkt: beim Hineinzoomen leicht zum Zeiger mitziehen, ganz nah komplett mitnehmen (Durchfliegen)
      const follow = Math.min(1, step / Math.max(d, 1e-6));
      ctrl.target.add(move.multiplyScalar(zoomIn ? follow * 0.6 + (follow >= 1 ? 0.4 : 0) : follow >= 1 ? 1 : 0.15));
      ctrl.update();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [camera, gl, controls]);
  return null;
}

function FlyControls() {
  const { camera, controls } = useThree();
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector(".modal-back")) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "q", "e"].includes(k)) {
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
  useFrame((_, dt) => {
    if (flyKeys.size === 0 || (flyKeys.size === 1 && flyKeys.has("shift"))) return;
    const ctrl = controls as unknown as { target: Vector3; update: () => void } | null;
    const fwd = new Vector3();
    camera.getWorldDirection(fwd);
    const ortho = (camera as { isOrthographicCamera?: boolean }).isOrthographicCamera;
    const up = new Vector3(0, 1, 0);
    // Vorwärts in der Bodenebene (Perspektive); in Draufsicht/Ortho: "W" = Bildschirm-oben
    let forward = fwd.clone().setY(0);
    if (ortho || forward.lengthSq() < 1e-6) forward = camera.up.clone().applyQuaternion(camera.quaternion);
    if (ortho && Math.abs(forward.y) > 0.9 && Math.abs(fwd.y) < 0.1) forward = up.clone();
    forward.normalize();
    const right = new Vector3().crossVectors(fwd, camera.up).normalize();
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    const speed = (flyKeys.has("shift") ? 4 : 1.4) * Math.min(dt, 0.05); // m/s
    const move = new Vector3();
    if (flyKeys.has("w")) move.add(forward);
    if (flyKeys.has("s")) move.sub(forward);
    if (flyKeys.has("d")) move.add(right);
    if (flyKeys.has("a")) move.sub(right);
    if (flyKeys.has("e")) move.add(up);
    if (flyKeys.has("q")) move.sub(up);
    if (move.lengthSq() === 0) return;
    move.normalize().multiplyScalar(ortho ? speed * (180 / Math.max(1, (camera as unknown as { zoom: number }).zoom)) : speed);
    camera.position.add(move);
    if (ctrl) {
      ctrl.target.add(move);
      ctrl.update();
    }
  });
  return null;
}

/** Nur Entwicklungsserver: Kamera für automatisierte Bildschirmfotos erreichbar machen. */
function DevHook() {
  const { camera, controls, gl, scene } = useThree();
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __vfInfo?: () => unknown }).__vfInfo = () => {
      let tris = 0;
      let meshes = 0;
      let shadowTris = 0;
      scene.traverseVisible((o) => {
        const g = (o as unknown as { geometry?: { index: { count: number } | null; attributes: { position?: { count: number } } } }).geometry;
        if (!g || !(o as unknown as { isMesh?: boolean }).isMesh) return;
        const inst = (o as unknown as { count?: number }).count ?? 1;
        const t = ((g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3) * inst;
        tris += t;
        meshes++;
        if (o.castShadow) shadowTris += t;
      });
      return { tris: Math.round(tris), meshes, shadowTris: Math.round(shadowTris), ...gl.info.render, geometries: gl.info.memory.geometries };
    };
    (window as unknown as { __vfScene?: unknown }).__vfScene = scene;
    (window as unknown as { __vfCam?: (p: number[], t: number[]) => void }).__vfCam = (p, t) => {
      const ctrl = controls as unknown as { target: Vector3; update: () => void } | null;
      camera.position.set(p[0]!, p[1]!, p[2]!);
      ctrl?.target.set(t[0]!, t[1]!, t[2]!);
      ctrl?.update();
    };
  }, [camera, controls, gl, scene]);
  return null;
}

function Animator() {
  const step = useStore((s) => s.stepAnimations);
  useFrame(() => step(performance.now()));
  return null;
}

/** Globale Schnittebene (wirkt auf alle Materialien, auch Fahrzeug) */
function SectionPlane() {
  const section = useStore((s) => s.ui.section);
  const { gl } = useThree();
  useEffect(() => {
    if (!section.enabled) {
      gl.clippingPlanes = [];
      return;
    }
    // CAD-Achse -> Three-Normal; behalten wird die Seite "kleiner als value" (bzw. größer bei flip)
    const n = section.axis === "x" ? new Vector3(-1, 0, 0) : section.axis === "y" ? new Vector3(0, 0, 1) : new Vector3(0, -1, 0);
    const p = cadToThree({ x: section.axis === "x" ? section.value : 0, y: section.axis === "y" ? section.value : 0, z: section.axis === "z" ? section.value : 0 });
    if (section.flip) n.negate();
    gl.clippingPlanes = [new Plane().setFromNormalAndCoplanarPoint(n, p)];
    return () => {
      gl.clippingPlanes = [];
    };
  }, [section, gl]);
  return null;
}

function SelectionGizmo() {
  const selection = useStore((s) => s.selection);
  const project = useStore((s) => s.project);
  const mode = useStore((s) => s.ui.transformMode);
  const measure = useStore((s) => s.ui.measureMode);
  const sketching = useStore((s) => s.ui.sketchTool !== null);
  useRegistryVersion((s) => s.v);
  const primary = selection.length === 1 ? selection[0]! : null;
  const node = primary ? findNode(project, primary) : undefined;
  // Gelenk-Unterbaugruppen werden über ihr Gelenk bewegt, nicht frei verschoben
  if (!node || node.locked || measure || sketching) return null;
  // Verschieben geschieht mit der rechten Maustaste direkt am Möbel; die linke Maustaste soll nichts
  // verschieben, daher kein Verschiebe-Gizmo (nur der Dreh-Gizmo im Modus „Drehen“, T).
  if (mode === "translate") return null;
  if (node.type === "group" && node.joint) return null;
  const parentHasJoint = node.parentId ? project.nodes.some((n) => n.id === node.parentId && n.type === "group" && !!n.joint) : false;
  if (node.parentId && node.parentId.length > 0 && parentHasJoint) return null;
  const obj = objectRegistry.get(node.id);
  if (!obj) return null;
  const s = project.settings;
  return (
    <TransformControls
      object={obj}
      mode={mode}
      space="local"
      size={1.15}
      {...(s.snapEnabled ? { translationSnap: s.gridMm, rotationSnap: s.rotationSnapDeg * DEG2RAD } : {})}
      showX={useStore.getState().ui.expert}
      showY={useStore.getState().ui.expert}
      onMouseUp={() => {
        const st = useStore.getState();
        const n = findNode(st.project, node.id);
        if (!n) return;
        const grid = st.project.settings.snapEnabled ? st.project.settings.gridMm : 0;
        const pos = { x: roundTo(snap(obj.position.x, grid), 4), y: roundTo(snap(obj.position.y, grid), 4), z: roundTo(snap(obj.position.z, grid), 4) };
        const rot = { x: roundTo(obj.rotation.x * RAD2DEG, 4), y: roundTo(obj.rotation.y * RAD2DEG, 4), z: roundTo(obj.rotation.z * RAD2DEG, 4) };
        st.commit(tr("Drehen"), (d) => {
          const dn = findNode(d, node.id);
          if (dn) dn.transform = { position: pos, rotation: rot };
        });
      }}
    />
  );
}

function MeasureOverlay() {
  const pts = useStore((s) => s.ui.measurePoints);
  const active = useStore((s) => s.ui.measureMode);
  if (!active || pts.length === 0) return null;
  const a = pts[0]!;
  const b = pts[1];
  return (
    <group>
      <mesh position={[a.x, a.y, a.z]}>
        <sphereGeometry args={[8, 12, 12]} />
        <meshBasicMaterial color="#ffd166" depthTest={false} />
      </mesh>
      {b && (
        <>
          <mesh position={[b.x, b.y, b.z]}>
            <sphereGeometry args={[8, 12, 12]} />
            <meshBasicMaterial color="#ffd166" depthTest={false} />
          </mesh>
          <Line points={[[a.x, a.y, a.z], [b.x, b.y, b.z]]} color="#ffd166" lineWidth={2} depthTest={false} />
          <Html position={[(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="scene-label measure">
              {formatMm(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z))}
              <br />
              <small>
                ΔX {formatMm(b.x - a.x)} · ΔY {formatMm(b.y - a.y)} · ΔZ {formatMm(b.z - a.z)}
              </small>
            </div>
          </Html>
        </>
      )}
    </group>
  );
}

/** Ablage per Drag & Drop aus der Bibliothek: Strahl gegen den fertigen Boden */
export const dropRef: { toCad: ((clientX: number, clientY: number) => { x: number; y: number; z: number } | null) | null } = { toCad: null };

function DropBridge({ floorZ }: { floorZ: number }) {
  const { camera, gl } = useThree();
  useEffect(() => {
    // Hilfsfunktion für automatisierte Oberflächentests: Bildschirmposition eines Knotens (Mitte des Hüllquaders)
    (window as unknown as { __vanforgeScreenOf?: (id: string) => { x: number; y: number } | null }).__vanforgeScreenOf = (id) => {
      const o = objectRegistry.get(id);
      if (!o) return null;
      const c = new Box3().setFromObject(o).getCenter(new Vector3()).project(camera);
      const r = gl.domElement.getBoundingClientRect();
      return { x: r.left + ((c.x + 1) / 2) * r.width, y: r.top + ((1 - c.y) / 2) * r.height };
    };
    (window as unknown as { __vanforgeNodes?: () => { id: string; name: string }[] }).__vanforgeNodes = () => useStore.getState().project.nodes.map((n) => ({ id: n.id, name: n.name }));
    dropRef.toCad = (cx, cy) => {
      const rect = gl.domElement.getBoundingClientRect();
      const ndc = new Vector2(((cx - rect.left) / rect.width) * 2 - 1, -((cy - rect.top) / rect.height) * 2 + 1);
      const rc = new Raycaster();
      rc.setFromCamera(ndc, camera);
      const plane = new Plane(new Vector3(0, 1, 0), -floorZ * SCENE_SCALE);
      const hit = rc.ray.intersectPlane(plane, new Vector3());
      return hit ? worldToCad(hit) : null;
    };
    return () => {
      dropRef.toCad = null;
    };
  }, [camera, gl, floorZ]);
  return null;
}

export function Viewport() {
  const { geometry, measurements, geometryError } = useVehicle();
  const view = useStore((s) => s.ui.view);
  const theme = useStore((s) => s.ui.theme);
  const sketching = useStore((s) => s.ui.sketchTool !== null);
  const rootRef = useRef<Group>(null);
  useEffect(() => {
    sceneRootRef.current = rootRef.current;
  });
  const L = geometry?.dims.L ?? 2167;
  const H = geometry?.dims.H ?? 1200;
  const ortho = view === "top" || view === "left" || view === "right" || view === "front" || view === "rear";
  const sill = measurements.get("door.rearSillHeight")?.value ?? 560;
  const bg = theme === "dark" ? "#1b1e23" : "#e4e7eb";
  const floorZ = geometry?.usable.finishedFloorZ ?? 0;
  const groundY = useMemo(() => -sill * SCENE_SCALE, [sill]);
  const sceneryPref = useStore((s) => s.ui.scenery);
  const sectionOn = useStore((s) => s.ui.section.enabled);
  const night = useStore((s) => projectMode(s.project) === "night");
  // Szenerie nur in Perspektive/Augenhöhe; die globale Schnittebene würde sonst auch Himmel und Gelände schneiden
  const scenery = sceneryPref && !ortho && !sectionOn;
  const van = useMemo(() => vanDims(measurements), [measurements]);
  useEffect(() => useVanShape.getState().set(van), [van]);
  const sceneCenter = useMemo(() => cadToThree({ x: 0, y: van ? (van.y0 + van.y1) / 2 : L / 2, z: -sill }), [van, L, sill]);
  const interiorLight = useMemo(() => cadToThree({ x: 0, y: L * 0.45, z: H - 120 }), [L, H]);
  // Bildschärfe automatisch anpassen, falls die Grafikkarte nicht hinterherkommt (Planung bleibt flüssig)
  const [maxDpr, setMaxDpr] = useState(1.75);
  // Software-Rendering (keine Grafikkarte): reduzierte Auflösung, damit Bedienung und Planung flüssig bleiben
  const [software, setSoftware] = useState(false);
  const qualityPref = useStore((s) => s.ui.renderQuality);
  const photo = useStore((s) => s.ui.photoRender);
  const high = qualityPref === "high" || (qualityPref === "auto" && !software);
  useEffect(() => useRenderInfo.setState({ high, software }), [high, software]);
  return (
    <div className="viewport" data-testid="viewport" onContextMenu={(e) => e.preventDefault()}>
      {geometryError && <div className="viewport-error">{tr("Fahrzeuggeometrie konnte nicht erzeugt werden: {0}", geometryError)}</div>}
      <Canvas
        shadows
        dpr={software ? 0.6 : [1, maxDpr]}
        gl={{ localClippingEnabled: true, antialias: true, preserveDrawingBuffer: true, toneMapping: NeutralToneMapping }}
        onCreated={({ gl }) => {
          // Software-Rendering (keine Grafikkarte): Szenerie standardmäßig aus, damit die Planung flüssig bleibt
          try {
            const ctx = gl.getContext();
            const ext = ctx.getExtension("WEBGL_debug_renderer_info");
            const name = ext ? String(ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
            // ?hq (nur Entwicklungsserver): volle Qualität für Bildschirmfotos
            const hq = import.meta.env.DEV && new URLSearchParams(globalThis.location?.search).has("hq");
            if (!hq && /swiftshader|llvmpipe|software|basic render/i.test(name)) {
              setSoftware(true);
              if (globalThis.localStorage?.getItem("vanforge.scenery") === null) useStore.setState((s) => ({ ui: { ...s.ui, scenery: false } }));
            }
          } catch {
            /* ohne Erweiterung: Standard beibehalten */
          }
        }}
        onPointerMissed={(e) => {
          if (e.button === 0 && !useStore.getState().ui.measureMode && !useStore.getState().ui.fastenerTool) useStore.getState().select([]);
        }}
      >
        <color attach="background" args={[bg]} />
        {ortho ? <OrthographicCamera makeDefault near={-100} far={100} zoom={180} /> : <PerspectiveCamera makeDefault fov={45} near={0.01} far={scenery ? 5000 : 200} />}
        <OrbitControls makeDefault enableDamping dampingFactor={0.12} enableZoom={ortho} mouseButtons={sketching ? { LEFT: -1 as unknown as MOUSE, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.ROTATE } : undefined} />
        <CameraRig L={L} H={H} sill={sill} />
        <FlyControls />
        {!ortho && <WheelZoom />}
        <Animator />
        <ModeAnimator />
        <DevHook />
        {high && !photo && <Effects interior={view === "eye"} night={night} />}
        {high && <SoftShadows size={18} samples={10} focus={0.6} />}
        {photo && <PhotoRenderer />}
        {!software && <PerformanceMonitor onDecline={() => setMaxDpr(1)} onIncline={() => setMaxDpr(1.75)} flipflops={3} onFallback={() => setMaxDpr(1)} />}
        <SectionPlane />
        <DropBridge floorZ={floorZ} />
        {scenery ? (
          <Scenery center={sceneCenter} night={night} interior={interiorLight} />
        ) : (
          <>
            {/* Studio: real outdoor HDRI for reflections and sky light, one sun for crisp but soft shadows */}
            <HdriEnvironment name={theme === "dark" ? "night" : "sky"} intensity={theme === "dark" ? 0.35 : 0.9} rotationY={0.6} />
            <hemisphereLight args={["#ffffff", "#b9b2a6", theme === "dark" ? 0.12 : 0.18]} />
            <directionalLight
              position={[3.2, 6, 2.2]}
              intensity={theme === "dark" ? 0.5 : 1.6}
              color="#fff4e6"
              castShadow
              shadow-mapSize={[2048, 2048]}
              shadow-camera-left={-4}
              shadow-camera-right={4}
              shadow-camera-top={4}
              shadow-camera-bottom={-4}
              shadow-bias={-0.0002}
              shadow-normalBias={0.02}
            />
            <StudioSky dark={theme === "dark"} groundY={groundY} />
            <Grid position={[0, groundY, 0]} args={[20, 20]} cellSize={0.1} sectionSize={1} cellColor={theme === "dark" ? "#2a2f37" : "#d3d7dc"} sectionColor={theme === "dark" ? "#3d4552" : "#b4bac2"} fadeDistance={18} infiniteGrid />
          </>
        )}
        <group ref={rootRef} rotation={SCENE_ROOT_ROTATION} scale={SCENE_SCALE}>
          {geometry && <VehicleView geometry={geometry} measurements={measurements} night={night && scenery} />}
          <MmGrid />
          <NodesView />
          <MeasureOverlay />
          <SketchLayer />
          <FastenerPlacer />
        </group>
        <SelectionGizmo />
        <GizmoHelper alignment="bottom-right" margin={[70, 70]} renderPriority={(high && !photo) || photo ? 2 : 1}>
          <GizmoViewport axisColors={["#d9534f", "#3aa76d", "#2f6fe0"]} labels={["X", "Z", "−Y"]} labelColor="#fff" />
        </GizmoHelper>
      </Canvas>
      <SketchPalette />
      <FastenerBar />
      {photo ? <PhotoBar /> : <VehicleControls />}
      <div className="axis-legend">
        {tr("X → rechts (Schiebetür) · Y → vorne · Z → oben · Ursprung: Bodenblech an hinterer Ladekante, Fahrzeugmitte")}
      </div>
    </div>
  );
}
