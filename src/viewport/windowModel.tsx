import { useEffect, useMemo, useRef } from "react";
import { create } from "zustand";
import { useFrame } from "@react-three/fiber";
import { CylinderGeometry, DoubleSide, ExtrudeGeometry, type Group, Matrix4, type Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Path, Shape, Vector3 } from "three";
import type { PartNode } from "../core/model";
import { indexNodes, worldMatrix } from "../core/transforms";
import { useStore } from "../state/store";
import { sideX, slideDoorPanel, type VanDims } from "./vanShape";
import { sceneRootRef } from "./registry";

/**
 * Aufstellfenster (z. B. Reimo RW Style): realistisches Modell statt Quader, Ausschnitt durch
 * Karosserie, Dämmung und Verkleidung (Shader-Discard), aufstellbar per Fahrzeugleiste.
 */

/** Fahrzeugform für Bauteile, die an der Außenhaut sitzen (vom Viewport gesetzt). */
export const useVanShape = create<{ d: VanDims | null; set: (d: VanDims | null) => void }>((set) => ({ d: null, set: (d) => set({ d }) }));

// ---------------------------------------------------------------------------------------------
// Türbewegung (Fahrzeugkoordinaten, mm): von den Türen jedes Bild gesetzt; Fenster in Türen fahren mit
export const doorMotion = { slide: new Matrix4(), rearL: new Matrix4(), rearR: new Matrix4() };
export type DoorKey = keyof typeof doorMotion;

// ---------------------------------------------------------------------------------------------
// Fensterausschnitte: bis zu MAX Quader in Fahrzeugkoordinaten (mm), gemeinsam für alle Shader
const MAX = 8;
const FAR_MIN = new Vector3(1e9, 1e9, 1e9);
const FAR_MAX = new Vector3(-1e9, -1e9, -1e9);
const holeBoxes = new Map<string, { min: Vector3; max: Vector3 }>();
export const windowHoleUniforms = {
  uWhMin: { value: Array.from({ length: MAX }, () => FAR_MIN.clone()) },
  uWhMax: { value: Array.from({ length: MAX }, () => FAR_MAX.clone()) },
};
function syncHoles() {
  const boxes = [...holeBoxes.values()].slice(0, MAX);
  for (let i = 0; i < MAX; i++) {
    windowHoleUniforms.uWhMin.value[i]!.copy(boxes[i]?.min ?? FAR_MIN);
    windowHoleUniforms.uWhMax.value[i]!.copy(boxes[i]?.max ?? FAR_MAX);
  }
}
export function setWindowHole(id: string, box: { min: Vector3; max: Vector3 } | null) {
  if (box) holeBoxes.set(id, box);
  else holeBoxes.delete(id);
  syncHoles();
}

/** GLSL: Deklaration + Test, ob ein Punkt (mm) in einem Fensterausschnitt liegt. */
export const WINDOW_HOLE_GLSL = /* glsl */ `
uniform vec3 uWhMin[${MAX}]; uniform vec3 uWhMax[${MAX}];
bool vfInWindowHole(vec3 p) {
  for (int i = 0; i < ${MAX}; i++) { if (all(greaterThan(p, uWhMin[i])) && all(lessThan(p, uWhMax[i]))) return true; }
  return false;
}
`;

type Shader = { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string };

/** Shader-Patch für Quader (Fahrzeugschichten): lokale Position -> Fahrzeugkoordinaten über uVfM. */
export function windowHolePatch(matrix: Matrix4) {
  return (shader: Shader) => {
    shader.uniforms.uWhMin = windowHoleUniforms.uWhMin;
    shader.uniforms.uWhMax = windowHoleUniforms.uWhMax;
    shader.uniforms.uVfM = { value: matrix };
    shader.vertexShader = "uniform mat4 uVfM;\nvarying vec3 vVfCad;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvVfCad = (uVfM * vec4(position, 1.0)).xyz;");
    shader.fragmentShader = "varying vec3 vVfCad;\n" + WINDOW_HOLE_GLSL + shader.fragmentShader.replace("void main() {", "void main() {\n  if (vfInWindowHole(vVfCad)) discard;");
  };
}

const UP = new Vector3(0, 1, 0);
const _a = new Matrix4();
const _b = new Matrix4();

// ---------------------------------------------------------------------------------------------
// Materialien (einmal erzeugt)
let mats: { glass: MeshPhysicalMaterial; frit: MeshStandardMaterial; frame: MeshStandardMaterial; reveal: MeshStandardMaterial; inner: MeshStandardMaterial; arm: MeshStandardMaterial; seal: MeshStandardMaterial } | null = null;
function windowMats() {
  if (mats) return mats;
  mats = {
    // getöntes Acrylglas (RW-Style: dunkel getönt, von innen gut durchsichtig)
    glass: new MeshPhysicalMaterial({ color: "#3a4650", roughness: 0.03, metalness: 0, transparent: true, opacity: 0.32, depthWrite: false, side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, specularIntensity: 1 }),
    frit: new MeshStandardMaterial({ color: "#0c0d0f", roughness: 0.25, metalness: 0 }),
    frame: new MeshStandardMaterial({ color: "#16181b", roughness: 0.45, metalness: 0.1 }),
    reveal: new MeshStandardMaterial({ color: "#2a2d31", roughness: 0.8 }),
    inner: new MeshStandardMaterial({ color: "#e8e6e0", roughness: 0.55 }),
    arm: new MeshStandardMaterial({ color: "#1d1f22", roughness: 0.35, metalness: 0.6 }),
    seal: new MeshStandardMaterial({ color: "#050506", roughness: 0.9 }),
  };
  return mats;
}

function roundedRectShape(w: number, h: number, r: number, holeInset = 0, holeR = 0): Shape {
  const s = new Shape();
  const rr = (p: Path | Shape, x0: number, y0: number, x1: number, y1: number, rad: number, ccw: boolean) => {
    const pts: [number, number][] = [];
    const corners: [number, number, number][] = [
      [x1 - rad, y0 + rad, -Math.PI / 2],
      [x1 - rad, y1 - rad, 0],
      [x0 + rad, y1 - rad, Math.PI / 2],
      [x0 + rad, y0 + rad, Math.PI],
    ];
    for (const [cx, cy, a0] of corners) for (let k = 0; k <= 6; k++) pts.push([cx + rad * Math.cos(a0 + (k / 6) * (Math.PI / 2)), cy + rad * Math.sin(a0 + (k / 6) * (Math.PI / 2))]);
    if (!ccw) pts.reverse();
    p.moveTo(pts[0]![0], pts[0]![1]);
    for (const q of pts.slice(1)) p.lineTo(q[0], q[1]);
    p.closePath();
  };
  rr(s, -w / 2, -h / 2, w / 2, h / 2, r, true);
  if (holeInset > 0) {
    const hole = new Path();
    rr(hole, -w / 2 + holeInset, -h / 2 + holeInset, w / 2 - holeInset, h / 2 - holeInset, Math.max(4, holeR), false);
    s.holes.push(hole);
  }
  return s;
}

/** Platte (Fensterraum: u = Breite, v = Höhe, n = nach außen), Rückseite bei n = 0. */
function plate(w: number, h: number, r: number, depth: number, inset = 0, bevel = 0): ExtrudeGeometry {
  return new ExtrudeGeometry(roundedRectShape(w, h, r, inset, r - inset * 0.6), { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 4 });
}

interface Frame {
  /** Fensterraum -> Bauteil-Lokal (mm) */
  basis: Matrix4;
  w: number;
  h: number;
  /** Innenfläche (n) und Lage der Außenhaut (n) */
  nIn: number;
  nOut: number;
  /** Neigung der Außenhaut (rad, um u) */
  tilt: number;
  /** Tür, in der das Fenster sitzt (fährt beim Öffnen mit) */
  door: DoorKey | null;
}

function useWindowFrame(node: PartNode): Frame {
  const nodes = useStore((s) => s.project.nodes);
  const d = useVanShape((s) => s.d);
  return useMemo(() => {
    const size = [node.size.x, node.size.y, node.size.z];
    const k = size.indexOf(Math.min(...size));
    const index = indexNodes(nodes);
    const world = worldMatrix(node.id, index);
    const rot = new Matrix4().extractRotation(world);
    const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
    const worldAxis = (i: number) => axes[i]!.clone().applyMatrix4(rot);
    // Höhe = die Achse, die in der Welt am ehesten nach oben zeigt (außer der Dickenachse)
    const others = [0, 1, 2].filter((i) => i !== k);
    const vi = Math.abs(worldAxis(others[0]!).z) >= Math.abs(worldAxis(others[1]!).z) ? others[0]! : others[1]!;
    const ui = others.find((i) => i !== vi)!;
    const center = new Vector3(node.size.x / 2, node.size.y / 2, node.size.z / 2).applyMatrix4(world);
    const nw = worldAxis(k);
    // Außen = weg von der Fahrzeugmitte (Seitenwand: x, Heck: -y, Dach: +z)
    const dom = Math.abs(nw.x) > 0.7 ? "x" : Math.abs(nw.z) > 0.7 ? "z" : "y";
    let sign = 1;
    if (dom === "x") sign = Math.sign(nw.x * center.x) || 1;
    else if (dom === "z") sign = Math.sign(nw.z) || 1;
    else sign = Math.sign(-nw.y) || 1;
    const n = axes[k]!.clone().multiplyScalar(sign);
    const v = axes[vi]!.clone();
    if (worldAxis(vi).z < 0) v.negate();
    const u = new Vector3().crossVectors(v, n);
    const basis = new Matrix4().makeBasis(u, v, n).setPosition(node.size.x / 2, node.size.y / 2, node.size.z / 2);
    const w = size[ui]!;
    const h = size[vi]!;
    const t = size[k]!;
    let nOut = t / 2;
    let tilt = 0;
    let door: DoorKey | null = null;
    if (d && dom === "x") {
      // Scheibe außen bündig auf die Karosserie setzen (Dicke der Wand + Laibung bis zur Außenhaut)
      const sx = Math.sign(center.x) || 1;
      const p = slideDoorPanel(d);
      if (sx > 0 && center.y > p.rear + 40 && center.y < p.front - 40 && center.z > p.bottom && center.z < p.top) door = "slide";
      const xOut = sideX(d, center.y, center.z) + (door ? 6 : 3);
      nOut = Math.max(t / 2, (xOut - sx * center.x) / Math.abs(nw.x));
      // Einzug der Seitenwand nach oben: Außenteil entsprechend neigen (oben nach innen)
      tilt = Math.atan2(sideX(d, center.y, center.z + h / 2) - sideX(d, center.y, center.z - h / 2), h);
    } else if (d && dom === "y" && nw.y * sign < 0 && center.y < d.y0 + 400) {
      // Hecktür: Scheibe außen auf das Türblech (Hecktürflügel 60/40, Teilung rechts der Mitte)
      door = center.x < d.hw * 0.18 ? "rearL" : "rearR";
      nOut = Math.max(t / 2, (center.y - (d.y0 - 8)) / Math.abs(nw.y));
    }
    return { basis, w, h, nIn: -t / 2, nOut, tilt, door };
  }, [node.id, node.size.x, node.size.y, node.size.z, nodes, d]);
}

/** Realistisches Aufstellfenster: Scheibe mit Siebdruckrand, Scharnierleiste, Ausstellarme, Laibung, Innenrahmen. */
export function WindowModel({ node, selected, children }: { node: PartNode; selected: boolean; children?: React.ReactNode }) {
  const f = useWindowFrame(node);
  const wrap = useRef<Group>(null);
  const m = windowMats();
  const open = useStore((s) => s.ui.windowsOpen);
  const sash = useRef<Group>(null);
  const armL = useRef<Mesh>(null);
  const armR = useRef<Mesh>(null);
  const t = useRef(open ? 1 : 0);
  const { w, h, nIn, nOut } = f;
  const fr = Math.min(40, Math.min(w, h) * 0.12); // Eckradius
  const border = Math.min(34, Math.min(w, h) * 0.1); // Siebdruckrand / Ausschnittmaß
  const geos = useMemo(() => {
    const pane = plate(w, h, fr, 5, 0, 1.5);
    const frit = plate(w - 2, h - 2, fr - 1, 1.2, border, 0);
    const hinge = plate(w - 40, 22, 6, 12, 0, 2);
    const innerFrame = plate(w + 70, h + 70, fr + 20, 14, 38 + border, 2);
    const seal = plate(w + 4, h + 4, fr + 2, 3, 8, 0);
    const blind = plate(w - 2 * border + 20, 34, 6, 22, 0, 2);
    return { pane, frit, hinge, innerFrame, seal, blind };
  }, [w, h, fr, border]);
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos]);
  // Laibung: Tunnel vom Innenrahmen bis zur Außenhaut
  const ow = w - 2 * border;
  const oh = h - 2 * border;
  const depth = Math.max(4, nOut - nIn);
  // Ausschnitt in Fahrzeugkoordinaten melden (Karosserie, Dämmung, Verkleidung)
  const nodes = useStore((s) => s.project.nodes);
  useEffect(() => {
    const world = worldMatrix(node.id, indexNodes(nodes)).multiply(f.basis);
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const su of [-1, 1]) for (const sv of [-1, 1]) for (const sn of [nIn - 60, nOut + 80]) {
      const p = new Vector3((su * (ow - 4)) / 2, (sv * (oh - 4)) / 2, sn).applyMatrix4(world);
      min.min(p);
      max.max(p);
    }
    setWindowHole(node.id, { min, max });
    return () => setWindowHole(node.id, null);
  }, [node.id, nodes, f.basis, ow, oh, nIn, nOut]);
  // Aufstellen: Flügel um die obere Kante nach außen, bis 37°
  useFrame((_, dt) => {
    // Fenster in einer Tür: Türbewegung (Fahrzeugkoordinaten) ins lokale System des Bauteils übertragen
    const wg = wrap.current;
    if (wg) {
      const root = sceneRootRef.current;
      if (f.door && root && wg.parent) {
        const P = wg.parent.matrixWorld;
        _a.copy(root.matrixWorld).multiply(doorMotion[f.door]).multiply(_b.copy(root.matrixWorld).invert());
        wg.matrix.copy(_b.copy(P).invert()).multiply(_a).multiply(P);
      } else wg.matrix.identity();
      wg.matrixWorldNeedsUpdate = true;
    }
    const target = open ? 1 : 0;
    if (t.current !== target) {
      const step = Math.min(dt, 0.05) / 0.9;
      t.current = target > t.current ? Math.min(target, t.current + step) : Math.max(target, t.current - step);
    }
    const e = t.current * t.current * (3 - 2 * t.current);
    const phi = (37 * Math.PI * e) / 180;
    if (sash.current) sash.current.rotation.x = -phi;
    // Ausstellarme: Fußpunkt an der Karosserie, Kopf an der unteren Scheibenkante
    const hingeV = h / 2;
    for (const [arm, su] of [[armL.current, -1], [armR.current, 1]] as const) {
      if (!arm) continue;
      const a = new Vector3((su * (w - 110)) / 2, -h / 2 + 70, -6);
      const tip = new Vector3((su * (w - 110)) / 2, hingeV - (h - 60) * Math.cos(phi), (h - 60) * Math.sin(phi) + 2);
      const dir = tip.clone().sub(a);
      const len = dir.length();
      arm.visible = phi > 0.05;
      arm.position.copy(a).add(tip).multiplyScalar(0.5);
      arm.quaternion.setFromUnitVectors(UP, dir.normalize());
      arm.scale.set(1, Math.max(1, len), 1);
    }
  });
  const armGeo = useMemo(() => new CylinderGeometry(4, 4, 1, 10), []);
  useEffect(() => () => armGeo.dispose(), [armGeo]);
  return (
    <group ref={wrap} matrixAutoUpdate={false}>
    {children}
    <group matrixAutoUpdate={false} matrix={f.basis}>
      {/* Innenrahmen (Reimo-Rahmen mit Plissee/Fliegengitter, hier aufgerollt) */}
      <mesh geometry={geos.innerFrame} material={m.inner} position={[0, 0, nIn - 14]} castShadow receiveShadow />
      <mesh geometry={geos.blind} material={m.inner} position={[0, oh / 2 + 4, nIn - 30]} />
      {/* Laibung (Wanddurchbruch, schwarz verkleidet) */}
      <mesh material={m.reveal} position={[0, oh / 2 + 3, (nIn + nOut) / 2 - 3]}>
        <boxGeometry args={[ow + 12, 6, depth]} />
      </mesh>
      <mesh material={m.reveal} position={[0, -oh / 2 - 3, (nIn + nOut) / 2 - 3]}>
        <boxGeometry args={[ow + 12, 6, depth]} />
      </mesh>
      <mesh material={m.reveal} position={[ow / 2 + 3, 0, (nIn + nOut) / 2 - 3]}>
        <boxGeometry args={[6, oh, depth]} />
      </mesh>
      <mesh material={m.reveal} position={[-ow / 2 - 3, 0, (nIn + nOut) / 2 - 3]}>
        <boxGeometry args={[6, oh, depth]} />
      </mesh>
      {/* Außen: Dichtung + Scharnierleiste fest an der Karosserie, Flügel schwenkt */}
      <group position={[0, 0, nOut]} rotation={[f.tilt, 0, 0]}>
        <mesh geometry={geos.seal} material={m.seal} position={[0, 0, -2]} />
        <mesh geometry={geos.hinge} material={m.frame} position={[0, h / 2 + 4, 0]} castShadow />
        <group ref={sash} position={[0, h / 2, 2]}>
          <group position={[0, -h / 2, 0]}>
            <mesh geometry={geos.pane} material={m.glass} renderOrder={3} />
            <mesh geometry={geos.frit} material={m.frit} position={[0, 0, -0.8]} castShadow />
            {/* Griff/Verriegelung unten innen */}
            {[-1, 1].map((s) => (
              <mesh key={s} material={m.frame} position={[(s * w) / 4, -h / 2 + border / 2, -12]}>
                <boxGeometry args={[46, 16, 18]} />
              </mesh>
            ))}
          </group>
        </group>
        <mesh ref={armL} geometry={armGeo} material={m.arm} />
        <mesh ref={armR} geometry={armGeo} material={m.arm} />
      </group>
      {selected && (
        <mesh position={[0, 0, (nIn + nOut) / 2]}>
          <boxGeometry args={[w + 8, h + 8, depth + 8]} />
          <meshBasicMaterial color="#2f7dff" wireframe transparent opacity={0.6} />
        </mesh>
      )}
    </group>
    </group>
  );
}
