import { useEffect, useMemo } from "react";
import { BackSide, BufferGeometry, CanvasTexture, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Matrix4, MeshStandardMaterial, RepeatWrapping, Shape, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { VehicleGeometry } from "../vehicle/geometry";
import type { ResolvedMeasurement } from "../vehicle/types";
import { windowHolePatch } from "./windowModel";

/**
 * Laderaum wie im Original (Proace City / Berlingo-Plattform, nach Fotos):
 * weiß lackierter Stahlboden mit Längssicken und runden Prägungen, Verzurrösen,
 * Radkästen mit fächerförmigen Rippen, untere schwarze Kunststoffverkleidung mit Rillen,
 * weiße Blechwände mit Säulen und Erleichterungslöchern, Dach mit Querspriegeln,
 * schwarze Ladekantenleiste mit Schließbügeln. Alle Maße in mm (Fahrzeugkoordinaten).
 * Darstellung – die Planungsmaße (Boden Z = 0, Wände, Radkästen) bleiben unverändert.
 */

const RIB_H = 7; // Sickenhöhe Boden

/** Höhenprofil des Bodens: 0 = Sickenoberkante (Planungsboden), Fläche dazwischen -RIB_H. */
function floorHeight(x: number, y: number, hw: number, L: number): number {
  const ss = (a: number, b: number, v: number) => {
    const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  const mid = L * 0.5;
  let h = -RIB_H;
  // Längssicken in zwei Feldern (hinten / vorne), Teilung 92 mm, Oberseite 46 mm, Flanken 14 mm
  const fields: [number, number][] = [
    [215, mid - 95],
    [mid + 95, L - 215],
  ];
  const ax = Math.abs(x);
  if (ax < hw - 110) {
    const P = 92;
    const u = (((x + P / 2) % P) + P) % P - P / 2; // -P/2 … P/2 um die Sickenmitte
    for (const [y0, y1] of fields) {
      if (y < y0 - 40 || y > y1 + 40) continue;
      // abgerundete Enden: Abstand zur Mittellinie bzw. zum Endkreis
      const endDist = Math.min(y - y0, y1 - y);
      const r = endDist >= 0 ? Math.abs(u) : Math.hypot(u, endDist);
      h = Math.max(h, -RIB_H + RIB_H * (1 - ss(23, 37, r)));
    }
  }
  // Runde Buckel in Querbändern (hinten, Mitte, vorne), abwechselnd auf und zwischen den Sicken
  const rows: [number, number][] = [
    [70, 0],
    [150, 0.5],
    [mid - 45, 0],
    [mid + 45, 0.5],
    [L - 150, 0.5],
    [L - 70, 0],
  ];
  if (ax < hw - 80)
    for (const [ry, off] of rows) {
      if (Math.abs(y - ry) > 24) continue;
      const P = 92;
      const u = (((x + P / 2 + off * P) % P) + P) % P - P / 2;
      const r = Math.hypot(u, y - ry);
      h = Math.max(h, -RIB_H + (RIB_H + 1) * (1 - ss(11, 21, r)));
    }
  return h;
}

function floorGeometry(hw: number, L: number): BufferGeometry {
  const nx = Math.ceil((2 * hw) / 9);
  const ny = Math.ceil(L / 14);
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= ny; j++) {
    const y = (L * j) / ny;
    for (let i = 0; i <= nx; i++) {
      const x = -hw + (2 * hw * i) / nx;
      pos.push(x, y, floorHeight(x, y, hw, L));
    }
  }
  const row = nx + 1;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * row + i;
      idx.push(a, a + 1, a + row + 1, a, a + row + 1, a + row);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Eingebrannte Verschattung: Täler und Flanken dunkler, Sickenkuppen hell – so sind die
  // Sicken auch bei weichem Licht gut zu sehen (wie auf dem Foto).
  const n = g.attributes.normal!;
  const col: number[] = [];
  for (let i = 0; i < n.count; i++) {
    const z = pos[i * 3 + 2]!;
    const up = Math.max(0, n.getZ(i));
    const t = Math.min(1, Math.max(0, (z + RIB_H) / RIB_H));
    const k = (0.8 + 0.2 * t) * (0.55 + 0.45 * up ** 6);
    col.push(k, k, k * 1.01);
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  return g;
}

/**
 * Radkasten-Buckel als glatte Blechprägung (wie im Original): oben gewölbt, zur Fahrzeugmitte
 * hin mit großem Radius abgerundet, auf der Innenseite fächerförmige Sicken um die Radmitte.
 * s = -1 links, +1 rechts. Vertex-Farben = eingebrannte Verschattung.
 */
function archGeometry(s: number, hw: number, Wa: number, ay0: number, ay1: number, aH: number): BufferGeometry {
  const D = hw - Wa / 2;
  const R = Math.min(70, D * 0.45);
  const yc = (ay0 + ay1) / 2;
  const rx = (ay1 - ay0) / 2;
  const e = 2 / 3.2; // Superellipse: oben flacher als ein Halbkreis
  const NT = 72;
  const ribs = 11;
  const prof = (th: number) => {
    const c = Math.cos(th);
    const sn = Math.sin(th);
    return [yc + rx * Math.sign(c) * Math.abs(c) ** e, aH * Math.abs(sn) ** e] as const;
  };
  // Querschnitt: [Abstand von der Wand, Verkleinerung des Profils (mm), Anteil Innenfläche 0…1]
  const cross: [number, number, number][] = [[-6, 0, -1]];
  for (let j = 0; j <= 3; j++) cross.push([((D - R) * j) / 3, 0, -1]);
  for (let j = 1; j <= 8; j++) {
    const f = (Math.PI / 2) * (j / 8);
    cross.push([D - R + R * Math.sin(f), R * (1 - Math.cos(f)), -1]);
  }
  for (let j = 1; j <= 16; j++) cross.push([D, R, j / 16]);
  const pos: number[] = [];
  const col: number[] = [];
  for (const [dx, shrink, t] of cross) {
    for (let i = 0; i <= NT; i++) {
      const th = (Math.PI * i) / NT;
      const [py, pz] = prof(th);
      const vy = py - yc;
      const vz = pz;
      const len = Math.hypot(vy, vz) || 1;
      let k = 1 - shrink / len;
      let rib = 0;
      if (t >= 0) {
        k *= 1 - 0.96 * t;
        // Fächersicken: Grate in gleichen Winkelabständen, zur Mitte und zum Rand hin auslaufend
        const ph = (th / Math.PI) * ribs - 0.5;
        const d = Math.abs(ph - Math.round(ph));
        const ridge = Math.exp(-((d / 0.11) ** 2));
        const fade = Math.min(1, Math.max(0, (t - 0.06) / 0.08)) * Math.min(1, Math.max(0, (0.58 - t) / 0.14));
        rib = th > 0.12 * Math.PI && th < 0.88 * Math.PI ? 7 * ridge * fade : 0;
      }
      const x = s * (hw - dx - rib);
      pos.push(x, yc + vy * k, vz * k + 0.5);
      col.push(0, 0, 0);
    }
  }
  const row = NT + 1;
  const idx: number[] = [];
  for (let j = 0; j < cross.length - 1; j++)
    for (let i = 0; i < NT; i++) {
      const a = j * row + i;
      if (s < 0) idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      else idx.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const n = g.attributes.normal!;
  for (let i = 0; i < n.count; i++) {
    const z = pos[i * 3 + 2]!;
    // Fuß der Prägung etwas dunkler (Kontaktschatten zum Boden), Seiten leicht abgedunkelt
    const k = (0.82 + 0.18 * Math.min(1, z / 60)) * (0.72 + 0.28 * Math.max(0, n.getZ(i) * 0.6 + 0.4));
    col[i * 3] = k;
    col[i * 3 + 1] = k;
    col[i * 3 + 2] = k * 1.01;
  }
  g.setAttribute("color", new Float32BufferAttribute(col, 3));
  return g;
}

/** Wandfläche (x fest) als Viereck in (y, z) mit Normale nach innen. */
function wallQuad(x: number, y0: number, y1: number, z0: number, z1: number, inwardSign: number): BufferGeometry {
  const g = new BufferGeometry();
  const p = [x, y0, z0, x, y1, z0, x, y1, z1, x, y0, z1];
  g.setAttribute("position", new Float32BufferAttribute(p, 3));
  g.setIndex(inwardSign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
  g.computeVertexNormals();
  return g;
}

/** Schräge Dacheinzugsfläche zwischen (xa, za) und (xb, zb) über y0…y1. */
function slopeQuad(xa: number, za: number, xb: number, zb: number, y0: number, y1: number, flip: boolean): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([xa, y0, za, xa, y1, za, xb, y1, zb, xb, y0, zb], 3));
  g.setIndex(flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** Rillenstruktur der Kunststoffverkleidung (Farbe + Relief). */
function liningTexture(): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = "#3a3a3a";
    ctx.fillRect(0, y + 22, 256, 3);
    ctx.fillStyle = "#b5b5b5";
    ctx.fillRect(0, y + 25, 256, 2);
  }
  // feine Narbung
  const img = ctx.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 18;
    img.data[i] = img.data[i]! + n;
    img.data[i + 1] = img.data[i + 1]! + n;
    img.data[i + 2] = img.data[i + 2]! + n;
  }
  ctx.putImageData(img, 0, 0);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

let mats: { floor: MeshStandardMaterial; underbody: MeshStandardMaterial; archPaint: MeshStandardMaterial; paint: MeshStandardMaterial; wall: MeshStandardMaterial; lining: MeshStandardMaterial; steel: MeshStandardMaterial; black: MeshStandardMaterial; hole: MeshStandardMaterial } | null = null;
function cargoMats() {
  if (mats) return mats;
  const bump = liningTexture();
  if (bump) bump.repeat.set(0.0025, 0.0025);
  const patch = windowHolePatch(new Matrix4());
  const wall = new MeshStandardMaterial({ color: "#eceeef", roughness: 0.42, metalness: 0.05, side: DoubleSide });
  wall.onBeforeCompile = patch;
  wall.customProgramCacheKey = () => "vf-wh";
  const lining = new MeshStandardMaterial({ color: "#2a2c30", roughness: 0.7, bumpMap: bump, bumpScale: 2, side: DoubleSide });
  lining.onBeforeCompile = patch;
  lining.customProgramCacheKey = () => "vf-wh";
  mats = {
    floor: new MeshStandardMaterial({ color: "#eceef0", roughness: 0.45, metalness: 0.05, vertexColors: true }),
    // Unterseite des Bodenblechs (Unterbodenschutz): von unten ist das Blech zu, keine Luft unter dem Bodenaufbau
    underbody: new MeshStandardMaterial({ color: "#3d4044", roughness: 0.85, metalness: 0.1, side: BackSide }),
    archPaint: new MeshStandardMaterial({ color: "#eceef0", roughness: 0.42, metalness: 0.05, vertexColors: true, side: DoubleSide }),
    paint: new MeshStandardMaterial({ color: "#eef0f1", roughness: 0.38, metalness: 0.08 }),
    wall,
    lining,
    steel: new MeshStandardMaterial({ color: "#b9bdc1", roughness: 0.3, metalness: 0.85 }),
    black: new MeshStandardMaterial({ color: "#121315", roughness: 0.6 }),
    hole: new MeshStandardMaterial({ color: "#3b3f44", roughness: 0.9 }),
  };
  return mats;
}

const noRaycast = () => {};

export function CargoInterior({ geometry, measurements, hidden, wallLined = false }: { geometry: VehicleGeometry; measurements: Map<string, ResolvedMeasurement>; hidden: { roof: boolean; wallLeft: boolean; wallRight: boolean; arches: boolean; rear: boolean }; wallLined?: boolean }) {
  const m = cargoMats();
  const { W, Wa, H, L } = geometry.dims;
  const hw = W / 2;
  const v = (id: string, fb: number) => measurements.get(id)?.value ?? fb;
  const zTaper = Math.min(v("body.wallTaperStartZ", 950), H - 1);
  const roofHw = Math.min(hw, v("body.roofWidth", W - 200) / 2);
  const sol = (id: string) => geometry.solids.find((s) => s.id === id);
  const archL = sol("arch-left");
  const side = sol("opening-side");
  const rWb = v("door.rearWidthBottom", 1240);
  const rDepth = v("door.rearPillarDepth", 60);
  const ay0 = archL ? archL.matrix.elements[13]! : 600;
  const ay1 = archL ? ay0 + archL.size.y : 1450;
  const aH = archL ? archL.size.z : 260;
  const d0 = side ? side.matrix.elements[13]! : L;
  const d1 = side ? d0 + side.size.y : L;
  const dH = side ? side.size.z : zTaper;
  const liningTop = Math.min(zTaper - 60, 640);

  const geos = useMemo(() => {
    const floor = floorGeometry(hw, L);
    // Wände (Innenseite): links durchgehend, rechts um die Schiebetüröffnung herum, darüber Dacheinzug
    const walls: BufferGeometry[] = [wallQuad(-hw, 0, L, 0, zTaper, 1)];
    if (d0 > 0) walls.push(wallQuad(hw, 0, d0, 0, zTaper, -1));
    if (dH < zTaper) walls.push(wallQuad(hw, d0, d1, dH, zTaper, -1));
    if (d1 < L) walls.push(wallQuad(hw, d1, L, 0, zTaper, -1));
    walls.push(slopeQuad(-hw, zTaper, -roofHw, H, 0, L, false), slopeQuad(hw, zTaper, roofHw, H, 0, L, true));
    const wall = mergeGeometries(walls.map((g) => g.toNonIndexed()))!;
    walls.forEach((g) => g.dispose());
    // Dach: weißes Blech mit Längsrillen, darunter Querspriegel (Hutprofil)
    const roofPanel = new BufferGeometry();
    roofPanel.setAttribute("position", new Float32BufferAttribute([-roofHw, 0, H, roofHw, 0, H, roofHw, L, H, -roofHw, L, H], 3));
    roofPanel.setIndex([0, 2, 1, 0, 3, 2]);
    roofPanel.computeVertexNormals();
    // Radkasten-Buckel (links/rechts) mit Rippen
    const archLeft = archGeometry(-1, hw, Wa, ay0, ay1, aH);
    const archRight = archGeometry(1, hw, Wa, ay0, ay1, aH);
    // Untere Verkleidung (Kontur mit Aussparung über dem Radkasten), je Seite
    const lining = (y0: number, y1: number, withArch: boolean): Shape => {
      const s = new Shape();
      s.moveTo(y0, 0);
      if (withArch && ay0 > y0 && ay1 < y1) {
        // Aussparung folgt der Radkastenkontur (Superellipse wie archGeometry) mit 6 mm Luft
        const yc = (ay0 + ay1) / 2;
        const rx = (ay1 - ay0) / 2 + 6;
        const e = 2 / 3.2;
        for (let i = 0; i <= 36; i++) {
          const th = Math.PI - (Math.PI * i) / 36;
          const c = Math.cos(th);
          s.lineTo(yc + rx * Math.sign(c) * Math.abs(c) ** e, (aH + 6) * Math.abs(Math.sin(th)) ** e);
        }
      }
      s.lineTo(y1, 0);
      s.lineTo(y1, liningTop);
      s.lineTo(y0, liningTop);
      s.lineTo(y0, 0);
      return s;
    };
    const liningGeo = (y0: number, y1: number, x: number, sgn: number) => {
      const g = new ExtrudeGeometry(lining(y0, y1, true), { depth: 6, bevelEnabled: true, bevelThickness: 3, bevelSize: 3, bevelOffset: -3, bevelSegments: 1, curveSegments: 10 });
      g.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(sgn, 0, 0)));
      g.translate(x, 0, 0);
      // UV aus Fahrzeugkoordinaten (y, z), damit die Rillen waagerecht liegen
      const pos = g.attributes.position!;
      const uv: number[] = [];
      for (let i = 0; i < pos.count; i++) uv.push(pos.getY(i), pos.getZ(i));
      g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
      return g;
    };
    const linL = liningGeo(rDepth + 10, L - 40, -hw + 2, 1);
    const linR = d0 > rDepth + 80 ? liningGeo(rDepth + 10, d0 - 30, hw - 2, -1) : null;
    return { floor, wall, roofPanel, archLeft, archRight, linL, linR };
  }, [hw, L, zTaper, roofHw, H, d0, d1, dH, ay0, ay1, aH, Wa, liningTop, rDepth]);
  useEffect(() => () => Object.values(geos).forEach((g) => g?.dispose()), [geos]);

  // Säulen (Hutprofile) in den Seitenwänden und Querspriegel im Dach
  const pillarsY = [Math.min(d0 - 50, L * 0.38), L * 0.66, L - 60].filter((y) => y > 200);
  const bowsY = [L * 0.18, L * 0.45, L * 0.72, L * 0.95];
  const lashing = [
    [-1, 160],
    [1, 160],
    [-1, ay1 + 120],
    [1, ay1 + 120],
    [-1, L - 140],
    [1, L - 140],
  ] as const;
  const slopeLen = Math.hypot(hw - roofHw, H - zTaper);
  const slopeAng = Math.atan2(hw - roofHw, H - zTaper);

  return (
    <group>
      {/* Boden mit Sicken und Prägungen */}
      <mesh geometry={geos.floor} material={m.floor} receiveShadow raycast={noRaycast} />
      <mesh geometry={geos.floor} material={m.underbody} position={[0, 0, -2]} raycast={noRaycast} />
      {/* Verzurrösen */}
      {lashing.map(([s, y], i) => (
        <group key={i} position={[s * (hw - 70), y, -RIB_H]}>
          <mesh material={m.steel} raycast={noRaycast}>
            <cylinderGeometry args={[30, 34, 4, 20]} />
          </mesh>
          <mesh material={m.steel} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 4]} raycast={noRaycast}>
            <torusGeometry args={[20, 4, 8, 20]} />
          </mesh>
        </group>
      ))}
      {/* Ladekante: schwarze Kunststoffleiste mit Schließbügeln */}
      <mesh position={[0, -25, -RIB_H - 1]} material={m.paint} raycast={noRaycast}>
        <boxGeometry args={[rWb, 60, 12]} />
      </mesh>
      <mesh position={[0, -30, 2]} material={m.black} raycast={noRaycast}>
        <boxGeometry args={[56, 26, 10]} />
      </mesh>
      <mesh position={[110, -22, 0]} material={m.black} raycast={noRaycast}>
        <boxGeometry args={[36, 18, 6]} />
      </mesh>
      {/* Wände + Dacheinzug (weißes Blech, Fenster ausgespart) */}
      {(!hidden.wallLeft || !hidden.wallRight) && <mesh geometry={geos.wall} material={m.wall} receiveShadow raycast={noRaycast} />}
      {!hidden.wallLeft && !wallLined && <mesh geometry={geos.linL} material={m.lining} raycast={noRaycast} />}
      {!hidden.wallRight && !wallLined && geos.linR && <mesh geometry={geos.linR} material={m.lining} raycast={noRaycast} />}
      {/* Wandsäulen mit Erleichterungslöchern */}
      {!wallLined && [-1, 1].flatMap((s) =>
        pillarsY
          .filter((y) => s < 0 || y < d0 - 40 || y > d1 + 40)
          .map((y) => (
            <group key={`${s}-${y}`} visible={s < 0 ? !hidden.wallLeft : !hidden.wallRight}>
              <mesh position={[s * (hw - 14), y, (liningTop + zTaper) / 2]} material={m.wall} raycast={noRaycast}>
                <boxGeometry args={[28, 70, zTaper - liningTop]} />
              </mesh>
              {[0.3, 0.7].map((k) => (
                <mesh key={k} position={[s * (hw - 29), y, liningTop + (zTaper - liningTop) * k]} rotation={[0, (-s * Math.PI) / 2, 0]} material={m.hole} raycast={noRaycast}>
                  <circleGeometry args={[16, 16]} />
                </mesh>
              ))}
            </group>
          )),
      )}
      {/* Heckpfosten innen: weißes Blech mit Langlöchern (wie im Original) */}
      {[-1, 1].map((sg) => (
        <group key={sg} visible={sg < 0 ? !hidden.wallLeft : !hidden.wallRight}>
          <mesh position={[sg * (rWb / 2 + (hw - rWb / 2) / 2), rDepth / 2 + 5, zTaper / 2]} material={m.wall} raycast={noRaycast}>
            <boxGeometry args={[hw - rWb / 2, rDepth + 10, zTaper]} />
          </mesh>
          {[0.22, 0.42, 0.62, 0.8].map((k) => (
            <mesh key={k} position={[sg * (rWb / 2 + (hw - rWb / 2) / 2), -1, zTaper * k]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1.8, 1]} material={m.hole} raycast={noRaycast}>
              <circleGeometry args={[9, 14]} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Radkästen: gewölbte Blechprägung mit Fächersicken */}
      {!hidden.arches && (
        <>
          <mesh geometry={geos.archLeft} material={m.archPaint} castShadow receiveShadow raycast={noRaycast} />
          <mesh geometry={geos.archRight} material={m.archPaint} castShadow receiveShadow raycast={noRaycast} />
        </>
      )}
      {/* Dach mit Querspriegeln */}
      {!hidden.roof && (
        <group>
          <mesh geometry={geos.roofPanel} material={m.wall} raycast={noRaycast} />
          {Array.from({ length: Math.floor((2 * roofHw) / 160) }, (_, i) => -roofHw + 80 + i * 160).map((x) => (
            <mesh key={x} position={[x, L / 2, H - 4]} material={m.wall} raycast={noRaycast}>
              <boxGeometry args={[34, L - 120, 8]} />
            </mesh>
          ))}
          {bowsY.map((y) => (
            <group key={y}>
              <mesh position={[0, y, H - 22]} material={m.wall} castShadow raycast={noRaycast}>
                <boxGeometry args={[2 * roofHw, 64, 44]} />
              </mesh>
              {[-1, 1].map((s) => (
                <mesh key={s} position={[s * (roofHw + (hw - roofHw) / 2) - s * 18, y, (zTaper + H) / 2 - 10]} rotation={[0, s * slopeAng, 0]} material={m.wall} raycast={noRaycast}>
                  <boxGeometry args={[40, 64, slopeLen]} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}
    </group>
  );
}

