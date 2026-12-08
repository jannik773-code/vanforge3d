import { useEffect, useMemo } from "react";
import { BackSide, BufferGeometry, DoubleSide, FrontSide, EdgesGeometry, ExtrudeGeometry, Float32BufferAttribute, Matrix4, Shape, ShapeGeometry, Vector3 } from "three";
import { Line, RoundedBox } from "@react-three/drei";
import type { ResolvedMeasurement } from "../vehicle/types";
import type { VehicleGeometry } from "../vehicle/geometry";
import { textureFor } from "./materialLook";

/**
 * Anschauliches Fahrzeugmodell (Außenhaut, Räder, Scheiben, Leuchten, Dachträger, Fahrerhaus).
 *
 * WICHTIG: Reine Darstellung. Die Kollisionsprüfung nutzt ausschließlich die Fahrzeug-Festkörper
 * aus vehicle/geometry.ts. Lage und Größe stammen aus den bestätigten Außenmaßen (Länge, Breite,
 * Höhe, Radstand, Überhänge, Ladekantenhöhe); Konturen (Haube, Scheibe, Leuchten) sind nach
 * Fotos GESCHÄTZT und nicht maßgeblich.
 */

type M = Map<string, ResolvedMeasurement>;

export interface VanDims {
  y0: number; // Heckstoßfänger (Y)
  y1: number; // Front (Y)
  zg: number; // Fahrbahn (Z)
  zr: number; // Dach außen (Z)
  hw: number; // halbe Außenbreite
  rearAxle: number;
  frontAxle: number;
  wheelR: number;
  wsBase: [number, number]; // Scheibenfuß (y, z)
  wsTop: [number, number]; // Scheibenoberkante (y, z)
}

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
    wsBase: [frontAxle - 100, zg + 1200],
    wsTop: [frontAxle - 510, zg + height - 45],
  };
}

/** Seitenprofil (Y, Z) der Karosserie mit Radausschnitten. */
function profileShape(d: VanDims): Shape {
  const { y0, y1, zg, zr, rearAxle, frontAxle } = d;
  const s = new Shape();
  const zb = zg + 230; // Unterkante Schweller
  const archR = 395;
  const ac = zg + d.wheelR;
  const dz = zb - ac;
  const dy = Math.sqrt(Math.max(0, archR * archR - dz * dz));
  const a0 = Math.atan2(dz, -dy);
  const a1 = Math.atan2(dz, dy);
  s.moveTo(y0 + 50, zb);
  s.lineTo(rearAxle - dy, zb);
  s.absarc(rearAxle, ac, archR, a0, a1, true);
  s.lineTo(frontAxle - dy, zb);
  s.absarc(frontAxle, ac, archR, a0, a1, true);
  s.lineTo(y1 - 90, zb - 10);
  s.quadraticCurveTo(y1 - 5, zb, y1, zg + 420);
  s.lineTo(y1 - 8, zg + 700);
  s.quadraticCurveTo(y1 - 30, zg + 930, y1 - 260, zg + 990);
  s.lineTo(d.wsBase[0], d.wsBase[1]);
  s.lineTo(d.wsTop[0], d.wsTop[1]);
  s.quadraticCurveTo(d.wsTop[0] - 90, zr, d.wsTop[0] - 260, zr);
  s.lineTo(y0 + 140, zr);
  s.quadraticCurveTo(y0 + 15, zr - 5, y0 + 10, zr - 150);
  s.lineTo(y0, zb + 120);
  s.quadraticCurveTo(y0, zb, y0 + 50, zb);
  return s;
}

/** Breite der Außenhaut in Abhängigkeit von Höhe/Länge (Dacheinzug, schmalere Haube). */
function halfWidthAt(d: VanDims, y: number, z: number): number {
  const belt = d.zg + 1050;
  const t = Math.min(1, Math.max(0, (z - belt) / (d.zr - belt)));
  let f = 1 - 0.11 * t * t;
  const noseStart = d.frontAxle + 250;
  if (y > noseStart) f *= 1 - 0.07 * ((y - noseStart) / (d.y1 - noseStart)) ** 2;
  return d.hw * f;
}

/** Breite des Radhauses (Ausschnitt nur außen, nicht quer durch das Fahrzeug). */
const WHEELHOUSE = 270;

function useBodyGeometry(d: VanDims) {
  return useMemo(() => {
    const bevel = 55;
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
      bevelSegments: 5,
      curveSegments: 24,
    });
    const zb = d.zg + 230;
    const archR = 395;
    const ac = d.zg + d.wheelR;
    const onArch = (u: number, v: number) => v > zb + 0.5 && [d.rearAxle, d.frontAxle].some((ax) => Math.abs(Math.hypot(u - ax, v - ac) - archR) < 3);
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
      pos.setXYZ(i, xr * halfWidthAt(d, u, v), u, v);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    return g;
  }, [d]);
}

/** Fläche in (Y, Z) auf die Fahrzeugseite projizieren (Scheiben, Fugen). */
function sideGeometry(d: VanDims, pts: [number, number][], side: 1 | -1, out = 4): BufferGeometry {
  const shape = new Shape(pts.map(([y, z]) => ({ x: y, y: z }) as never));
  const g = new ShapeGeometry(shape);
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getX(i);
    const z = pos.getY(i);
    pos.setXYZ(i, side * (halfWidthAt(d, y, z) + out), y, z);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

function quad(a: Vector3, b: Vector3, c: Vector3, e: Vector3): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([a, b, c, a, c, e].flatMap((p) => [p.x, p.y, p.z]), 3));
  g.computeVertexNormals();
  return g;
}

const PAINT = "#f3f4f5";
const TRIM = "#2b2e33";
const GLASS = "#22303d";

function Wheel({ x, y, z, r }: { x: number; y: number; z: number; r: number }) {
  const side = Math.sign(x) || 1;
  const rubber = textureFor("textile", "#2a2c30");
  const cyl: [number, number, number] = [0, 0, Math.PI / 2];
  return (
    <group position={[x, y, z]}>
      <mesh castShadow rotation={cyl}>
        <cylinderGeometry args={[r, r, 205, 40]} />
        <meshStandardMaterial color="#1e2023" roughness={0.92} map={rubber} />
      </mesh>
      <mesh position={[side * 100, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[r - 45, 40, 10, 40]} />
        <meshStandardMaterial color="#1b1d20" roughness={0.9} />
      </mesh>
      {/* Stahlfelge schwarz (wie Fahrzeug des Nutzers) */}
      <mesh position={[side * 96, 0, 0]} rotation={cyl}>
        <cylinderGeometry args={[r * 0.63, r * 0.63, 14, 36]} />
        <meshStandardMaterial color="#2d3035" roughness={0.45} metalness={0.6} />
      </mesh>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i / 8) * Math.PI * 2;
        return (
          <mesh key={i} position={[side * 104, Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42]} rotation={cyl}>
            <cylinderGeometry args={[22, 22, 4, 12]} />
            <meshStandardMaterial color="#121315" roughness={0.8} />
          </mesh>
        );
      })}
      <mesh position={[side * 106, 0, 0]} rotation={cyl}>
        <cylinderGeometry args={[55, 55, 10, 20]} />
        <meshStandardMaterial color="#3a3e44" roughness={0.4} metalness={0.7} />
      </mesh>
    </group>
  );
}

function Box({ min, max, color, opacity = 1, rough = 0.6, metal = 0 }: { min: [number, number, number]; max: [number, number, number]; color: string; opacity?: number; rough?: number; metal?: number }) {
  return (
    <mesh position={[(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]} castShadow={opacity > 0.9}>
      <boxGeometry args={[max[0] - min[0], max[1] - min[1], max[2] - min[2]]} />
      <meshStandardMaterial color={color} roughness={rough} metalness={metal} transparent={opacity < 1} opacity={opacity} depthWrite={opacity > 0.6} />
    </mesh>
  );
}

export function VanExterior({ d, xray }: { d: VanDims; xray: boolean }) {
  const body = useBodyGeometry(d);
  useEffect(() => () => body.dispose(), [body]);
  const { y0, y1, zg, zr, hw, frontAxle } = d;
  const beltZ = zg + 1150;
  const bPillarY = frontAxle - 1530;
  const glass = useMemo(() => {
    const win: [number, number][] = [
      [bPillarY + 60, beltZ],
      [d.wsBase[0] - 170, beltZ - 10],
      [d.wsTop[0] + 15, zr - 95],
      [bPillarY + 60, zr - 95],
    ];
    const l = sideGeometry(d, win, -1, 6);
    const r = sideGeometry(d, win, 1, 6);
    const [by, bz] = d.wsBase;
    const [ty, tz] = d.wsTop;
    const wb = halfWidthAt(d, by, bz) - 70;
    const wt = halfWidthAt(d, ty, tz) - 90;
    const n = new Vector3(0, tz - bz, -(ty - by)).normalize().multiplyScalar(-6);
    const ws = quad(new Vector3(-wb, by - 15, bz + 20).add(n), new Vector3(wb, by - 15, bz + 20).add(n), new Vector3(wt, ty + 10, tz - 15).add(n), new Vector3(-wt, ty + 10, tz - 15).add(n));
    return { l, r, ws };
  }, [d, bPillarY, beltZ, zr]);
  useEffect(() => () => [glass.l, glass.r, glass.ws].forEach((g) => g.dispose()), [glass]);
  // Fugen: Hecktüren (60/40), Schiebetür rechts, Fahrertüren
  const seam = (pts: [number, number][], side: 1 | -1): [number, number, number][] => pts.map(([y, z]) => [side * (halfWidthAt(d, y, z) + 3), y, z]);
  const doorBottom = zg + 230;
  const slideFront = bPillarY - 20;
  const slideRear = slideFront - 960;
  const opacity = xray ? 0.05 : 0.16;
  const contour = useMemo(() => new EdgesGeometry(body, 28), [body]);
  const silhouette = useMemo(() => profileShape(d).getPoints(16).map((p) => [p.x, p.y] as [number, number]), [d]);
  useEffect(() => () => contour.dispose(), [contour]);
  return (
    <group>
      {/* Schnittansicht: Innenseiten der Karosserie deckend (die zugewandte Wand entfällt automatisch),
          die zugewandte Außenhaut nur als zarte Hülle – so bleibt der Ausbau aus jedem Blickwinkel sichtbar. */}
      <mesh geometry={body} receiveShadow renderOrder={1}>
        <meshStandardMaterial color="#dfe2e6" roughness={0.7} side={BackSide} transparent={xray} opacity={xray ? 0.15 : 1} depthWrite={!xray} />
      </mesh>
      <mesh geometry={body} castShadow={!xray} renderOrder={2}>
        <meshPhysicalMaterial color={PAINT} roughness={0.25} metalness={0.05} clearcoat={1} clearcoatRoughness={0.15} transparent opacity={opacity} depthWrite={false} side={FrontSide} envMapIntensity={0.9} />
      </mesh>
      {/* Silhouette beidseitig – macht die Fahrzeugform auch bei transparenter Haut gut lesbar */}
      {[1, -1].map((side) => (
        <Line key={`sil${side}`} points={silhouette.map(([y, z]) => [side * (halfWidthAt(d, y, z) + 2), y, z] as [number, number, number])} color="#6f7780" lineWidth={1.6} transparent opacity={xray ? 0.4 : 0.9} />
      ))}
      <lineSegments geometry={contour} renderOrder={4}>
        <lineBasicMaterial color="#9ba3ab" transparent opacity={xray ? 0.35 : 0.8} />
      </lineSegments>
      {/* Seitenscheiben vorn, Windschutzscheibe */}
      {[glass.l, glass.r, glass.ws].map((g, i) => (
        <mesh key={i} geometry={g} renderOrder={3}>
          <meshPhysicalMaterial color={GLASS} roughness={0.05} metalness={0.2} transparent opacity={xray ? 0.15 : 0.55} side={DoubleSide} depthWrite={false} />
        </mesh>
      ))}
      {/* Fugen */}
      {/* Hecktüren 60/40: Teilung rechts der Mitte */}
      <Line points={[[hw * 0.18, y0 - 3, zg + 540], [hw * 0.18, y0 - 3, zr - 120]]} color="#7d848c" lineWidth={1} />
      {[1, -1].map((side) => (
        <group key={side}>
          <Line points={seam([[bPillarY, doorBottom], [bPillarY, zr - 60]], side as 1 | -1)} color="#8a9198" lineWidth={1} />
          <Line points={seam([[frontAxle - 380, doorBottom + 60], [frontAxle - 400, beltZ - 40]], side as 1 | -1)} color="#8a9198" lineWidth={1} />
        </group>
      ))}
      <Line points={seam([[slideRear, doorBottom], [slideRear, zr - 70], [slideFront, zr - 70]], 1)} color="#8a9198" lineWidth={1} />
      {/* Stoßfänger, Schutzleisten, Grill */}
      <Box min={[-hw + 30, y0 - 25, zg + 230]} max={[hw - 30, y0 + 90, zg + 520]} color={TRIM} rough={0.85} />
      <Box min={[-hw + 40, y1 - 160, zg + 200]} max={[hw - 40, y1 + 10, zg + 480]} color={TRIM} rough={0.85} />
      <Box min={[-hw * 0.42, y1 - 30, zg + 520]} max={[hw * 0.42, y1 + 4, zg + 690]} color="#16181b" rough={0.6} />
      {[1, -1].map((side) => (
        <group key={`s${side}`}>
          <Box min={side > 0 ? [hw - 6, frontAxle - 2190, zg + 400] : [-hw - 10, frontAxle - 2190, zg + 400]} max={side > 0 ? [hw + 10, frontAxle - 630, zg + 570] : [-hw + 6, frontAxle - 630, zg + 570]} color={TRIM} rough={0.85} />
          {/* Rückleuchten */}
          <Box min={side > 0 ? [hw - 120, y0 - 6, zg + 680] : [-hw + 10, y0 - 6, zg + 680]} max={side > 0 ? [hw - 10, y0 + 40, zg + 1130] : [-hw + 120, y0 + 40, zg + 1130]} color="#b3121c" rough={0.2} />
          {/* Scheinwerfer */}
          <mesh position={[side * (hw - 200), y1 - 120, zg + 840]} rotation={[0.55, 0, 0]}>
            <boxGeometry args={[300, 130, 110]} />
            <meshPhysicalMaterial color="#dfe6ee" roughness={0.05} metalness={0.3} transparent opacity={0.85} />
          </mesh>
          {/* Außenspiegel */}
          <Box min={side > 0 ? [hw + 10, frontAxle - 600, beltZ - 50] : [-hw - 180, frontAxle - 600, beltZ - 50]} max={side > 0 ? [hw + 180, frontAxle - 490, beltZ + 140] : [-hw - 10, frontAxle - 490, beltZ + 140]} color={TRIM} rough={0.7} />
        </group>
      ))}
      <Box min={[-150, y0 - 4, zr - 80]} max={[150, y0 + 30, zr - 35]} color="#8c1018" rough={0.3} />
      {/* Dachträger (wie Fahrzeug des Nutzers): drei Querträger */}
      {[y0 + 690, y0 + 1290, y0 + 2500].map((y) => (
        <group key={y}>
          <Box min={[-hw + 60, y - 22, zr + 60]} max={[hw - 60, y + 22, zr + 88]} color="#5a6067" rough={0.35} metal={0.7} />
          {[1, -1].map((side) => (
            <Box key={side} min={side > 0 ? [hw - 150, y - 50, zr - 5] : [-hw + 60, y - 50, zr - 5]} max={side > 0 ? [hw - 60, y + 50, zr + 62] : [-hw + 150, y + 50, zr + 62]} color="#2a2d31" rough={0.8} />
          ))}
        </group>
      ))}
      {/* Räder */}
      {[d.rearAxle, frontAxle].flatMap((y) => [1, -1].map((side) => <Wheel key={`${y}${side}`} x={side * (hw - 120)} y={y} z={zg + d.wheelR} r={d.wheelR} />))}
    </group>
  );
}

/** Sitz in einem Hüllquader (Fahrzeugkoordinaten, Lehne bei y0, Blick nach +Y). */
function Seat({ x0, x1, y0, headrests, floorZ }: { x0: number; x1: number; y0: number; headrests: number; floorZ: number }) {
  const fabric = textureFor("textile", "#ffffff");
  const w = x1 - x0;
  const cx = (x0 + x1) / 2;
  const cushionTop = 130;
  const backH = 600;
  const tilt = 0.2;
  return (
    <group>
      {/* Sitzkonsole */}
      <Box min={[cx - w / 2 + 60, y0 + 160, floorZ]} max={[cx + w / 2 - 60, y0 + 560, cushionTop - 110]} color="#2a2d31" rough={0.7} />
      {/* Sitzfläche */}
      <RoundedBox args={[w, 500, 110]} radius={40} smoothness={4} position={[cx, y0 + 380, cushionTop - 55]} castShadow>
        <meshStandardMaterial color="#4a5058" map={fabric} roughness={0.95} />
      </RoundedBox>
      {/* Lehne, leicht nach hinten geneigt */}
      <group position={[cx, y0 + 150, cushionTop - 20]} rotation={[-tilt, 0, 0]}>
        <RoundedBox args={[w - 10, 120, backH]} radius={45} smoothness={4} position={[0, -40, backH / 2]} castShadow>
          <meshStandardMaterial color="#4a5058" map={fabric} roughness={0.95} />
        </RoundedBox>
        {Array.from({ length: headrests }, (_, i) => {
          const hx = -w / 2 + (w / headrests) * (i + 0.5);
          return (
            <group key={i}>
              <RoundedBox args={[Math.min(260, w / headrests - 60), 90, 170]} radius={35} smoothness={4} position={[hx, -45, backH + 150]} castShadow>
                <meshStandardMaterial color="#4a5058" map={fabric} roughness={0.95} />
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
      <Seat x0={bx0} x1={bx0 + bench.size.x} y0={sy0 + 60} headrests={2} floorZ={floorZ} />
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

