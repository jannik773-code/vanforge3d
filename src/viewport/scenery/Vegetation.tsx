import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { fbm, rng, vnoise } from "./noise";
import { dirtMask, LAKE, terrainHeight, trackX } from "./layout";

const noRaycast = () => null;
const f2 = (x: number, z: number) => fbm(x, z, 5);

// ---------------------------------------------------------------- Gras (Büschel aus feinen Halmen)

const TUFTS = 30000;
const BLADES_PER_TUFT = 6;

function tuftGeometry(): BufferGeometry {
  const r = rng(99);
  const pos: number[] = [];
  const nrm: number[] = [];
  const hAttr: number[] = [];
  const idx: number[] = [];
  for (let b = 0; b < BLADES_PER_TUFT; b++) {
    const a = r() * Math.PI * 2;
    const ox = Math.cos(a) * r() * 0.05;
    const oz = Math.sin(a) * r() * 0.05;
    const yaw = r() * Math.PI * 2;
    const lean = 0.15 + r() * 0.35;
    const h = 0.6 + r() * 0.4;
    const w = 0.006 + r() * 0.006;
    const base = pos.length / 3;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // 3 Abschnitte, Spitze
    const prof = [
      [w, 0],
      [w * 0.8, 0.35],
      [w * 0.5, 0.7],
      [0, 1],
    ] as const;
    prof.forEach(([hw, t], i) => {
      const bend = lean * t * t;
      const cx = ox + cy * bend * h;
      const cz = oz + sy * bend * h;
      const y = t * h;
      const px = -sy * hw;
      const pz = cy * hw;
      if (i < 3) {
        pos.push(cx - px, y, cz - pz, cx + px, y, cz + pz);
        nrm.push(cy * 0.5, 0.85, sy * 0.5, cy * 0.5, 0.85, sy * 0.5);
        hAttr.push(t, t);
      } else {
        pos.push(cx, y, cz);
        nrm.push(cy * 0.5, 0.85, sy * 0.5);
        hAttr.push(1);
      }
    });
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(nrm, 3));
  g.setAttribute("aH", new Float32BufferAttribute(hAttr, 1));
  g.setIndex(idx);
  return g;
}

export function GrassField() {
  const ref = useRef<InstancedMesh>(null);
  const time = useMemo(() => ({ value: 0 }), []);
  const { geo, mat, matrices, colors } = useMemo(() => {
    const g = tuftGeometry();
    const m = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.78, side: DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = time;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime; attribute float aH; varying float vH;")
        .replace(
          "#include <begin_vertex>",
          /* glsl */ `#include <begin_vertex>
          vH = aH;
          vec4 ip = instanceMatrix * vec4(0., 0., 0., 1.);
          float wv = sin(uTime * 1.5 + ip.x * 0.37 + ip.z * 0.21) * 0.6 + sin(uTime * 2.7 + ip.x * 1.3 - ip.z * 0.8) * 0.3;
          transformed.x += (0.10 + wv * 0.14) * aH * aH;
          transformed.z += wv * 0.06 * aH * aH;`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vH;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= mix(0.3, 1.02, vH);");
    };
    m.customProgramCacheKey = () => "vf-grass2";
    const r = rng(77);
    const mats: Matrix4[] = [];
    const cols: Color[] = [];
    const o = new Object3D();
    let tries = 0;
    while (mats.length < TUFTS && tries < TUFTS * 5) {
      tries++;
      // dicht in Fahrzeugnähe, nach außen lichter (dort trägt die Bodentextur)
      const rad = 26 * Math.pow(r(), 0.75);
      const a = r() * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      const dm = dirtMask(x, z);
      if (dm > 0.5 || r() < dm * 1.8) continue;
      const clump = vnoise(x * 0.45 + 3, z * 0.45);
      const hgt = (0.09 + 0.2 * clump * clump + r() * 0.09) * (1 - dm);
      o.position.set(x, terrainHeight(x, z, f2) - 0.005, z);
      o.rotation.set((r() - 0.5) * 0.2, r() * Math.PI * 2, (r() - 0.5) * 0.2);
      const s = 0.8 + r() * 0.7;
      o.scale.set(s, hgt, s);
      o.updateMatrix();
      mats.push(o.matrix.clone());
      const dry = r() < 0.06 + 0.12 * (1 - clump);
      cols.push(dry ? new Color().setHSL(0.12 + r() * 0.03, 0.38, 0.45 + r() * 0.12) : new Color().setHSL(0.21 + r() * 0.07, 0.42 + r() * 0.2, 0.24 + r() * 0.13));
    }
    return { geo: g, mat: m, matrices: mats, colors: cols };
  }, [time]);
  useEffect(() => {
    const im = ref.current;
    if (!im) return;
    matrices.forEach((m, i) => im.setMatrixAt(i, m));
    colors.forEach((c, i) => im.setColorAt(i, c));
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [matrices, colors]);
  useEffect(() => () => [geo, mat].forEach((x) => x.dispose()), [geo, mat]);
  useFrame((_, dt) => {
    time.value += Math.min(dt, 0.1);
  });
  return <instancedMesh ref={ref} args={[geo, mat, matrices.length]} receiveShadow raycast={noRaycast} frustumCulled={false} />;
}

// ---------------------------------------------------------------- Bäume aus Zweig-/Blattkarten

function cardCanvas(w: number, h: number, seed: number, paint: (ctx: CanvasRenderingContext2D, r: () => number) => void) {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  paint(ctx, rng(seed));
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Tannenzweig: Mittelast mit seitlichen Zweigen voller Nadeln (transparent drumherum). Ast zeigt nach +x. */
function firBranchTexture() {
  return cardCanvas(512, 256, 41, (ctx, r) => {
    ctx.clearRect(0, 0, 512, 256);
    const needle = (x: number, y: number, a: number, l: number) => {
      const g = 40 + r() * 45;
      ctx.strokeStyle = `rgb(${g * 0.45},${g},${g * 0.5})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      ctx.stroke();
    };
    const twig = (x0: number, y0: number, a: number, len: number, depth: number) => {
      const steps = Math.floor(len / 3);
      let x = x0;
      let y = y0;
      for (let i = 0; i < steps; i++) {
        const t = i / steps;
        x += Math.cos(a) * 3;
        y += Math.sin(a) * 3;
        const nl = (depth === 0 ? 20 : 14) * (1 - t * 0.6);
        needle(x, y, a - 1.0 - r() * 0.4, nl);
        needle(x, y, a + 1.0 + r() * 0.4, nl);
        if (depth === 0 && i % 6 === 3 && t < 0.85) {
          const side = i % 12 === 3 ? 1 : -1;
          twig(x, y, a + side * (0.7 + r() * 0.3), len * (1 - t) * 0.5, 1);
        }
      }
      ctx.strokeStyle = "#3a2a1a";
      ctx.lineWidth = depth === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x, y);
      ctx.stroke();
    };
    twig(4, 128, 0, 500, 0);
  });
}

/** Laubbüschel: viele kleine Blätter, zur Mitte dichter. */
function leafClusterTexture() {
  return cardCanvas(512, 512, 52, (ctx, r) => {
    ctx.clearRect(0, 0, 512, 512);
    for (let i = 0; i < 1600; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * 230;
      const x = 256 + Math.cos(a) * d;
      const y = 256 + Math.sin(a) * d;
      const s = 9 + r() * 9;
      const lt = 0.25 + r() * 0.5 - d / 900;
      ctx.fillStyle = `hsl(${88 + r() * 25},${40 + r() * 25}%,${Math.max(10, lt * 50)}%)`;
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * 0.5, r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  });
}

/** Karte (Ebene) mit Normalen, die vom Kronenmittelpunkt wegzeigen: weiche, räumliche Beleuchtung. */
function card(w: number, h: number, m: Matrix4, center: Vector3, alongX = false): BufferGeometry {
  const g = new PlaneGeometry(w, h);
  if (alongX) g.translate(w / 2, 0, 0);
  g.applyMatrix4(m);
  const pos = g.attributes.position!;
  const nrm = g.attributes.normal!;
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(center);
    v.y = v.y * 0.6 + 0.6;
    v.normalize();
    nrm.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

function bark(height: number, r0: number, r1: number): BufferGeometry {
  const g = new CylinderGeometry(r1, r0, height, 8, 1, true);
  g.translate(0, height / 2, 0);
  return g;
}

function firGeometry(seed: number): BufferGeometry {
  const r = rng(seed);
  const H = 13 + r() * 5;
  const cards: BufferGeometry[] = [];
  const m = new Matrix4();
  const tmp = new Matrix4();
  const whorls = 22;
  for (let k = 0; k < whorls; k++) {
    const t = k / whorls;
    const y = 1.6 + t * (H - 2.2);
    const len = 0.35 + 2.6 * Math.pow(1 - t, 1.05) * (0.85 + r() * 0.3);
    const n = 5 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const yaw = (i / n) * Math.PI * 2 + r() * 0.8 + k;
      const droop = -0.25 - r() * 0.25 + t * 0.2;
      for (let cross = 0; cross < 2; cross++) {
        m.makeTranslation(0, y, 0);
        m.multiply(tmp.makeRotationY(yaw));
        m.multiply(tmp.makeRotationZ(droop));
        m.multiply(tmp.makeRotationX(cross ? Math.PI / 2 : 0.25));
        cards.push(card(len, len * 0.55, m, new Vector3(0, y + 0.8, 0), true));
      }
    }
  }
  // Wipfel
  for (let i = 0; i < 3; i++) {
    m.makeTranslation(0, H - 0.9, 0).multiply(tmp.makeRotationY((i * Math.PI) / 3));
    cards.push(card(0.6, 1.8, m, new Vector3(0, H - 1.5, 0)));
  }
  const foliage = mergeGeometries(cards)!;
  const trunk = bark(H - 0.5, 0.22, 0.05);
  const g = mergeGeometries([stripTo(trunk), stripTo(foliage)], true)!;
  return g;
}

function broadleafGeometry(seed: number): BufferGeometry {
  const r = rng(seed);
  const H = 8 + r() * 4;
  const crownY = H * 0.62;
  const R = 2.6 + r() * 1.2;
  const center = new Vector3(0, crownY, 0);
  const cards: BufferGeometry[] = [];
  const m = new Matrix4();
  const tmp = new Matrix4();
  const q = new Object3D();
  for (let i = 0; i < 95; i++) {
    // Punkte in einem gestauchten Ellipsoid, nach außen gewichtet
    const u = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const d = Math.pow(r(), 0.35);
    const s = Math.sqrt(1 - u * u);
    const p = new Vector3(Math.cos(a) * s * R * d, u * R * 0.8 * d + crownY, Math.sin(a) * s * R * d);
    q.position.copy(p);
    q.lookAt(p.clone().add(p.clone().sub(center)));
    q.rotateZ(r() * Math.PI * 2);
    q.updateMatrix();
    m.copy(q.matrix).multiply(tmp.makeScale(1, 1, 1));
    const sz = 1.4 + r() * 1.1;
    cards.push(card(sz, sz, m, center));
  }
  const foliage = mergeGeometries(cards)!;
  const trunk = bark(crownY + 0.5, 0.26, 0.12);
  const parts = [stripTo(trunk)];
  // Hauptäste
  for (let i = 0; i < 4; i++) {
    const b = bark(R * 0.9, 0.1, 0.04);
    b.applyMatrix4(new Matrix4().makeTranslation(0, crownY - 1.2, 0).multiply(new Matrix4().makeRotationY(i * 1.7 + r())).multiply(new Matrix4().makeRotationZ(0.9)));
    parts.push(stripTo(b));
  }
  const wood = mergeGeometries(parts)!;
  return mergeGeometries([wood, stripTo(foliage)], true)!;
}

/** Nur Position/Normale/UV behalten, damit sich Teilgeometrien zusammenführen lassen. */
function stripTo(g: BufferGeometry): BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  const out = new BufferGeometry();
  out.setAttribute("position", n.attributes.position!);
  out.setAttribute("normal", n.attributes.normal!);
  out.setAttribute("uv", n.attributes.uv!);
  return out;
}

export function Forest() {
  const fir = useMemo(() => firBranchTexture(), []);
  const leaf = useMemo(() => leafClusterTexture(), []);
  const mats = useMemo(() => {
    const barkMat = new MeshStandardMaterial({ color: "#4a3a2c", roughness: 0.95 });
    const birchBark = new MeshStandardMaterial({ color: "#6b5a48", roughness: 0.95 });
    const firMat = new MeshStandardMaterial({ map: fir, alphaTest: 0.45, side: DoubleSide, roughness: 0.9, color: "#ffffff" });
    const leafMat = new MeshStandardMaterial({ map: leaf, alphaTest: 0.45, side: DoubleSide, roughness: 0.8, color: "#ffffff" });
    return { barkMat, birchBark, firMat, leafMat };
  }, [fir, leaf]);
  const data = useMemo(() => {
    const r = rng(2024);
    const kinds = [
      { g: firGeometry(1), m: [mats.barkMat, mats.firMat] },
      { g: firGeometry(2), m: [mats.barkMat, mats.firMat] },
      { g: firGeometry(3), m: [mats.barkMat, mats.firMat] },
      { g: broadleafGeometry(4), m: [mats.birchBark, mats.leafMat] },
      { g: broadleafGeometry(5), m: [mats.birchBark, mats.leafMat] },
    ];
    const placed: { m: Matrix4; c: Color }[][] = kinds.map(() => []);
    const o = new Object3D();
    let n = 0;
    for (let i = 0; i < 12000 && n < 1100; i++) {
      const rad = 34 + Math.pow(r(), 0.85) * 260;
      const a = r() * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      // Waldstücke und Lichtungen, freier Blick auf den See
      const dens = fbm(x / 60 + 3, z / 60 - 1, 4);
      if (dens < 0.49 - (rad > 140 ? 0.07 : 0)) continue;
      const le = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
      if (le < 1.5) continue;
      if (z > 0 && Math.abs(x - trackX(z)) < 6) continue;
      const k = dens > 0.57 || r() < 0.6 ? Math.floor(r() * 3) : 3 + Math.floor(r() * 2);
      const s = 0.75 + r() * 0.6;
      o.position.set(x, terrainHeight(x, z, f2) - 0.1, z);
      o.rotation.set((r() - 0.5) * 0.05, r() * Math.PI * 2, (r() - 0.5) * 0.05);
      o.scale.set(s * (0.9 + r() * 0.2), s * (0.9 + r() * 0.3), s * (0.9 + r() * 0.2));
      o.updateMatrix();
      const tint = k < 3 ? new Color().setHSL(0.3 + r() * 0.04, 0.25 + r() * 0.15, 0.42 + r() * 0.16) : new Color().setHSL(0.2 + r() * 0.06, 0.35, 0.5 + r() * 0.18);
      placed[k]!.push({ m: o.matrix.clone(), c: tint });
      n++;
    }
    return { kinds, placed };
  }, [mats]);
  const meshes = useMemo(
    () =>
      data.kinds.map((k, i) => {
        const list = data.placed[i]!;
        const im = new InstancedMesh(k.g, k.m, Math.max(1, list.length));
        list.forEach((p, j) => {
          im.setMatrixAt(j, p.m);
          im.setColorAt(j, p.c);
        });
        im.count = list.length;
        im.raycast = noRaycast;
        im.computeBoundingSphere();
        return im;
      }),
    [data],
  );
  useEffect(
    () => () => {
      data.kinds.forEach((k) => k.g.dispose());
      Object.values(mats).forEach((m) => m.dispose());
      fir?.dispose();
      leaf?.dispose();
      meshes.forEach((m) => m.dispose());
    },
    [data, mats, meshes, fir, leaf],
  );
  return (
    <group>
      {meshes.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </group>
  );
}
