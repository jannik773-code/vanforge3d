import { useEffect, useMemo } from "react";
import { BufferGeometry, CanvasTexture, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Matrix4, MeshStandardMaterial, RepeatWrapping, Shape, Vector3 } from "three";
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
    [230, mid - 110],
    [mid + 110, L - 230],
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
  // Runde Prägungen (Näpfe) in Querreihen: hinten, Mitte, vorne
  const rows = [115, mid, L - 120];
  for (const ry of rows) {
    if (Math.abs(y - ry) > 26) continue;
    const P = 92;
    const u = (((x + P / 2 + P / 2) % P) + P) % P - P / 2;
    if (ax > hw - 70) continue;
    const r = Math.hypot(u, y - ry);
    if (r < 20) h = -RIB_H - 4 * (1 - ss(10, 20, r));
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

/** Radkasten-Buckel: Profil (y, z), quer in x extrudiert. */
function archShape(y0: number, y1: number, h: number): Shape {
  const s = new Shape();
  const len = y1 - y0;
  const r = Math.min(h * 0.95, len * 0.32);
  s.moveTo(y0, 0);
  s.lineTo(y0 + 10, h - r);
  s.quadraticCurveTo(y0 + 20, h, y0 + r + 10, h);
  s.lineTo(y1 - r - 10, h);
  s.quadraticCurveTo(y1 - 20, h, y1 - 10, h - r);
  s.lineTo(y1, 0);
  s.lineTo(y0, 0);
  return s;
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

let mats: { paint: MeshStandardMaterial; wall: MeshStandardMaterial; lining: MeshStandardMaterial; steel: MeshStandardMaterial; black: MeshStandardMaterial; hole: MeshStandardMaterial } | null = null;
function cargoMats() {
  if (mats) return mats;
  const bump = liningTexture();
  if (bump) bump.repeat.set(0.004, 0.004);
  const patch = windowHolePatch(new Matrix4());
  const wall = new MeshStandardMaterial({ color: "#eceeef", roughness: 0.42, metalness: 0.05, side: DoubleSide });
  wall.onBeforeCompile = patch;
  wall.customProgramCacheKey = () => "vf-wh";
  const lining = new MeshStandardMaterial({ color: "#1b1d20", roughness: 0.78, bumpMap: bump, bumpScale: 1.2, side: DoubleSide });
  lining.onBeforeCompile = patch;
  lining.customProgramCacheKey = () => "vf-wh";
  mats = {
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

export function CargoInterior({ geometry, measurements, hidden }: { geometry: VehicleGeometry; measurements: Map<string, ResolvedMeasurement>; hidden: { roof: boolean; wallLeft: boolean; wallRight: boolean; arches: boolean; rear: boolean } }) {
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
    const arch = new ExtrudeGeometry(archShape(ay0, ay1, aH), { depth: hw - Wa / 2 - 28, bevelEnabled: true, bevelThickness: 14, bevelSize: 14, bevelOffset: -14, bevelSegments: 3, curveSegments: 14 });
    // Extrusion entlang z -> quer (x): (y, z, x) – Basis ändern
    arch.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)));
    // Untere Verkleidung (Kontur mit Aussparung über dem Radkasten), je Seite
    const lining = (y0: number, y1: number, withArch: boolean): Shape => {
      const s = new Shape();
      s.moveTo(y0, 0);
      if (withArch && ay0 > y0 && ay1 < y1) {
        s.lineTo(ay0 - 30, 0);
        s.lineTo(ay0 - 20, aH * 0.55);
        s.quadraticCurveTo(ay0, aH + 40, ay0 + (ay1 - ay0) * 0.3, aH + 40);
        s.lineTo(ay1 - (ay1 - ay0) * 0.3, aH + 40);
        s.quadraticCurveTo(ay1, aH + 40, ay1 + 20, aH * 0.55);
        s.lineTo(ay1 + 30, 0);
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
    return { floor, wall, roofPanel, arch, linL, linR };
  }, [hw, L, zTaper, roofHw, H, d0, d1, dH, ay0, ay1, aH, Wa, liningTop, rDepth]);
  useEffect(() => () => Object.values(geos).forEach((g) => g?.dispose()), [geos]);

  // Rippen auf der Radkasten-Innenseite: fächerförmig vom Radmittelpunkt
  const archRibs = useMemo(() => {
    const yc = (ay0 + ay1) / 2;
    const out: { y: number; z: number; len: number; a: number }[] = [];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (0.12 + (0.76 * i) / (n - 1));
      const rx = (ay1 - ay0) / 2 - 40;
      const rz = aH - 30;
      const len = Math.hypot(Math.cos(a) * rx, Math.sin(a) * rz) - 60;
      out.push({ y: yc + Math.cos(a) * (60 + len / 2), z: Math.sin(a) * (60 + len / 2) * (rz / Math.max(rx, rz)) + 8, len, a });
    }
    return out;
  }, [ay0, ay1, aH]);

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
      <mesh geometry={geos.floor} material={m.paint} receiveShadow raycast={noRaycast} />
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
      <mesh position={[0, -25, -2]} material={m.black} raycast={noRaycast}>
        <boxGeometry args={[rWb, 60, 12]} />
      </mesh>
      {[-130, 130].map((x) => (
        <mesh key={x} position={[x, 12, 8]} material={m.black} raycast={noRaycast}>
          <boxGeometry args={[70, 34, 18]} />
        </mesh>
      ))}
      {/* Wände + Dacheinzug (weißes Blech, Fenster ausgespart) */}
      {(!hidden.wallLeft || !hidden.wallRight) && <mesh geometry={geos.wall} material={m.wall} receiveShadow raycast={noRaycast} />}
      {!hidden.wallLeft && <mesh geometry={geos.linL} material={m.lining} raycast={noRaycast} />}
      {!hidden.wallRight && geos.linR && <mesh geometry={geos.linR} material={m.lining} raycast={noRaycast} />}
      {/* Wandsäulen mit Erleichterungslöchern */}
      {[-1, 1].flatMap((s) =>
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
      {/* Schwarze Verkleidung an den Heckpfosten */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * (rWb / 2 + (hw - rWb / 2) / 2), rDepth / 2 + 5, liningTop / 2]} material={m.lining} raycast={noRaycast}>
          <boxGeometry args={[hw - rWb / 2, rDepth + 10, liningTop]} />
        </mesh>
      ))}
      {/* Radkästen mit Rippen */}
      {!hidden.arches &&
        [-1, 1].map((s) => (
          <group key={s} position={[s < 0 ? -hw + 14 : Wa / 2 + 14, 0, 0]}>
            <mesh geometry={geos.arch} material={m.paint} castShadow receiveShadow raycast={noRaycast} />
            {archRibs.map((r, i) => (
              <mesh key={i} position={[s < 0 ? hw - Wa / 2 - 14 + 3 : -14 - 3, r.y, r.z]} rotation={[r.a - Math.PI / 2, 0, 0]} material={m.paint} raycast={noRaycast}>
                <boxGeometry args={[10, 34, r.len]} />
              </mesh>
            ))}
          </group>
        ))}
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

