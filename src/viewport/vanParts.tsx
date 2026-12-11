import { useEffect, useMemo } from "react";
import {
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  type Material,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  Shape,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBox } from "@react-three/drei";
import {
  ARCH_R,
  densify,
  frontPull,
  halfWidthAt,
  noseGeometry,
  noseRibbon,
  noseY,
  roundedRect,
  sideGeometry,
  sideRibbon,
  sideX,
  topZAt,
  type VanDims,
} from "./vanShape";

type P = [number, number];
type V3 = [number, number, number];

// ---------------------------------------------------------------- Materialien

function canvasTex(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void, srgb = true): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  paint(ctx);
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

function grainTexture() {
  return canvasTex(
    256,
    256,
    (ctx) => {
      const img = ctx.createImageData(256, 256);
      let s = 7;
      for (let i = 0; i < img.data.length; i += 4) {
        s = (s * 16807) % 2147483647;
        const v = 110 + (s % 40);
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    },
    false,
  );
}

/** Reifenprofil: Längsrillen und Lamellen auf der Lauffläche (Bump/Rauheit). u = Umfang, v = Profilschnitt. */
function treadTexture() {
  return canvasTex(
    1024,
    256,
    (ctx) => {
      ctx.fillStyle = "#909090";
      ctx.fillRect(0, 0, 1024, 256);
      // Lauffläche liegt etwa zwischen v = 0,36 und 0,64
      const t0 = 256 * 0.36;
      const t1 = 256 * 0.64;
      ctx.fillStyle = "#d0d0d0";
      ctx.fillRect(0, t0, 1024, t1 - t0);
      ctx.fillStyle = "#202020";
      for (const f of [0.17, 0.39, 0.61, 0.83]) ctx.fillRect(0, t0 + (t1 - t0) * f - 3, 1024, 6);
      ctx.strokeStyle = "#303030";
      ctx.lineWidth = 2;
      for (let i = 0; i < 1024; i += 16) {
        for (let k = 0; k < 5; k++) {
          const a = t0 + ((t1 - t0) * k) / 5 + 4;
          const b = t0 + ((t1 - t0) * (k + 1)) / 5 - 4;
          ctx.beginPath();
          ctx.moveTo(i + (k % 2) * 8, a);
          ctx.lineTo(i + 6 + (k % 2) * 8, b);
          ctx.stroke();
        }
      }
      // Flanke: feine Rippen und Schrift-Andeutung
      ctx.fillStyle = "#8a8a8a";
      for (let i = 0; i < 1024; i += 128) ctx.fillRect(i, 256 * 0.18, 60, 5);
      for (let i = 64; i < 1024; i += 128) ctx.fillRect(i, 256 * 0.8, 60, 5);
    },
    false,
  );
}

/** EU-Kennzeichen (neutral, kein echtes Kennzeichen). */
function plateTexture() {
  return canvasTex(1040, 220, (ctx) => {
    ctx.fillStyle = "#f6f6f2";
    ctx.fillRect(0, 0, 1040, 220);
    ctx.strokeStyle = "#111";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 1028, 208);
    ctx.fillStyle = "#1f4aa8";
    ctx.fillRect(10, 10, 110, 200);
    ctx.fillStyle = "#f5d21f";
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(65 + Math.cos(a) * 32, 75 + Math.sin(a) * 32, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "#fff";
    ctx.font = "bold 64px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("D", 65, 185);
    ctx.fillStyle = "#151515";
    ctx.font = "bold 150px 'DIN Alternate', 'Arial Narrow', Arial, sans-serif";
    ctx.fillText("VF 3D 26", 590, 165);
  });
}

export interface VanMats {
  trim: MeshStandardMaterial;
  trimGloss: MeshPhysicalMaterial;
  rubber: MeshStandardMaterial;
  tire: MeshStandardMaterial;
  rim: MeshPhysicalMaterial;
  chrome: MeshStandardMaterial;
  steel: MeshStandardMaterial;
  glass: MeshPhysicalMaterial;
  lens: MeshPhysicalMaterial;
  lampHousing: MeshStandardMaterial;
  red: MeshPhysicalMaterial;
  amber: MeshPhysicalMaterial;
  drl: MeshStandardMaterial;
  plate: MeshStandardMaterial;
  mirror: MeshStandardMaterial;
  under: MeshStandardMaterial;
  liner: MeshStandardMaterial;
  rack: MeshPhysicalMaterial;
  seam: MeshStandardMaterial;
}

let shared: VanMats | null = null;

/** Gemeinsame Fahrzeugmaterialien (einmal erzeugt). */
export function vanMats(): VanMats {
  if (shared) return shared;
  const grain = grainTexture();
  if (grain) grain.repeat.set(0.004, 0.004);
  const tread = treadTexture();
  const plate = plateTexture();
  shared = {
    // genarbter, matter Kunststoff (Stoßfänger, Leisten, Spiegel)
    trim: new MeshStandardMaterial({ color: "#1b1d20", roughness: 0.68, metalness: 0, bumpMap: grain, bumpScale: 0.5 }),
    trimGloss: new MeshPhysicalMaterial({ color: "#07080a", roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }),
    rubber: new MeshStandardMaterial({ color: "#121314", roughness: 0.85 }),
    tire: new MeshStandardMaterial({ color: "#1a1b1d", roughness: 0.88, bumpMap: tread, bumpScale: 2.5, roughnessMap: tread }),
    // schwarz lackierte Stahlfelge
    rim: new MeshPhysicalMaterial({ color: "#121315", roughness: 0.38, metalness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    chrome: new MeshStandardMaterial({ color: "#f2f4f6", roughness: 0.06, metalness: 1 }),
    steel: new MeshStandardMaterial({ color: "#8d9196", roughness: 0.42, metalness: 0.9 }),
    glass: new MeshPhysicalMaterial({ color: "#1c252b", roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide, envMapIntensity: 1.4, specularIntensity: 1 }),
    lens: new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.02, metalness: 0, transparent: true, opacity: 0.18, depthWrite: false, side: DoubleSide, clearcoat: 1, envMapIntensity: 2 }),
    lampHousing: new MeshStandardMaterial({ color: "#16181b", roughness: 0.5, metalness: 0.2, side: DoubleSide }),
    red: new MeshPhysicalMaterial({ color: "#8e0c16", roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, emissive: "#ff1020", emissiveIntensity: 0.05 }),
    amber: new MeshPhysicalMaterial({ color: "#d27a12", roughness: 0.15, clearcoat: 1, emissive: "#ff8a10", emissiveIntensity: 0.02 }),
    drl: new MeshStandardMaterial({ color: "#e9eef2", roughness: 0.3, emissive: "#ffffff", emissiveIntensity: 0.1, side: DoubleSide }),
    plate: new MeshStandardMaterial({ map: plate, roughness: 0.45, side: DoubleSide }),
    mirror: new MeshStandardMaterial({ color: "#cdd5dc", roughness: 0.02, metalness: 1 }),
    under: new MeshStandardMaterial({ color: "#151617", roughness: 0.95 }),
    liner: new MeshStandardMaterial({ color: "#0d0e0f", roughness: 0.95, side: DoubleSide, bumpMap: grain, bumpScale: 0.8 }),
    rack: new MeshPhysicalMaterial({ color: "#141517", roughness: 0.42, metalness: 0.45, clearcoat: 0.4 }),
    seam: new MeshStandardMaterial({ color: "#2c3034", roughness: 0.8, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }),
  };
  return shared;
}

/** Nachts leuchten Standlicht, Tagfahrlicht, Rück- und Kennzeichenleuchten. */
export function useNightLights(night: boolean) {
  useEffect(() => {
    const m = vanMats();
    m.red.emissiveIntensity = night ? 2.2 : 0.05;
    m.drl.emissiveIntensity = night ? 3 : 0.1;
    m.amber.emissiveIntensity = night ? 0.3 : 0.02;
  }, [night]);
}

/** Lack: weiß, Klarlack (Fresnel-Spiegelung), wie das Fahrzeug auf den Fotos. */
export function paintProps(opacity: number) {
  const solid = opacity >= 1;
  return {
    color: "#f3f4f2",
    roughness: 0.3,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.045,
    envMapIntensity: 1,
    transparent: !solid,
    opacity,
    depthWrite: solid,
  } as const;
}

// ---------------------------------------------------------------- Hilfen

function useGeo<T extends BufferGeometry | null>(make: () => T, deps: unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const g = useMemo(make, deps);
  useEffect(() => () => g?.dispose(), [g]);
  return g;
}

function M({ geo, mat, cast = false, order }: { geo: BufferGeometry | null; mat: Material; cast?: boolean; order?: number }) {
  if (!geo) return null;
  return <mesh geometry={geo} material={mat} castShadow={cast} renderOrder={order ?? 0} />;
}

/** Extrusion einer Kontur in (y, z), außen auf die Seitenwand gelegt (Leisten, Griffe). */
function sideExtrude(d: VanDims, pts: P[], side: 1 | -1, depth: number, bevel: number, base = -1): BufferGeometry {
  const shape = new Shape(densify(pts, 40, false).map(([y, z]) => new Vector2(y, z)));
  const g = new ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 8, steps: 1 });
  const pos = g.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getX(i);
    const z = pos.getY(i);
    const w = pos.getZ(i);
    pos.setXYZ(i, side * (sideX(d, y, z) + base + w + bevel), y, z);
  }
  if (side < 0) flipNonIndexed(g);
  const out = toCreasedNormals(g, 0.7);
  g.dispose();
  return out;
}

function flipNonIndexed(g: BufferGeometry) {
  for (const name of Object.keys(g.attributes)) {
    const a = g.attributes[name]!;
    const n = a.itemSize;
    for (let i = 0; i < a.count; i += 3) {
      for (let k = 0; k < n; k++) {
        const t = a.getComponent(i + 1, k);
        a.setComponent(i + 1, k, a.getComponent(i + 2, k));
        a.setComponent(i + 2, k, t);
      }
    }
    a.needsUpdate = true;
  }
}

/** Ring entlang einer geschlossenen Kontur mit geneigten Normalen: wirkt wie eine geprägte Sicke im Blech. */
function bevelLoop(d: VanDims, pts: P[], side: 1 | -1, width: number, raised: boolean): BufferGeometry {
  const g = sideRibbon(d, pts, side, width, 0.8, true);
  const pos = g.attributes.position!;
  let cy = 0;
  let cz = 0;
  for (const [y, z] of pts) {
    cy += y;
    cz += z;
  }
  cy /= pts.length;
  cz /= pts.length;
  const nrm = new Float32Array(pos.count * 3);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const dy = pos.getY(i) - cy;
    const dz = pos.getZ(i) - cz;
    const l = Math.hypot(dy, dz) || 1;
    const k = raised ? 0.55 : -0.55;
    v.set(side, (dy / l) * k, (dz / l) * k).normalize();
    nrm.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  return g;
}

// ---------------------------------------------------------------- Räder

const TIRE_PROFILE: P[] = [
  [204, -84],
  [214, -97],
  [250, -104],
  [292, -103],
  [312, -96],
  [322, -84],
  [326, -62],
  [327, 0],
  [326, 62],
  [322, 84],
  [312, 96],
  [292, 103],
  [250, 104],
  [214, 97],
  [204, 84],
];

let wheelGeo: { tire: BufferGeometry; rimFace: BufferGeometry; rimLip: BufferGeometry; hub: BufferGeometry; nuts: BufferGeometry; disc: BufferGeometry; caliper: BufferGeometry; tub: BufferGeometry } | null = null;

function wheelGeometries() {
  if (wheelGeo) return wheelGeo;
  // Lathe: Rotation um Y, Punkte (Radius, Achslage)
  const tire = new LatheGeometry(
    TIRE_PROFILE.map(([r, a]) => new Vector2(r, a)),
    72,
  );
  if (tire.attributes.uv) {
    // u = Umfang (×8 Wiederholungen des Profilmusters), v = Profilschnitt
    const uv = tire.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * 8, uv.getX(i));
  }
  // Felgenschüssel: Scheibe mit 8 Langlöchern (Stahlfelge)
  const face = new Shape();
  face.absarc(0, 0, 196, 0, Math.PI * 2, false);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const h = new Shape();
    const r0 = 112;
    const r1 = 150;
    const w = 0.16;
    h.absarc(0, 0, r1, a + w, a - w, true);
    h.absarc(0, 0, r0, a - w * 1.25, a + w * 1.25, false);
    face.holes.push(h);
  }
  const center = new Shape();
  center.absarc(0, 0, 32, 0, Math.PI * 2, true);
  face.holes.push(center);
  const rimFace = new ExtrudeGeometry(face, { depth: 6, bevelEnabled: true, bevelThickness: 3, bevelSize: 3, bevelSegments: 2, curveSegments: 20 });
  // Schüssel leicht nach innen gewölbt: Mitte steht vor
  const fp = rimFace.attributes.position!;
  for (let i = 0; i < fp.count; i++) {
    const r = Math.hypot(fp.getX(i), fp.getY(i));
    fp.setZ(i, fp.getZ(i) + 22 * (1 - Math.min(1, r / 196) ** 2));
  }
  rimFace.computeVertexNormals();
  const rimLip = new LatheGeometry(
    [
      [188, -60],
      [198, -40],
      [200, 0],
      [204, 18],
      [210, 26],
      [206, 32],
      [196, 30],
    ].map(([r, a]) => new Vector2(r!, a!)),
    64,
  );
  const hub = new CylinderGeometry(78, 84, 26, 32);
  const nutParts: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const n = new CylinderGeometry(11, 11, 22, 6);
    n.translate(Math.cos(a) * 54, 20, Math.sin(a) * 54);
    nutParts.push(n);
  }
  const nuts = mergeGeometries(nutParts)!;
  const disc = new CylinderGeometry(140, 140, 22, 40);
  const caliper = new CylinderGeometry(150, 150, 46, 12, 1, false, -0.5, 1.0);
  const tub = new CylinderGeometry(200, 200, 150, 40, 1, true);
  wheelGeo = { tire, rimFace, rimLip, hub, nuts, disc, caliper, tub };
  return wheelGeo;
}

/** Rad: Reifen 205/60 R16 mit Profil, schwarze Stahlfelge mit Langlöchern, Bremsscheibe dahinter. */
export function Wheel({ x, y, z, side }: { x: number; y: number; z: number; side: 1 | -1 }) {
  const g = wheelGeometries();
  const m = vanMats();
  // Lathe-/Zylinderachse Y -> Fahrzeugquerachse ±X (nach außen)
  const toAxis: V3 = [0, 0, -side * (Math.PI / 2)];
  return (
    <group position={[x, y, z]}>
      <mesh geometry={g.tire} material={m.tire} rotation={toAxis} castShadow receiveShadow />
      <mesh geometry={g.rimLip} material={m.rim} rotation={toAxis} position={[side * 52, 0, 0]} />
      <mesh geometry={g.tub} material={m.rim} rotation={toAxis} position={[side * 0, 0, 0]} />
      <mesh geometry={g.rimFace} material={m.rim} rotation={[0, (side * Math.PI) / 2, 0]} position={[side * 30, 0, 0]} castShadow />
      <mesh geometry={g.hub} material={m.rim} rotation={toAxis} position={[side * 52, 0, 0]} />
      <mesh geometry={g.nuts} material={m.steel} rotation={toAxis} position={[side * 52, 0, 0]} />
      <mesh geometry={g.disc} material={m.steel} rotation={toAxis} position={[side * -30, 0, 0]} />
      <mesh geometry={g.caliper} material={m.trim} rotation={toAxis} position={[side * -30, 0, 0]} />
    </group>
  );
}

/** Radhausschale: schwarzer Kunststoff im Radausschnitt (verdeckt das Innere). */
export function ArchLiner({ d, axle, side }: { d: VanDims; axle: number; side: 1 | -1 }) {
  const geo = useGeo(() => {
    const g = new CylinderGeometry(ARCH_R - 4, ARCH_R - 4, 330, 40, 1, true, -1.9, 3.8);
    return g;
  }, []);
  // Achse Y -> X; Bogen oben
  return <mesh geometry={geo} material={vanMats().liner} rotation={[0, 0, Math.PI / 2]} position={[side * (d.hw - 168), axle, d.zg + d.wheelR]} />;
}

// ---------------------------------------------------------------- Front

export function FrontEnd({ d }: { d: VanDims }) {
  const m = vanMats();
  const { hw, zg, y1 } = d;
  const Z = (z: number) => zg + z;
  const bumperY = (x: number) => noseY(d, x, Z(450)) + 14;
  const geos = useMemo(() => {
    // Stoßfänger: Draufsicht-Kontur folgt der abgerundeten Front, seitlich bis zum Radlauf
    const back = d.frontAxle + 405;
    const outline: P[] = [];
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const x0 = -hw + 6 + ((2 * hw - 12) * i) / n;
      const y = Math.max(back + 30, bumperY(x0));
      const x = (x0 / hw) * (halfWidthAt(d, y, Z(420)) + 6);
      outline.push([x, Math.max(back + 30, bumperY(x))]);
    }
    const bw = halfWidthAt(d, back, Z(420)) + 6;
    outline.push([bw, back], [-bw, back]);
    const shape = new Shape(outline.map(([x, y]) => new Vector2(x, y)));
    const bumper = new ExtrudeGeometry(shape, { depth: 360, bevelEnabled: true, bevelThickness: 34, bevelSize: 30, bevelOffset: -30, bevelSegments: 5, curveSegments: 8 });
    bumper.translate(0, 0, Z(195));
    const bumperN = toCreasedNormals(bumper, 0.6);
    bumper.dispose();
    // Teile auf der Stoßfängerfront (x, z) -> y = Stoßfängerfront
    const onBumper = (pts: P[], out: number) => {
      const g = noseGeometry(d, pts, 0);
      const pos = g.attributes.position!;
      for (let i = 0; i < pos.count; i++) pos.setY(i, bumperY(pos.getX(i)) + 34 + out);
      pos.needsUpdate = true;
      g.computeVertexNormals();
      return g;
    };
    const lowerGrille = onBumper(
      [
        [-560, Z(235)],
        [560, Z(235)],
        [640, Z(420)],
        [-640, Z(420)],
      ],
      1,
    );
    const slats: BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) {
      const z = Z(270 + k * 42);
      const w = 560 + ((z - Z(235)) / 185) * 80;
      const s = onBumper(
        [
          [-w + 10, z],
          [w - 10, z],
          [w - 10, z + 10],
          [-w + 10, z + 10],
        ],
        6,
      );
      slats.push(s);
    }
    const slatGeo = mergeGeometries(slats.map((s) => s.toNonIndexed()))!;
    slats.forEach((s) => s.dispose());
    const upperSlot = onBumper(
      [
        [-610, Z(500)],
        [610, Z(500)],
        [600, Z(538)],
        [-600, Z(538)],
      ],
      1,
    );
    const plate = onBumper(
      [
        [-260, Z(318)],
        [260, Z(318)],
        [260, Z(428)],
        [-260, Z(428)],
      ],
      14,
    );
    // UV fürs Kennzeichen
    const pp = plate.attributes.position!;
    const uv: number[] = [];
    for (let i = 0; i < pp.count; i++) uv.push(1 - (pp.getX(i) + 260) / 520, (pp.getZ(i) - Z(318)) / 110);
    plate.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    // Nebelscheinwerfer-Mulden in den Ecken
    const fog: { pocket: BufferGeometry; lamp: BufferGeometry; ring: BufferGeometry; x: number }[] = [];
    for (const s of [1, -1]) {
      const cx = s * (hw - 210);
      const circ = (r: number, cz: number, nSeg = 28): P[] => Array.from({ length: nSeg }, (_, i) => [cx + Math.cos((i / nSeg) * Math.PI * 2) * r * 1.25, cz + Math.sin((i / nSeg) * Math.PI * 2) * r] as P);
      fog.push({ x: cx, pocket: onBumper(circ(78, Z(395)), 1), ring: onBumper(circ(50, Z(395)), 4), lamp: onBumper(circ(40, Z(395)), 7) });
    }
    // Weiße Front (Karosserie) – oberer schwarzer Grill zwischen den Scheinwerfern
    const band = noseGeometry(
      d,
      [
        [-(hw - 350), Z(790)],
        [hw - 350, Z(790)],
        [hw - 338, Z(972)],
        [-(hw - 338), Z(972)],
      ],
      2,
    );
    const chromeV = [1, -1].map((s) =>
      noseRibbon(
        d,
        [
          [s * 92, Z(838)],
          [s * (hw - 352), Z(938)],
        ],
        16,
        5,
      ),
    );
    const chromeTop = noseRibbon(
      d,
      [
        [-(hw - 340), Z(968)],
        [hw - 340, Z(968)],
      ],
      9,
      4,
    );
    // Emblem: ovaler Ring (neutral, kein Herstellerlogo)
    const ring: P[] = Array.from({ length: 40 }, (_, i) => [Math.cos((i / 40) * Math.PI * 2) * 82, Z(842) + Math.sin((i / 40) * Math.PI * 2) * 56] as P);
    const inner: P[] = Array.from({ length: 40 }, (_, i) => [Math.cos((i / 40) * Math.PI * 2) * 66, Z(842) + Math.sin((i / 40) * Math.PI * 2) * 43] as P);
    const emblemOuter = noseGeometry(d, ring, 10);
    const emblemInner = noseGeometry(d, inner, 11);
    // Scheinwerfer (rechts, links gespiegelt): Kontur nach Frontfoto
    const lamps = [1, -1].map((s) => {
      const outline: P[] = [
        [hw - 352, Z(800)],
        [hw - 342, Z(965)],
        [hw - 200, Z(1030)],
        [hw - 70, Z(1062)],
        [hw - 22, Z(1035)],
        [hw - 30, Z(950)],
        [hw - 110, Z(870)],
        [hw - 230, Z(825)],
      ].map(([x, z]) => [s * x!, z!] as P);
      const housing = noseGeometry(d, outline, 3);
      const lens = noseGeometry(d, outline, 22);
      const refl = [
        [hw - 120, Z(985), 62],
        [hw - 250, Z(940), 56],
      ].map(([cx, cz, r]) =>
        noseGeometry(
          d,
          Array.from({ length: 28 }, (_, i) => [s * cx! + Math.cos((i / 28) * Math.PI * 2) * r!, cz! + Math.sin((i / 28) * Math.PI * 2) * r! * 0.85] as P),
          9,
        ),
      );
      const proj = [
        [hw - 120, Z(985)],
        [hw - 250, Z(940)],
      ].map(([cx, cz]) => ({ x: s * cx!, z: cz!, y: noseY(d, s * cx!, cz!) + 14 }));
      const drl = noseRibbon(
        d,
        [
          [s * (hw - 338), Z(830)],
          [s * (hw - 230), Z(842)],
          [s * (hw - 110), Z(885)],
          [s * (hw - 42), Z(960)],
        ],
        14,
        12,
      );
      const ind = noseGeometry(
        d,
        [
          [s * (hw - 60), Z(1000)],
          [s * (hw - 30), Z(990)],
          [s * (hw - 34), Z(950)],
          [s * (hw - 80), Z(940)],
        ],
        12,
      );
      return { housing, lens, refl, proj, drl, ind };
    });
    // Haubenfuge: vorne quer über den Scheinwerfern, seitlich auf der Haube bis zur Scheibe
    const hoodFront = noseRibbon(
      d,
      [
        [-(hw - 150), Z(1062)],
        [-(hw - 300), Z(1060)],
        [0, Z(1063)],
        [hw - 300, Z(1060)],
        [hw - 150, Z(1062)],
      ],
      5,
      1.5,
    );
    const hoodSides = [1, -1].map((s) => {
      const pts: V3[] = [];
      for (let y = y1 - 380; y >= d.wsBase[0] + 40; y -= 30) {
        const x = s * (halfWidthAt(d, y, topZAt(d, y)) - 150);
        pts.push([x, y - frontPull(d, x, y), topZAt(d, y) + 2]);
      }
      return ribbon3(pts, 5, [0, 0, 1]);
    });
    // Windlauf (schwarz) unter der Scheibe
    const cowl = (() => {
      const pts: V3[] = [];
      const yb = d.wsBase[0];
      const zb = d.wsBase[1];
      const wb = halfWidthAt(d, yb, zb) - 120;
      for (let i = 0; i <= 20; i++) {
        const x = -wb + (2 * wb * i) / 20;
        pts.push([x, yb + 60, topZAt(d, yb + 60) + 3]);
      }
      return ribbon3(pts, 110, [0, 0.25, 1]);
    })();
    return { bumper: bumperN, lowerGrille, slatGeo, upperSlot, plate, fog, band, chromeV, chromeTop, emblemOuter, emblemInner, lamps, hoodFront, hoodSides, cowl };
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      const all: (BufferGeometry | undefined)[] = [geos.bumper, geos.lowerGrille, geos.slatGeo, geos.upperSlot, geos.plate, geos.band, geos.chromeTop, geos.emblemOuter, geos.emblemInner, geos.hoodFront, geos.cowl, ...geos.chromeV, ...geos.hoodSides];
      geos.fog.forEach((f) => all.push(f.pocket, f.lamp, f.ring));
      geos.lamps.forEach((l) => all.push(l.housing, l.lens, l.drl, l.ind, ...l.refl));
      all.forEach((g) => g?.dispose());
    },
    [geos],
  );
  return (
    <group>
      <M geo={geos.bumper} mat={m.trim} cast />
      <M geo={geos.lowerGrille} mat={m.trimGloss} />
      <M geo={geos.slatGeo} mat={m.trim} />
      <M geo={geos.upperSlot} mat={m.trimGloss} />
      <M geo={geos.plate} mat={m.plate} />
      {geos.fog.map((f, i) => (
        <group key={i}>
          <M geo={f.pocket} mat={m.trimGloss} />
          <M geo={f.ring} mat={m.chrome} />
          <M geo={f.lamp} mat={m.chrome} />
        </group>
      ))}
      <M geo={geos.band} mat={m.trimGloss} />
      {geos.chromeV.map((g, i) => (
        <M key={i} geo={g} mat={m.chrome} />
      ))}
      <M geo={geos.chromeTop} mat={m.chrome} />
      <M geo={geos.emblemOuter} mat={m.chrome} />
      <M geo={geos.emblemInner} mat={m.trimGloss} />
      {geos.lamps.map((l, i) => (
        <group key={i}>
          <M geo={l.housing} mat={m.lampHousing} />
          {l.refl.map((g, k) => (
            <M key={k} geo={g} mat={m.chrome} />
          ))}
          {l.proj.map((p, k) => (
            <mesh key={k} position={[p.x, p.y, p.z]} material={m.lens}>
              <sphereGeometry args={[30, 20, 14]} />
            </mesh>
          ))}
          <M geo={l.drl} mat={m.drl} />
          <M geo={l.ind} mat={m.amber} />
          <M geo={l.lens} mat={m.lens} order={5} />
        </group>
      ))}
      <M geo={geos.hoodFront} mat={m.seam} />
      {geos.hoodSides.map((g, i) => (
        <M key={i} geo={g} mat={m.seam} />
      ))}
      <M geo={geos.cowl} mat={m.trim} />
      {/* Scheibenwischer */}
      {[
        [-640, -60],
        [60, 700],
      ].map(([a, b], i) => {
        const y = d.wsBase[0] - 40;
        const z = d.wsBase[1] + 30;
        return (
          <group key={i} position={[(a! + b!) / 2, y, z]} rotation={[0.9, 0, i === 0 ? 0.05 : -0.05]}>
            <mesh material={m.trim}>
              <boxGeometry args={[b! - a!, 16, 12]} />
            </mesh>
            <mesh material={m.rubber} position={[0, 10, -4]}>
              <boxGeometry args={[b! - a! - 30, 10, 8]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Band aus einem 3D-Linienzug, Breite quer zur Linie in der Ebene senkrecht zu `up`. */
function ribbon3(pts: V3[], width: number, up: V3): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const u = new Vector3(...up).normalize();
  const t = new Vector3();
  const s = new Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]!;
    const b = pts[Math.min(pts.length - 1, i + 1)]!;
    t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    s.crossVectors(u, t).normalize().multiplyScalar(width / 2);
    const p = pts[i]!;
    pos.push(p[0] - s.x, p[1] - s.y, p[2] - s.z, p[0] + s.x, p[1] + s.y, p[2] + s.z);
    if (i > 0) {
      const k = (i - 1) * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- Heck

export function RearEnd({ d }: { d: VanDims }) {
  const m = vanMats();
  const { hw, zg, y0, zr } = d;
  const Z = (z: number) => zg + z;
  const geos = useMemo(() => {
    // Heckstoßfänger mit Trittfläche, Ecken um die Seite gezogen
    const back = y0 - 36;
    const front = y0 + 330;
    const r = 150;
    const s = new Shape();
    s.moveTo(-hw + 4, front);
    s.lineTo(-hw + 4, back + r);
    s.quadraticCurveTo(-hw + 4, back, -hw + 4 + r, back);
    s.lineTo(hw - 4 - r, back);
    s.quadraticCurveTo(hw - 4, back, hw - 4, back + r);
    s.lineTo(hw - 4, front);
    s.lineTo(-hw + 4, front);
    const bumper = new ExtrudeGeometry(s, { depth: 255, bevelEnabled: true, bevelThickness: 26, bevelSize: 26, bevelOffset: -26, bevelSegments: 5, curveSegments: 10 });
    bumper.translate(0, 0, Z(232));
    const bumperN = toCreasedNormals(bumper, 0.6);
    bumper.dispose();
    return { bumper: bumperN };
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => geos.bumper.dispose(), [geos]);
  return (
    <group>
      <M geo={geos.bumper} mat={m.trim} cast />
      {/* Trittfläche */}
      <mesh position={[0, y0 + 40, Z(515)]} material={m.rubber}>
        <boxGeometry args={[2 * hw - 420, 120, 6]} />
      </mesh>
      {/* Rückstrahler in den Stoßfängerecken */}
      {[1, -1].map((s) => (
        <mesh key={s} position={[s * (hw - 120), y0 - 63, Z(330)]} material={m.red}>
          <boxGeometry args={[120, 6, 34]} />
        </mesh>
      ))}
      {/* Rückleuchten: oben rot, Mitte klar (Rückfahr/Blinker), unten rot – um die Ecke gezogen */}
      {[1, -1].map((s) => (
        <group key={`tl${s}`} position={[s * (hw - 74), y0 + 18, 0]}>
          <RoundedBox args={[150, 96, 478]} radius={20} smoothness={3} position={[0, 4, Z(910)]} material={m.lampHousing} />
          <RoundedBox args={[140, 90, 150]} radius={18} smoothness={3} position={[0, -6, Z(1060)]} material={m.red} />
          <RoundedBox args={[140, 90, 84]} radius={12} smoothness={3} position={[0, -6, Z(940)]} material={m.lens} />
          <RoundedBox args={[120, 70, 70]} radius={12} smoothness={3} position={[0, -2, Z(940)]} material={m.chrome} />
          <RoundedBox args={[140, 90, 222]} radius={18} smoothness={3} position={[0, -6, Z(784)]} material={m.red} />
        </group>
      ))}
      {/* Dritte Bremsleuchte oben in der Mitte */}
      <RoundedBox args={[360, 80, 92]} radius={26} smoothness={3} position={[0, y0 - 6, zr - 72]} material={m.trim} castShadow />
      <RoundedBox args={[300, 12, 34]} radius={5} smoothness={2} position={[0, y0 - 44, zr - 72]} material={m.red} />
      {/* Auspuff links unter dem Stoßfänger */}
      <mesh position={[-hw + 360, y0 + 120, Z(240)]} rotation={[Math.PI / 2, 0, 0]} material={m.steel}>
        <cylinderGeometry args={[28, 28, 140, 16, 1, true]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Seiten

/** Fugen, Fenster, Leisten, Griffe, Spiegel, Tankklappe, Schiebetürschiene, Prägungen. */
export function SideDetails({ d, side, paint, slidePanel }: { d: VanDims; side: 1 | -1; paint: Material; slidePanel: { rear: number; front: number } }) {
  const m = vanMats();
  const { zg, frontAxle: FA } = d;
  const Z = (z: number) => zg + z;
  const geos = useMemo(() => {
    const bPillar = FA - 1530;
    const doorSeam = sideRibbon(
      d,
      [
        [FA - 385, Z(300)],
        [FA - 395, Z(1150)],
        [FA - 420, Z(1210)],
        [d.wsTop[0] - 90, d.wsTop[1] - 20],
        [d.wsTop[0] - 230, Z(1750)],
        [bPillar, Z(1752)],
        [bPillar, Z(300)],
      ],
      side,
      5,
      1.2,
    );
    const win: P[] = [
      [FA - 580, Z(1205)],
      [FA - 570, Z(1290)],
      [d.wsTop[0] - 105, Z(1688)],
      [bPillar + 85, Z(1688)],
      [bPillar + 85, Z(1195)],
    ];
    const glass = sideGeometry(d, win, side, 3);
    const seal = sideRibbon(d, win, side, 16, 3.5, true);
    const sail = sideGeometry(
      d,
      [
        [FA - 420, Z(1195)],
        [FA - 575, Z(1205)],
        [FA - 565, Z(1290)],
        [FA - 470, Z(1320)],
      ],
      side,
      3,
    );
    // Schutzleiste Fahrertür/Beifahrertür
    const strip = (y0: number, y1: number) =>
      sideExtrude(
        d,
        [
          [y0, Z(415)],
          [y1, Z(400)],
          [y1, Z(555)],
          [y0, Z(545)],
        ],
        side,
        8,
        9,
      );
    const strips = [strip(bPillar + 12, FA - 640)];
    if (side < 0) strips.push(strip(FA - 2190, bPillar - 12));
    // Griff vorne
    const handle = sideExtrude(d, roundedRect(FA - 1440, FA - 1260, Z(990), Z(1032), 18, 3), side, 10, 8);
    const handleWell = sideGeometry(d, roundedRect(FA - 1450, FA - 1250, Z(975), Z(1050), 30, 4), side, 1.2);
    // Seitenblinker auf dem Kotflügel
    const repeater = sideGeometry(d, Array.from({ length: 20 }, (_, i) => [FA - 290 + Math.cos((i / 20) * Math.PI * 2) * 24, Z(880) + Math.sin((i / 20) * Math.PI * 2) * 9] as P), side, 3);
    // Geprägtes Feld im Laderaum (Fensterfläche bei Pkw-Varianten)
    const emboss: BufferGeometry[] = [];
    if (side < 0) emboss.push(bevelLoop(d, roundedRect(d.y0 + 470, FA - 1660, Z(1225), Z(1700), 120, 6), side, 26, true));
    else emboss.push(bevelLoop(d, roundedRect(d.y0 + 540, slidePanel.rear - 110, Z(1240), Z(1700), 110, 6), side, 26, true));
    // Tankklappe links, Schiebetürschiene rechts
    const extra: BufferGeometry[] = [];
    if (side < 0) extra.push(sideRibbon(d, roundedRect(d.rearAxle - 140, d.rearAxle + 150, Z(870), Z(1035), 32, 4), side, 4.5, 1.2, true));
    else extra.push(sideRibbon(d, [[d.y0 + 130, Z(1138)], [slidePanel.rear - 6, Z(1138)]], side, 24, 1.4));
    // Mittlere Sicke über den Radläufen (Charakterlinie, sehr dezent)
    return { doorSeam, glass, seal, sail, strips, handle, handleWell, repeater, emboss, extra };
  }, [d, side, slidePanel.rear]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      [geos.doorSeam, geos.glass, geos.seal, geos.sail, geos.handle, geos.handleWell, geos.repeater, ...geos.strips, ...geos.emboss, ...geos.extra].forEach((g) => g.dispose());
    },
    [geos],
  );
  const mirrorY = FA - 540;
  const mirrorZ = Z(1305);
  const mx = side * (sideX(d, mirrorY, mirrorZ) + 120);
  return (
    <group>
      <M geo={geos.doorSeam} mat={m.seam} />
      <M geo={geos.glass} mat={m.glass} order={3} />
      <M geo={geos.seal} mat={m.rubber} />
      <M geo={geos.sail} mat={m.trim} />
      {geos.strips.map((g, i) => (
        <M key={i} geo={g} mat={m.trim} cast />
      ))}
      <M geo={geos.handleWell} mat={m.seam} />
      <M geo={geos.handle} mat={m.trim} />
      <M geo={geos.repeater} mat={m.lampHousing} />
      {geos.emboss.map((g, i) => (
        <M key={i} geo={g} mat={paint} />
      ))}
      {geos.extra.map((g, i) => (
        <M key={i} geo={g} mat={m.seam} />
      ))}
      {/* Außenspiegel: Arm, Gehäuse, Spiegelglas (nach hinten) */}
      <mesh position={[side * (sideX(d, mirrorY, mirrorZ) + 40), mirrorY + 20, mirrorZ - 40]} material={m.trim}>
        <boxGeometry args={[110, 70, 50]} />
      </mesh>
      <RoundedBox args={[175, 118, 236]} radius={46} smoothness={4} position={[mx, mirrorY, mirrorZ]} material={m.trim} castShadow />
      <mesh position={[mx, mirrorY - 61, mirrorZ]} rotation={[Math.PI / 2, 0, 0]} material={m.mirror}>
        <planeGeometry args={[148, 205]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- Windschutzscheibe

export function Windshield({ d }: { d: VanDims }) {
  const m = vanMats();
  const geos = useMemo(() => {
    const [by, bz] = d.wsBase;
    const [ty, tz] = d.wsTop;
    const n = new Vector3(0, tz - bz, -(ty - by)).normalize(); // nach außen/oben
    if (n.y < 0) n.negate();
    const Nu = 28;
    const Nv = 14;
    const at = (u: number, v: number) => {
      const y = by + 25 + (ty + 30 - (by + 25)) * v;
      const z = bz + 15 + (tz - 25 - (bz + 15)) * v;
      const w = halfWidthAt(d, y, z) - 98 - 10 * v;
      const x = u * w;
      const bow = 18 * (1 - u * u);
      return new Vector3(x, y + n.y * (6 + bow), z + n.z * (6 + bow));
    };
    const build = (frit: boolean) => {
      const pos: number[] = [];
      for (let j = 0; j < Nv; j++)
        for (let i = 0; i < Nu; i++) {
          const edge = i === 0 || i === Nu - 1 || j === 0 || j === Nv - 1;
          if (frit !== edge) continue;
          const u0 = -1 + (2 * i) / Nu;
          const u1 = -1 + (2 * (i + 1)) / Nu;
          const v0 = j / Nv;
          const v1 = (j + 1) / Nv;
          const a = at(u0, v0);
          const b = at(u1, v0);
          const c = at(u1, v1);
          const e = at(u0, v1);
          const off = frit ? 0.8 : 0;
          for (const p of [a, b, c, a, c, e]) pos.push(p.x, p.y + n.y * off, p.z + n.z * off);
        }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return g;
    };
    return { glass: build(false), frit: build(true) };
  }, [d]);
  useEffect(() => () => [geos.glass, geos.frit].forEach((g) => g.dispose()), [geos]);
  return (
    <group>
      <M geo={geos.frit} mat={m.trimGloss} />
      <M geo={geos.glass} mat={m.glass} order={3} />
    </group>
  );
}

// ---------------------------------------------------------------- Dachträger

export function RoofRack({ d }: { d: VanDims }) {
  const m = vanMats();
  const { hw, y0, zr } = d;
  const bar = useGeo(() => {
    // Aerodynamisches Profil (flache Ellipse), Länge quer
    const s = new Shape();
    s.absellipse(0, 0, 42, 15, 0, Math.PI * 2, false, 0);
    const g = new ExtrudeGeometry(s, { depth: 2 * hw - 150, bevelEnabled: true, bevelThickness: 10, bevelSize: 6, bevelSegments: 3, curveSegments: 20 });
    g.translate(0, 0, -(2 * hw - 150) / 2);
    g.rotateY(Math.PI / 2);
    return g;
  }, [hw]);
  return (
    <group>
      {[y0 + 690, y0 + 1290, y0 + 2500].map((y) => (
        <group key={y}>
          <mesh geometry={bar} material={m.rack} position={[0, y, zr + 92]} castShadow />
          {/* Gummiauflage oben */}
          <mesh position={[0, y, zr + 107]} material={m.rubber}>
            <boxGeometry args={[2 * hw - 200, 30, 4]} />
          </mesh>
          {[1, -1].map((side) => (
            <group key={side} position={[side * (hw - 118), y, zr]}>
              <RoundedBox args={[70, 92, 96]} radius={18} smoothness={3} position={[0, 0, 46]} material={m.trim} castShadow />
              <RoundedBox args={[96, 108, 22]} radius={8} smoothness={2} position={[side * 8, 0, 6]} material={m.rubber} />
              {/* Klemmbügel zur Dachkante */}
              <mesh position={[side * 62, 0, -10]} rotation={[0, side * 0.6, 0]} material={m.trim}>
                <boxGeometry args={[18, 60, 90]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
      {/* Stabantenne vorne auf dem Dach */}
      <group position={[0, d.wsTop[0] - 380, zr - 2]} rotation={[-0.45, 0, 0]}>
        <mesh material={m.trim} position={[0, 0, 12]}>
          <cylinderGeometry args={[18, 26, 30, 12]} />
        </mesh>
        <mesh material={m.trim} position={[0, 0, 190]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[4, 5, 340, 8]} />
        </mesh>
      </group>
    </group>
  );
}

/** Unterboden und Schweller-Unterkante (dunkel), damit von unten/schräg nichts Weißes durchscheint. */
export function Underbody({ d }: { d: VanDims }) {
  const m = vanMats();
  return (
    <group>
      <mesh position={[0, (d.y0 + d.y1) / 2, d.zg + 230]} material={m.under}>
        <boxGeometry args={[2 * d.hw - 220, d.y1 - d.y0 - 500, 90]} />
      </mesh>
    </group>
  );
}
