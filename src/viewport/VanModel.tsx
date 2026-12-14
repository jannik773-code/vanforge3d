import { useEffect, useMemo, useRef } from "react";
import { doorMotion, WINDOW_HOLE_GLSL, windowHolePatch, windowHoleUniforms } from "./windowModel";
import { useFrame } from "@react-three/fiber";
import { useStore } from "../state/store";
import { BackSide, BufferGeometry, CanvasTexture, type Group, DoubleSide, FrontSide, EdgesGeometry, ExtrudeGeometry, Float32BufferAttribute, type Material, Matrix4, MeshPhysicalMaterial, Shape, ShapeGeometry, Vector2, Vector3 } from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Line, RoundedBox } from "@react-three/drei";
import type { ResolvedMeasurement } from "../vehicle/types";
import type { VehicleGeometry } from "../vehicle/geometry";
import { textureFor } from "./materialLook";
import { slideDoorPanel } from "./vanShape";
export { slideDoorPanel };
import { BEVEL, ARCH_R, densify, frontPull, halfWidthAt, profile, profileShape, roundedRect, sideGeometry, sideRibbon, sideX, type VanDims } from "./vanShape";
import { ArchLiner, FrontEnd, paintProps, RearEnd, RoofRack, SideDetails, Underbody, useNightLights, vanMats, Wheel, Windshield } from "./vanParts";

/**
 * Anschauliches Fahrzeugmodell (Außenhaut, Räder, Scheiben, Leuchten, Dachträger, Fahrerhaus).
 *
 * WICHTIG: Reine Darstellung. Die Kollisionsprüfung nutzt ausschließlich die Fahrzeug-Festkörper
 * aus vehicle/geometry.ts. Lage und Größe stammen aus den bestätigten Außenmaßen (Länge, Breite,
 * Höhe, Radstand, Überhänge, Ladekantenhöhe); Konturen (Haube, Scheibe, Leuchten, Stoßfänger) sind
 * nach Fotos des Nutzerfahrzeugs GESCHÄTZT und nicht maßgeblich.
 */

export type { VanDims } from "./vanShape";

type M = Map<string, ResolvedMeasurement>;

export function vanDims(ms: M): VanDims | null {
  const v = (k: string) => ms.get(k)?.value ?? null;
  const len = v("ext.length");
  const width = v("ext.width");
  const height = v("ext.height");
  const wb = v("ext.wheelbase");
  const oh = v("ext.overhangRear");
  const arch = v("arch.centerY");
  const sill = v("door.rearSillHeight");
  if (!len || !width || !height || !wb || !oh || arch === null || !sill) return null;
  const doorW = v("door.sideWidth") ?? 641;
  const doorH = v("door.sideHeight") ?? 1072;
  const doorFront = v("door.sideFrontEdgeY") ?? 2130;
  const y0 = arch - oh;
  const zg = -sill;
  const frontAxle = arch + wb;
  return {
    y0,
    y1: y0 + len,
    zg,
    zr: zg + height,
    hw: width / 2,
    rearAxle: arch,
    frontAxle,
    wheelR: 326, // 205/60 R16 (Serienbereifung) – Darstellung
    // Stark geneigte Frontscheibe (nach Seitenfoto): Fuß knapp hinter der Vorderachse
    wsBase: [frontAxle - 210, zg + 1210],
    wsTop: [frontAxle - 940, zg + Math.min(height - 64, 1748)],
    door: { front: doorFront, width: doorW, height: doorH },
  };
}

/** Breite des Radhauses (Ausschnitt nur außen, nicht quer durch das Fahrzeug). */
const WHEELHOUSE = 270;

function useBodyGeometry(d: VanDims) {
  return useMemo(() => {
    const bevel = BEVEL;
    const depth = d.hw * 2 - bevel * 2;
    // steps=5: Ringe bei 0, ⅕ … 1 der Tiefe. Sie werden so auf die Breite verteilt, dass die äußeren
    // Ringe das Radhaus begrenzen; im Mittelteil wird der Radausschnitt geschlossen (Boden eben).
    const g = new ExtrudeGeometry(profileShape(d), {
      depth,
      steps: 5,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelOffset: -bevel,
      bevelSegments: 7,
      curveSegments: 28,
    });
    const zb = profile(d).zb;
    const ac = d.zg + d.wheelR;
    const onArch = (u: number, v: number) => v > zb + 0.5 && [d.rearAxle, d.frontAxle].some((ax) => Math.abs(Math.hypot(u - ax, v - ac) - ARCH_R) < 3);
    // Tiefe w -> Querlage x (stückweise linear)
    const wk = [-bevel, 0, depth * 0.2, depth * 0.4, depth * 0.6, depth * 0.8, depth, depth + bevel];
    const xk = [-d.hw, -d.hw + bevel, -d.hw + WHEELHOUSE, -d.hw + WHEELHOUSE + 2, d.hw - WHEELHOUSE - 2, d.hw - WHEELHOUSE, d.hw - bevel, d.hw];
    const mapW = (w: number) => {
      for (let k = 0; k < wk.length - 1; k++) {
        if (w <= wk[k + 1]! + 1e-6) {
          const t = (w - wk[k]!) / (wk[k + 1]! - wk[k]!);
          return xk[k]! + t * (xk[k + 1]! - xk[k]!);
        }
      }
      return d.hw;
    };
    const pos = g.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i);
      let v = pos.getY(i);
      const x0 = mapW(pos.getZ(i));
      if (Math.abs(x0) < d.hw - WHEELHOUSE - 1 && onArch(u, v)) v = zb;
      const xr = x0 / d.hw;
      const x = xr * halfWidthAt(d, u, v);
      // Frontecken in der Draufsicht abrunden
      pos.setXYZ(i, x, u - frontPull(d, x, u), v);
    }
    pos.needsUpdate = true;
    const smooth = toCreasedNormals(g, 0.62);
    g.dispose();
    return smooth;
  }, [d]);
}

function Box({ min, max, color, opacity = 1, rough = 0.6, metal = 0 }: { min: [number, number, number]; max: [number, number, number]; color: string; opacity?: number; rough?: number; metal?: number }) {
  return (
    <mesh position={[(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]} castShadow={opacity > 0.9}>
      <boxGeometry args={[max[0] - min[0], max[1] - min[1], max[2] - min[2]]} />
      <meshStandardMaterial color={color} roughness={rough} metalness={metal} transparent={opacity < 1} opacity={opacity} depthWrite={opacity > 0.6} />
    </mesh>
  );
}

/** Außenkontur des Schiebetürblatts (y, z): etwas größer als die lichte Öffnung. */

/** Lichte Schiebetüröffnung (mm, Fahrzeugkoordinaten): Boden 0 = Ladekante. */
export function slideOpening(d: VanDims) {
  return { rear: d.door.front - d.door.width, front: d.door.front, bottom: -48, top: Math.min(d.door.height, d.zr - 140) };
}

/**
 * Türrahmen der Schiebetür: lackierte Laibung (vorne, hinten, oben) mit Gummidichtung und
 * Einstiegsschwelle mit Trittschutzleiste – schließt die Wandstärke zwischen Außenhaut und Innenraum.
 */
function SlideDoorJamb({ d, paint }: { d: VanDims; paint: MeshPhysicalMaterial }) {
  const m = vanMats();
  const op = slideOpening(d);
  const xin = d.hw - 172;
  const g = useMemo(() => {
    const zs = [op.bottom, (op.bottom + op.top) / 2, op.top];
    const outAt = (y: number) => Math.min(...zs.map((z) => sideX(d, y, z))) - 3;
    const xr = outAt(op.rear);
    const xf = outAt(op.front);
    const xt = Math.min(sideX(d, op.rear, op.top), sideX(d, op.front, op.top)) - 3;
    const xs = Math.min(sideX(d, op.rear, op.bottom), sideX(d, op.front, op.bottom)) - 1;
    return { xr, xf, xt, xs };
  }, [d, op.rear, op.front, op.top, op.bottom]);
  const B = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, mat: Material, key: string) => (
    <mesh key={key} position={[(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]} material={mat} castShadow receiveShadow>
      <boxGeometry args={[Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)]} />
    </mesh>
  );
  return (
    <group>
      {/* Laibung (Blech, lackiert) */}
      {B(xin, g.xr, op.rear - 3, op.rear, op.bottom, op.top, paint, "jr")}
      {B(xin, g.xf, op.front, op.front + 3, op.bottom, op.top, paint, "jf")}
      {B(xin, g.xt, op.rear, op.front, op.top, op.top + 3, paint, "jt")}
      {/* Gummidichtung umlaufend an der Außenkante */}
      {B(g.xr - 26, g.xr - 4, op.rear, op.rear + 9, op.bottom + 10, op.top - 4, m.rubber, "sr")}
      {B(g.xf - 26, g.xf - 4, op.front - 9, op.front, op.bottom + 10, op.top - 4, m.rubber, "sf")}
      {B(g.xt - 26, g.xt - 4, op.rear, op.front, op.top - 9, op.top, m.rubber, "st")}
      {/* Einstiegsschwelle: Trittschutzleiste (Kunststoff) auf Bodenhöhe bis zur Außenhaut, Stirnseite bis zum Schweller */}
      {B(xin - 6, g.xs + 2, op.rear, op.front, -6, 4, m.trim, "step")}
      {B(g.xs - 6, g.xs + 2, op.rear, op.front, op.bottom, -6, m.trim, "stepFace")}
      {Array.from({ length: Math.max(0, Math.floor((g.xs - xin) / 22)) }, (_, i) => B(xin + 8 + i * 22, xin + 16 + i * 22, op.rear + 20, op.front - 20, 4, 6.5, m.rubber, `rib${i}`))}
      {/* Unterkante Öffnung: Dichtung auf der Schwelle */}
      {B(g.xs - 30, g.xs - 8, op.rear + 9, op.front - 9, 4, 14, m.rubber, "sb")}
    </group>
  );
}

/** Öffnungsweg: erst ausstellen (nach außen), dann nach hinten schieben. t = 0 (zu) … 1 (offen). */
export function slideDoorOffset(t: number, travel: number): { out: number; back: number } {
  const ss = (a: number, b: number, x: number) => {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  return { out: 55 * ss(0, 0.25, t), back: travel * ss(0.2, 1, t) };
}

/** Deckkraft der lackierten Außenhaut aus der eingestellten Transparenz (0 % = deckend). */
export function paintOpacity(transparencyPct: number, xray: boolean): number {
  const a = 1 - Math.min(100, Math.max(0, transparencyPct)) / 100;
  return xray ? Math.min(a, 0.05) : Math.max(0.03, a);
}

/** Fensterausschnitte in Türblechen: lokale Geometrie -> Fahrzeugkoordinaten (geschlossene Tür) über matrix. */
function useDoorHoles(paint: MeshPhysicalMaterial, matrix: Matrix4) {
  const patch = useMemo(() => windowHolePatch(matrix), [matrix]);
  useMemo(() => {
    paint.onBeforeCompile = patch;
    paint.customProgramCacheKey = () => "vf-wh";
    paint.needsUpdate = true;
  }, [paint, patch]);
  return patch;
}
const WH_KEY = () => "vf-wh";

function usePaint(opacity: number, side: typeof FrontSide | typeof DoubleSide = DoubleSide) {
  const mat = useMemo(() => new MeshPhysicalMaterial({ ...paintProps(opacity), side }), [opacity, side]);
  useEffect(() => () => mat.dispose(), [mat]);
  return mat;
}

/** Schiebetür rechts: Blatt mit Innenverkleidung, Griff vorn, Leiste, Prägung – animiert (ausstellen, dann nach hinten schieben). */
function SlidingDoor({ d, opacity, onProgress }: { d: VanDims; opacity: number; onProgress: (t: number) => void }) {
  const open = useStore((s) => s.ui.slideDoorOpen);
  const ref = useRef<Group>(null);
  const t = useRef(0);
  const p = slideDoorPanel(d);
  const travel = d.door.width + 60;
  const paint = usePaint(opacity);
  const ident = useMemo(() => new Matrix4(), []);
  const holePatch = useDoorHoles(paint, ident);
  const m = vanMats();
  const geo = useMemo(() => {
    const outline = roundedRect(p.rear, p.front, p.bottom, p.top, 55, 6);
    const r0 = Math.max(p.rear + 25, d.frontAxle - 2190);
    const r1 = p.front - 25;
    const Z = (z: number) => d.zg + z;
    const strip = r1 > r0 ? stripGeometry(d, r0, r1) : null;
    const hy = p.front - 150;
    return {
      outer: sideGeometry(d, outline, 1, 2.5),
      inner: sideGeometry(d, outline, 1, -38),
      gap: sideRibbon(d, outline, 1, 6, 1.6, true),
      emboss: sideRibbon(d, roundedRect(p.rear + 110, p.front - 90, Z(1240), Math.min(p.top - 70, Z(1700)), 100, 6), 1, 26, 3.2, true),
      strip,
      handleWell: sideGeometry(d, roundedRect(hy - 100, hy + 100, Z(975), Z(1050), 30, 4), 1, 3.5),
      // Innenseite wie im Fahrzeug (ohne Verkleidung): oben zwei Prägefelder, unten Innenblech mit
      // Montageöffnungen und rundem schwarzem Dämpfungspad
      lining: mergeGeometries([
        sideRibbon(d, roundedRect(p.rear + 90, (p.rear + p.front) / 2 - 25, Z(1160), Math.min(p.top - 80, Z(1690)), 70, 6), 1, 5, -41, true),
        sideRibbon(d, roundedRect((p.rear + p.front) / 2 + 25, p.front - 80, Z(1160), Math.min(p.top - 80, Z(1690)), 70, 6), 1, 5, -41, true),
        sideRibbon(d, roundedRect(p.rear + 60, p.front - 90, Z(600), Z(1110), 30, 4), 1, 5, -42, true),
      ].map((g) => g.toNonIndexed()))!,
      pad: mergeGeometries([
        sideGeometry(d, roundedRect(p.rear + 130, p.rear + 300, Z(650), Z(820), 84, 8), 1, -47),
        ...[0, 1, 2, 3, 4].map((k) => sideGeometry(d, roundedRect(p.rear + 120 + k * 120, p.rear + 146 + k * 120, Z(1060), Z(1086), 13, 4), 1, -47)),
        sideGeometry(d, roundedRect(p.front - 330, p.front - 200, Z(880), Z(990), 20, 4), 1, -47),
      ])!,
      hy,
    };
  }, [d, p.rear, p.front, p.bottom, p.top]);
  useEffect(() => () => [geo.outer, geo.inner, geo.gap, geo.emboss, geo.strip, geo.handleWell, geo.lining, geo.pad].forEach((g) => g?.dispose()), [geo]);
  useFrame((_, dt) => {
    const target = open ? 1 : 0;
    // Ausschnitt jedes Bild melden: nach Neuaufbau der Karosserie (z. B. Maßänderung) bleibt die Öffnung sonst zu
    onProgress(t.current);
    const o0 = slideDoorOffset(t.current, travel);
    doorMotion.slide.makeTranslation(o0.out, -o0.back, 0);
    if (t.current === target) return;
    const step = Math.min(dt, 0.05) / 1.1; // ca. 1,1 s für den ganzen Weg
    t.current = target > t.current ? Math.min(target, t.current + step) : Math.max(target, t.current - step);
    const o = slideDoorOffset(t.current, travel);
    if (ref.current) ref.current.position.set(o.out, -o.back, 0);
    onProgress(t.current);
  });
  const handleZ = d.zg + 1012;
  const hx = sideX(d, geo.hy, handleZ) + 14;
  return (
    <group ref={ref}>
      <mesh geometry={geo.outer} material={paint} castShadow receiveShadow renderOrder={2} />
      <mesh geometry={geo.inner}>
        <meshStandardMaterial onBeforeCompile={holePatch} customProgramCacheKey={WH_KEY} color="#e6e8ea" roughness={0.5} side={DoubleSide} transparent={opacity < 1} opacity={Math.max(opacity, 0.25)} depthWrite={opacity >= 1} />
      </mesh>
      <mesh geometry={geo.gap} material={m.seam} />
      {opacity >= 1 && <mesh geometry={geo.lining} material={m.seam} />}
      {opacity >= 1 && <mesh geometry={geo.pad} material={m.trim} />}
      <mesh geometry={geo.emboss} material={paint} />
      {geo.strip && <mesh geometry={geo.strip} material={m.trim} castShadow />}
      <mesh geometry={geo.handleWell} material={m.seam} />
      <RoundedBox args={[26, 176, 42]} radius={10} smoothness={3} position={[hx, geo.hy, handleZ]} material={m.trim} />
      {/* Führungsrolle hinten oben in der Schiene */}
      <mesh position={[sideX(d, p.rear + 40, d.zg + 1138) + 6, p.rear + 30, d.zg + 1138]} material={m.trim}>
        <boxGeometry args={[18, 90, 26]} />
      </mesh>
    </group>
  );
}

/** Schutzleiste (Seite rechts, auf Schiebetür), wie in vanParts. */
function stripGeometry(d: VanDims, y0: number, y1: number): BufferGeometry {
  const Z = (z: number) => d.zg + z;
  const s = new Shape(
    densify(
      [
        [y0, Z(415)],
        [y1, Z(400)],
        [y1, Z(555)],
        [y0, Z(545)],
      ],
      40,
    ).map(([y, z]) => new Vector2(y, z)),
  );
  const bevel = 9;
  const g = new ExtrudeGeometry(s, { depth: 8, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 8 });
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getX(i);
    const z = pos.getY(i);
    pos.setXYZ(i, sideX(d, y, z) + 2 + pos.getZ(i) + bevel, y, z);
  }
  const out = toCreasedNormals(g, 0.7);
  g.dispose();
  return out;
}

export function VanExterior({ d, xray, night = false }: { d: VanDims; xray: boolean; night?: boolean }) {
  const transparency = useStore((s) => s.ui.bodyTransparency);
  const body = useBodyGeometry(d);
  useEffect(() => () => body.dispose(), [body]);
  useNightLights(night);
  const { y0, hw, frontAxle } = d;
  const panel = slideDoorPanel(d);
  const opacity = paintOpacity(transparency, xray);
  const solid = opacity >= 1;
  const paintSide = usePaint(opacity);
  // Türausschnitte (Schiebetür, Hecktüren) per Shader, solange die Tür offen ist; Fensterausschnitte immer
  const holes = useHoles(d);
  // Ausschnitt = lichte Türöffnung (Einstieg bis knapp unter Bodenhöhe); darunter bleibt der Schweller stehen
  const op = slideOpening(d);
  const slideHole = useMemo(() => ({ min: new Vector3(hw - 170, op.rear, op.bottom), max: new Vector3(hw + 60, op.front, op.top) }), [hw, op.rear, op.front, op.bottom, op.top]);
  const rear = rearDoorDims(d);
  const rearHole = useMemo(() => ({ min: new Vector3(-rear.edge(rear.z0) - 5, y0 - 80, rear.z0 - 5), max: new Vector3(rear.edge(rear.z0) + 5, y0 + 45, rear.z1 + 5) }), [rear, y0]);
  const contour = useMemo(() => new EdgesGeometry(body, 28), [body]);
  const silhouette = useMemo(() => profileShape(d).getPoints(16).map((p) => [p.x, p.y] as [number, number]), [d]);
  useEffect(() => () => contour.dispose(), [contour]);
  return (
    <group>
      {/* Schnittansicht: Innenseiten der Karosserie deckend (die zugewandte Wand entfällt automatisch),
          die zugewandte Außenhaut nur als zarte Hülle – so bleibt der Ausbau aus jedem Blickwinkel sichtbar. */}
      <mesh geometry={body} receiveShadow renderOrder={1}>
        <meshStandardMaterial color={solid ? "#e2e5e7" : "#d9dcdf"} roughness={0.6} side={BackSide} transparent={xray} opacity={xray ? 0.15 : 1} depthWrite={!xray} onBeforeCompile={holes.patch} customProgramCacheKey={holes.key} />
      </mesh>
      <mesh geometry={body} castShadow={!xray} receiveShadow renderOrder={2}>
        <meshPhysicalMaterial key={solid ? "solid" : "glass"} {...paintProps(opacity)} side={FrontSide} onBeforeCompile={holes.patch} customProgramCacheKey={holes.key} />
      </mesh>
      {solid && <SlideDoorJamb d={d} paint={paintSide} />}
      <SlidingDoor d={d} opacity={opacity} onProgress={(t) => holes.set(0, t > 0.001 ? slideHole : null)} />
      <RearDoors d={d} opacity={opacity} onProgress={(t) => holes.set(1, t > 0.001 ? rearHole : null)} />
      {/* Silhouette und Kanten nur bei durchsichtigem Blech – beim geschlossenen Auto wirkt es wie ein Foto */}
      {!solid &&
        [1, -1].map((side) => (
          <Line key={`sil${side}`} points={silhouette.map(([y, z]) => [side * (halfWidthAt(d, y, z) + 2), y, z] as [number, number, number])} color="#6f7780" lineWidth={1.6} transparent opacity={xray ? 0.4 : 0.9} />
        ))}
      {!solid && (
        <lineSegments geometry={contour} renderOrder={4}>
          <lineBasicMaterial color="#9ba3ab" transparent opacity={xray ? 0.35 : 0.8} onBeforeCompile={holes.patch} customProgramCacheKey={holes.key} />
        </lineSegments>
      )}
      <Windshield d={d} />
      <SideDetails d={d} side={1} paint={paintSide} slidePanel={panel} />
      <SideDetails d={d} side={-1} paint={paintSide} slidePanel={panel} />
      <FrontEnd d={d} />
      <RearEnd d={d} />
      <RoofRack d={d} />
      <Underbody d={d} />
      {solid && <ContactShadow d={d} />}
      {[d.rearAxle, frontAxle].flatMap((y) =>
        ([1, -1] as const).map((side) => (
          <group key={`${y}${side}`}>
            <ArchLiner d={d} axle={y} side={side} />
            <Wheel x={side * (hw - 122)} y={y} z={d.zg + d.wheelR} side={side} />
          </group>
        )),
      )}
    </group>
  );
}

/**
 * Aussparungen in der Außenhaut (Fahrzeugkoordinaten): zwei Quader für offene Türen sowie die
 * Fensterflächen (Seitenscheiben vorne, Frontscheibe), damit man ins Fahrerhaus sieht.
 * Die Karosserie-Geometrie liegt direkt in Fahrzeugkoordinaten, daher genügt die Objekt-Position.
 */
function useHoles(d: VanDims) {
  return useMemo(() => {
    const EMPTY_MIN = new Vector3(1e9, 1e9, 1e9);
    const EMPTY_MAX = new Vector3(-1e9, -1e9, -1e9);
    const FA = d.frontAxle;
    const Z = (z: number) => d.zg + z;
    const bPillar = FA - 1530;
    // Seitenfenster (konvex, gegen den Uhrzeigersinn in (y, z)), etwas kleiner als die Scheibe
    let win = [
      new Vector2(FA - 590, Z(1215)),
      new Vector2(FA - 580, Z(1290)),
      new Vector2(d.wsTop[0] - 115, Z(1676)),
      new Vector2(bPillar + 95, Z(1676)),
      new Vector2(bPillar + 95, Z(1205)),
    ];
    let area = 0;
    for (let i = 0; i < win.length; i++) {
      const a = win[i]!;
      const b = win[(i + 1) % win.length]!;
      area += a.x * b.y - b.x * a.y;
    }
    if (area < 0) win = win.reverse();
    const [by, bz] = d.wsBase;
    const [ty, tz] = d.wsTop;
    const uniforms = {
      uHoleMin: { value: [EMPTY_MIN.clone(), EMPTY_MIN.clone()] },
      uHoleMax: { value: [EMPTY_MAX.clone(), EMPTY_MAX.clone()] },
      uWin: { value: win },
      uWinX: { value: d.hw - 140 },
      uWsW: { value: new Vector2(halfWidthAt(d, by, bz) - 105, halfWidthAt(d, ty, tz) - 115) },
    };
    return {
      key: () => "vf-holes3",
      patch: (shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }) => {
        shader.uniforms.uHoleMin = uniforms.uHoleMin;
        shader.uniforms.uHoleMax = uniforms.uHoleMax;
        shader.uniforms.uWin = uniforms.uWin;
        shader.uniforms.uWinX = uniforms.uWinX;
        shader.uniforms.uWsA = { value: new Vector2(by + 30, bz + 20) };
        shader.uniforms.uWsB = { value: new Vector2(ty + 30, tz - 30) };
        shader.uniforms.uWsW = uniforms.uWsW;
        shader.uniforms.uWhMin = windowHoleUniforms.uWhMin;
        shader.uniforms.uWhMax = windowHoleUniforms.uWhMax;
        shader.vertexShader = "varying vec3 vCadPos;\n" + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvCadPos = position;");
        shader.fragmentShader =
          /* glsl */ `varying vec3 vCadPos;
          uniform vec3 uHoleMin[2]; uniform vec3 uHoleMax[2];
          uniform vec2 uWin[5]; uniform float uWinX;
          uniform vec2 uWsA; uniform vec2 uWsB; uniform vec2 uWsW;
          ${WINDOW_HOLE_GLSL}
          bool vfInWin(vec3 p) {
            if (abs(p.x) < uWinX) return false;
            for (int i = 0; i < 5; i++) {
              vec2 a = uWin[i]; vec2 b = uWin[(i + 1) % 5];
              vec2 e = b - a; vec2 q = p.yz - a;
              if (e.x * q.y - e.y * q.x < 0.0) return false;
            }
            return true;
          }
          bool vfInWs(vec3 p) {
            vec2 e = uWsB - uWsA;
            float t = dot(p.yz - uWsA, e) / dot(e, e);
            if (t < 0.0 || t > 1.0) return false;
            vec2 c = uWsA + e * t;
            if (distance(p.yz, c) > 40.0) return false;
            return abs(p.x) < mix(uWsW.x, uWsW.y, t);
          }
          ` +
          shader.fragmentShader.replace(
            "void main() {",
            "void main() {\n  for (int i = 0; i < 2; i++) { if (all(greaterThan(vCadPos, uHoleMin[i])) && all(lessThan(vCadPos, uHoleMax[i]))) discard; }\n  if (vfInWin(vCadPos) || vfInWs(vCadPos) || vfInWindowHole(vCadPos)) discard;",
          );
      },
      set: (i: number, box: { min: Vector3; max: Vector3 } | null) => {
        uniforms.uHoleMin.value[i]!.copy(box ? box.min : EMPTY_MIN);
        uniforms.uHoleMax.value[i]!.copy(box ? box.max : EMPTY_MAX);
      },
    };
  }, [d]);
}

/** Hecktüren 60/40 (Flügeltüren): Lage aus Fahrzeugdaten/Profil, Kontur GESCHÄTZT. */
export function rearDoorDims(d: VanDims) {
  const z0 = d.zg + 545; // knapp unter Ladekante (Bodenhöhe 0 = Ladekante)
  const z1 = d.zr - 165;
  const edge = (z: number) => halfWidthAt(d, d.y0, z) - 150; // Leuchtenträger außen bleiben stehen
  const split = d.hw * 0.18; // Teilung rechts der Mitte: links ca. 60 %, rechts ca. 40 %
  // Heckfläche leicht geneigt (Profil: y0 unten, y0+5 oben)
  const zb = profile(d).zb;
  const rearY = (z: number) => d.y0 + (5 * (z - (zb + 130))) / (d.zr - 230 - (zb + 130));
  return { z0, z1, edge, split, rearY };
}

/** Öffnungswinkel der Hecktüren in Grad, t = 0 … 1; der linke (große) Flügel öffnet zuerst. */
export function rearDoorAngles(t: number, maxDeg = 100): { left: number; right: number } {
  const ss = (a: number, b: number, x: number) => {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  return { left: maxDeg * ss(0, 0.7, t), right: maxDeg * ss(0.3, 1, t) };
}

function RearWing({ d, side, opacity, groupRef }: { d: VanDims; side: -1 | 1; opacity: number; groupRef: React.RefObject<Group | null> }) {
  const r = rearDoorDims(d);
  const paint = usePaint(opacity);
  const m = vanMats();
  const geo = useMemo(() => {
    // Kontur in (x, z): außen entlang der (eingezogenen) Seitenkante, innen an der Teilung; Ecken gerundet
    const n = 16;
    const outer: [number, number][] = Array.from({ length: n + 1 }, (_, i) => {
      const z = r.z0 + 40 + ((r.z1 - 60 - (r.z0 + 40)) * i) / n;
      return [side * r.edge(z), z];
    });
    const top = r.z1;
    const inner: [number, number][] = [
      [side * (r.edge(top) - 50), top],
      [r.split + side * 3, top],
      [r.split + side * 3, r.z0],
      [side * (r.edge(r.z0) - 40), r.z0],
    ];
    const pts = side > 0 ? [...outer, ...inner] : [...outer, ...inner];
    const hingeX = side * r.edge(r.z0);
    const toLocal = (x: number, z: number, dy: number): [number, number, number] => [x - hingeX, r.rearY(z) - d.y0 + dy, z];
    const make = (dy: number) => {
      const g = new ShapeGeometry(new Shape(pts.map(([x, z]) => new Vector2(x, z))));
      const pos = g.attributes.position!;
      for (let i = 0; i < pos.count; i++) pos.setXYZ(i, ...toLocal(pos.getX(i), pos.getY(i), dy));
      pos.needsUpdate = true;
      g.computeVertexNormals();
      return g;
    };
    const line = [...pts, pts[0]!].map(([x, z]) => toLocal(x, z, -7));
    // Geprägtes Feld (über beide Flügel), Ausschnitt dieses Flügels
    const ex0 = side < 0 ? -r.edge(r.z1) + 90 : r.split + 70;
    const ex1 = side < 0 ? r.split - 70 : r.edge(r.z1) - 90;
    const emb = roundedRect(ex0, ex1, d.zg + 1110, d.zg + 1660, 90, 6).map(([x, z]) => toLocal(x, z, -6));
    const embGeo = doorEmboss(emb, 24);
    // Kennzeichen links unten mit Mulde und Leuchten
    const plate = side < 0 ? { x: -300, z: d.zg + 610 } : null;
    return { outer: make(-4), inner: make(38), line, hingeX, embGeo, plate };
  }, [d, side]); // r ist aus d abgeleitet
  useEffect(() => () => [geo.outer, geo.inner, geo.embGeo].forEach((g) => g.dispose()), [geo]);
  const hingeM = useMemo(() => new Matrix4().makeTranslation(geo.hingeX, d.y0, 0), [geo.hingeX, d.y0]);
  const holePatch = useDoorHoles(paint, hingeM);
  const handleX = (side < 0 ? r.split - 80 : r.split + 80) - geo.hingeX;
  const yAt = (z: number) => r.rearY(z) - d.y0;
  return (
    <group ref={groupRef} position={[geo.hingeX, d.y0, 0]}>
      <mesh geometry={geo.outer} material={paint} castShadow receiveShadow renderOrder={2} />
      <mesh geometry={geo.inner}>
        <meshStandardMaterial onBeforeCompile={holePatch} customProgramCacheKey={WH_KEY} color="#e6e8ea" roughness={0.5} side={DoubleSide} transparent={opacity < 1} opacity={Math.max(opacity, 0.25)} depthWrite={opacity >= 1} />
      </mesh>
      <Line points={geo.line} color="#2c3034" lineWidth={1.6} />
      {/* Innenverkleidung unten (schwarze Tafel mit Clips) */}
      {opacity >= 1 && (
        <mesh position={[(r.split + side * 60 + side * (r.edge(r.z0 + 360) - 130)) / 2 - geo.hingeX, yAt(r.z0 + 360) + 47, r.z0 + 380]} material={m.trim}>
          <boxGeometry args={[Math.abs(side * (r.edge(r.z0 + 360) - 130) - (r.split + side * 60)), 6, 520]} />
        </mesh>
      )}
      <mesh geometry={geo.embGeo} material={paint} />
      {side < 0 && (
        <group>
          <mesh position={[handleX, yAt(d.zg + 1000) - 18, d.zg + 1000]} material={m.seam}>
            <boxGeometry args={[200, 4, 70]} />
          </mesh>
          <RoundedBox args={[176, 26, 42]} radius={10} smoothness={3} position={[handleX, yAt(d.zg + 1000) - 22, d.zg + 1000]} material={m.trim} />
        </group>
      )}
      {geo.plate && (
        <group position={[geo.plate.x - geo.hingeX, yAt(geo.plate.z), geo.plate.z]}>
          <mesh position={[0, -6, 0]} material={m.trimGloss}>
            <boxGeometry args={[560, 4, 150]} />
          </mesh>
          <mesh position={[0, -10, 0]} rotation={[Math.PI / 2, 0, 0]} material={m.plate}>
            <planeGeometry args={[520, 110]} />
          </mesh>
          {[-110, 110].map((o) => (
            <group key={o} position={[o, -14, 100]}>
              <RoundedBox args={[70, 24, 26]} radius={8} smoothness={2} material={m.trim} />
              <mesh position={[0, -12, -6]} rotation={[Math.PI / 2, 0, 0]} material={m.drl}>
                <planeGeometry args={[50, 10]} />
              </mesh>
            </group>
          ))}
        </group>
      )}
      {/* Scharniere */}
      {[r.z0 + 180, r.z1 - 180].map((z) => (
        <RoundedBox key={z} args={[46, 30, 96]} radius={8} smoothness={2} position={[side * 12, yAt(z) - 16, z]} material={m.trim} />
      ))}
    </group>
  );
}

/** Geprägte Sicke auf der Hecktür (Ebene mit Normale −Y): Band mit nach außen geneigten Normalen. */
function doorEmboss(loop: [number, number, number][], width: number): BufferGeometry {
  const pts = [...loop, loop[0]!];
  let cx = 0;
  let cz = 0;
  for (const p of loop) {
    cx += p[0];
    cz += p[2];
  }
  cx /= loop.length;
  cz /= loop.length;
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const dx = p[0] - cx;
    const dz = p[2] - cz;
    const l = Math.hypot(dx, dz) || 1;
    const ox = (dx / l) * (width / 2);
    const oz = (dz / l) * (width / 2);
    pos.push(p[0] - ox, p[1] - 0.5, p[2] - oz, p[0] + ox, p[1] - 0.5, p[2] + oz);
    const n = new Vector3((dx / l) * 0.55, -1, (dz / l) * 0.55).normalize();
    nrm.push(n.x, n.y, n.z, n.x, n.y, n.z);
    if (i > 0) {
      const k = (i - 1) * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

/** Weicher Kontaktschatten unter dem Fahrzeug (Umgebungsverdeckung am Boden). */
let aoTex: CanvasTexture | null = null;
function contactTexture(): CanvasTexture | null {
  if (aoTex || typeof document === "undefined") return aoTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(128, 256);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5) * 2;
      const v = Math.abs(y / 255 - 0.5) * 2;
      const dd = Math.max(0, Math.hypot(Math.max(0, u - 0.62) / 0.38, Math.max(0, v - 0.78) / 0.22));
      const a = Math.pow(Math.max(0, 1 - dd), 1.6);
      const i = (y * 128 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 0;
      img.data[i + 3] = Math.round(a * 255);
    }
  ctx.putImageData(img, 0, 0);
  aoTex = new CanvasTexture(c);
  return aoTex;
}

function ContactShadow({ d }: { d: VanDims }) {
  const tex = contactTexture();
  return (
    <group>
      <mesh position={[0, (d.y0 + d.y1) / 2, d.zg + 4]} renderOrder={1}>
        <planeGeometry args={[2 * d.hw + 260, d.y1 - d.y0 + 260]} />
        <meshBasicMaterial map={tex} transparent opacity={0.72} depthWrite={false} color="#000000" />
      </mesh>
      {[d.rearAxle, d.frontAxle].flatMap((y) =>
        [1, -1].map((s) => (
          <mesh key={`${y}${s}`} position={[s * (d.hw - 122), y, d.zg + 5]} renderOrder={1}>
            <planeGeometry args={[300, 520]} />
            <meshBasicMaterial map={tex} transparent opacity={0.85} depthWrite={false} color="#000000" />
          </mesh>
        )),
      )}
    </group>
  );
}

/** Hecktüren: zwei Flügel, animiert (links zuerst), Öffnungswinkel 100°. */
const _m1 = new Matrix4();
function hingeMotion(out: Matrix4, x: number, y: number, angle: number) {
  out.makeTranslation(x, y, 0).multiply(_m1.makeRotationZ(angle)).multiply(_m1.makeTranslation(-x, -y, 0));
}

function RearDoors({ d, opacity, onProgress }: { d: VanDims; opacity: number; onProgress: (t: number) => void }) {
  const open = useStore((s) => s.ui.rearDoorOpen);
  const r = rearDoorDims(d);
  const left = useRef<Group>(null);
  const right = useRef<Group>(null);
  const t = useRef(0);
  useFrame((_, dt) => {
    const target = open ? 1 : 0;
    onProgress(t.current);
    if (t.current !== target) {
      const step = Math.min(dt, 0.05) / 1.4;
      t.current = target > t.current ? Math.min(target, t.current + step) : Math.max(target, t.current - step);
    }
    const a = rearDoorAngles(t.current);
    // Bewegung der Flügel für mitfahrende Bauteile (Fenster in der Tür)
    const hx = r.edge(r.z0);
    hingeMotion(doorMotion.rearL, -hx, d.y0, (-a.left * Math.PI) / 180);
    hingeMotion(doorMotion.rearR, hx, d.y0, (a.right * Math.PI) / 180);
    // Linker Flügel schwenkt um sein Scharnier links nach hinten aus, rechter spiegelbildlich
    if (left.current) left.current.rotation.z = (-a.left * Math.PI) / 180;
    if (right.current) right.current.rotation.z = (a.right * Math.PI) / 180;
    onProgress(t.current);
  });
  return (
    <group>
      <RearWing d={d} side={-1} opacity={opacity} groupRef={left} />
      <RearWing d={d} side={1} opacity={opacity} groupRef={right} />
    </group>
  );
}

/** Sitz in einem Hüllquader (Fahrzeugkoordinaten, Lehne bei y0, Blick nach +Y). */
function Seat({ x0, x1, y0, headrests, floorZ, bench = false }: { x0: number; x1: number; y0: number; headrests: number; floorZ: number; bench?: boolean }) {
  const fabric = textureFor("textile", "#ffffff");
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const cushionTop = 130;
  const backH = 600;
  const tilt = 0.2;
  // Doppelbank (wie im Fahrzeug): außen ein voller Sitz, die Mittellehne ist umgeklappt = Tisch
  const outerW = bench ? w * 0.56 : w;
  const outerCx = bench ? x1 - outerW / 2 : cx;
  const midW = w - outerW;
  const midCx = x0 + midW / 2;
  const cloth = "#34373b";
  const bolster = "#26282b";
  return (
    <group>
      {/* Sitzkonsole */}
      <Box min={[cx - w / 2 + 60, y0 + 160, floorZ]} max={[cx + w / 2 - 60, y0 + 560, cushionTop - 110]} color="#1d1f22" rough={0.7} />
      {/* Sitzfläche mit Seitenwangen */}
      <RoundedBox args={[w, 500, 110]} radius={40} smoothness={4} position={[cx, y0 + 380, cushionTop - 55]} castShadow>
        <meshStandardMaterial color={cloth} map={fabric} roughness={0.95} />
      </RoundedBox>
      {[outerCx - outerW / 2 + 35, outerCx + outerW / 2 - 35].map((bx) => (
        <RoundedBox key={bx} args={[70, 470, 40]} radius={18} smoothness={3} position={[bx, y0 + 385, cushionTop + 10]} castShadow>
          <meshStandardMaterial color={bolster} map={fabric} roughness={0.95} />
        </RoundedBox>
      ))}
      {/* Lehne, leicht nach hinten geneigt; Rückseite schwarze Kunststoffschale */}
      <group position={[outerCx, y0 + 150, cushionTop - 20]} rotation={[-tilt, 0, 0]}>
        <RoundedBox args={[outerW - 10, 120, backH]} radius={45} smoothness={4} position={[0, -40, backH / 2]} castShadow>
          <meshStandardMaterial color={cloth} map={fabric} roughness={0.95} />
        </RoundedBox>
        <RoundedBox args={[outerW - 30, 30, backH - 30]} radius={14} smoothness={3} position={[0, -112, backH / 2 - 5]} castShadow>
          <meshStandardMaterial color="#141517" roughness={0.45} />
        </RoundedBox>
        {[-1, 1].map((sd) => (
          <RoundedBox key={sd} args={[60, 110, backH - 120]} radius={20} smoothness={3} position={[sd * (outerW / 2 - 40), -5, backH / 2 + 20]} castShadow>
            <meshStandardMaterial color={bolster} map={fabric} roughness={0.95} />
          </RoundedBox>
        ))}
        {Array.from({ length: bench ? 1 : headrests }, (_, i) => {
          const n = bench ? 1 : headrests;
          const hx = -outerW / 2 + (outerW / n) * (i + 0.5);
          return (
            <group key={i}>
              <RoundedBox args={[Math.min(270, outerW / n - 60), 100, 190]} radius={40} smoothness={4} position={[hx, -45, backH + 160]} castShadow>
                <meshStandardMaterial color={bolster} map={fabric} roughness={0.95} />
              </RoundedBox>
              {[-60, 60].map((o) => (
                <mesh key={o} position={[hx + o, -45, backH + 35]}>
                  <cylinderGeometry args={[7, 7, 80, 8]} />
                  <meshStandardMaterial color="#a7adb4" metalness={0.8} roughness={0.3} />
                </mesh>
              ))}
            </group>
          );
        })}
      </group>
      {bench && (
        <group>
          {/* Umgeklappte Mittellehne als Tisch (graue Kunststoffplatte) */}
          <RoundedBox args={[midW - 30, 470, 70]} radius={22} smoothness={3} position={[midCx, y0 + 360, cushionTop + 35]} castShadow>
            <meshStandardMaterial color="#141517" roughness={0.5} />
          </RoundedBox>
          <RoundedBox args={[midW - 60, 440, 8]} radius={4} smoothness={2} position={[midCx, y0 + 365, cushionTop + 72]}>
            <meshStandardMaterial color="#6f7276" roughness={0.6} />
          </RoundedBox>
        </group>
      )}
    </group>
  );
}

/** Fahrerhaus: Fahrersitz, Doppelbank, Armaturenbrett, Lenkrad, Mittelkonsole. */
export function CabInterior({ geometry, d }: { geometry: VehicleGeometry; d: VanDims | null }) {
  const drv = geometry.solids.find((s) => s.id === "seat-driver");
  const bench = geometry.solids.find((s) => s.id === "seat-passenger");
  const dash = geometry.solids.find((s) => s.id === "dashboard");
  const floorZ = -160;
  const dashGeo = useMemo(() => {
    if (!dash) return null;
    const yR = dash.matrix.elements[13]!; // Rückseite Armaturentafel (Y)
    const yF = d ? Math.min(d.wsBase[0] - 30, yR + dash.size.y) : yR + dash.size.y;
    const zTop = d ? Math.min(d.wsBase[1] - 20, dash.matrix.elements[14]! + dash.size.z) : dash.matrix.elements[14]! + dash.size.z;
    const s = new Shape();
    s.moveTo(yR, floorZ);
    s.lineTo(yR, 200);
    s.quadraticCurveTo(yR - 60, 260, yR - 110, 330);
    s.lineTo(yR - 150, zTop - 110);
    s.quadraticCurveTo(yR - 150, zTop, yR - 40, zTop);
    s.lineTo(yF, zTop);
    s.lineTo(yF, floorZ);
    const hw = geometry.dims.W / 2;
    const g = new ExtrudeGeometry(s, { depth: hw * 2, bevelEnabled: true, bevelThickness: 20, bevelSize: 20, bevelOffset: -20, bevelSegments: 3, curveSegments: 12 });
    g.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)));
    g.translate(-hw, 0, 0);
    return { g, yR, zTop };
  }, [dash, d, geometry.dims.W]);
  useEffect(() => () => dashGeo?.g.dispose(), [dashGeo]);
  if (!drv || !bench) return null;
  const sx0 = drv.matrix.elements[12]!;
  const sy0 = drv.matrix.elements[13]!;
  const bx0 = bench.matrix.elements[12]!;
  const driverX = sx0 + drv.size.x / 2;
  return (
    <group>
      <Seat x0={sx0} x1={sx0 + drv.size.x} y0={sy0 + 60} headrests={1} floorZ={floorZ} />
      <Seat x0={bx0} x1={bx0 + bench.size.x} y0={sy0 + 60} headrests={2} floorZ={floorZ} bench />
      {/* Dachhimmel (grauer Filz) mit Ablage – endet hinter der Frontscheibe (nicht durchs Dach ragen) */}
      {d && (
        <>
          <Box min={[-d.hw + 90, sy0 - 60, Math.min(geometry.dims.H, d.zr - 60) - 30]} max={[d.hw - 90, d.wsTop[0] - 320, Math.min(geometry.dims.H, d.zr - 60) - 8]} color="#8e8f8d" rough={1} />
          <Box min={[-d.hw + 200, d.wsTop[0] - 560, Math.min(geometry.dims.H, d.zr - 60) - 120]} max={[d.hw - 200, d.wsTop[0] - 330, Math.min(geometry.dims.H, d.zr - 60) - 30]} color="#9a9b98" rough={1} />
        </>
      )}
      {dashGeo && (
        <group>
          <mesh geometry={dashGeo.g} castShadow receiveShadow>
            <meshStandardMaterial color="#3a3e44" roughness={0.85} />
          </mesh>
          {/* Instrumententräger */}
          <Box min={[driverX - 170, dashGeo.yR - 120, dashGeo.zTop - 10]} max={[driverX + 170, dashGeo.yR + 80, dashGeo.zTop + 90]} color="#25282c" rough={0.7} />
          {/* Mittelbildschirm */}
          <mesh position={[60, dashGeo.yR - 135, dashGeo.zTop - 70]} rotation={[0.25, 0, 0]}>
            <boxGeometry args={[230, 14, 140]} />
            <meshStandardMaterial color="#0f1418" roughness={0.15} metalness={0.3} emissive="#1b3a52" emissiveIntensity={0.35} />
          </mesh>
          {/* Mittelkonsole + Schalthebel */}
          <Box min={[-70, dashGeo.yR - 260, floorZ]} max={[170, dashGeo.yR, 220]} color="#2f3237" rough={0.8} />
          <mesh position={[40, dashGeo.yR - 200, 300]}>
            <cylinderGeometry args={[10, 10, 160, 10]} />
            <meshStandardMaterial color="#1b1d20" />
          </mesh>
          <mesh position={[40, dashGeo.yR - 200, 385]}>
            <sphereGeometry args={[30, 16, 12]} />
            <meshStandardMaterial color="#1b1d20" roughness={0.5} />
          </mesh>
          {/* Lenkrad mit Lenksäule */}
          <group position={[driverX, dashGeo.yR - 330, dashGeo.zTop - 60]} rotation={[-1.1, 0, 0]}>
            <mesh castShadow>
              <torusGeometry args={[185, 20, 14, 48]} />
              <meshStandardMaterial color="#1d1f22" roughness={0.6} />
            </mesh>
            <mesh>
              <cylinderGeometry args={[70, 70, 50, 24]} />
              <meshStandardMaterial color="#26292d" roughness={0.6} />
            </mesh>
            {[0, (2 * Math.PI) / 3, (4 * Math.PI) / 3].map((a) => (
              <mesh key={a} position={[Math.cos(a - Math.PI / 2) * 110, 0, Math.sin(a - Math.PI / 2) * 110]} rotation={[0, -(a - Math.PI / 2), Math.PI / 2]}>
                <boxGeometry args={[30, 140, 18]} />
                <meshStandardMaterial color="#26292d" roughness={0.6} />
              </mesh>
            ))}
            <mesh position={[0, -150, 0]}>
              <cylinderGeometry args={[35, 45, 260, 16]} />
              <meshStandardMaterial color="#202326" roughness={0.7} />
            </mesh>
          </group>
        </group>
      )}
      {/* Fahrerhausboden (tiefer als Laderaumboden) */}
      <Box min={[-geometry.dims.W / 2, sy0 - 100, floorZ - 20]} max={[geometry.dims.W / 2, dashGeo ? dashGeo.yR + 200 : sy0 + 900, floorZ]} color="#2b2e33" rough={0.95} />
    </group>
  );
}

