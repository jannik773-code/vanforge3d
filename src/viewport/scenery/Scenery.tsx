import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  DirectionalLight,
  DodecahedronGeometry,
  DoubleSide,
  FogExp2,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PMREMGenerator,
  type PointLight,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector2,
  Vector3,
} from "three";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { fbm, ridged, rng, smoothstep, vnoise } from "./noise";
import { dirtMask, FIRE, LAKE, terrainHeight } from "./layout";
import { Forest, GrassField } from "./Vegetation";

/**
 * Natur-Szenerie um das Fahrzeug: Himmel mit Wolken (Tag) bzw. Sternenhimmel mit Mond (Nacht),
 * Bildbasiertes Licht aus einem echten HDR-Panorama (CC0, offline eingebettet), Wiese mit
 * windbewegten Grashalmen und Blumen, Stellplatz/Fahrspur aus Erde, Wald, See, Bergkette, Feuerstelle.
 *
 * Reine Darstellung: alle Teile sind für Mausklicks unsichtbar (kein Raycast) und beeinflussen
 * weder Planung noch Kollisionsprüfung.
 */

const noRaycast = () => null;
const SKY_R = 2400;

// ---------------------------------------------------------------- Umgebungslicht (HDRI)

const hdriCache = new Map<string, Promise<Texture>>();
function loadHdri(name: "forest" | "night"): Promise<Texture> {
  let p = hdriCache.get(name);
  if (!p) {
    const mod = name === "forest" ? import("@pmndrs/assets/hdri/forest.exr.js") : import("@pmndrs/assets/hdri/night.exr.js");
    p = mod.then((m) => new EXRLoader().loadAsync((m as { default: string }).default));
    hdriCache.set(name, p);
  }
  return p;
}

function HdriEnvironment({ night }: { night: boolean }) {
  const { gl, scene } = useThree();
  useEffect(() => {
    let disposed = false;
    let env: Texture | null = null;
    const pmrem = new PMREMGenerator(gl);
    loadHdri(night ? "night" : "forest")
      .then((tex) => {
        if (disposed) return;
        env = pmrem.fromEquirectangular(tex).texture;
        scene.environment = env;
        scene.environmentIntensity = night ? 0.16 : 0.85;
        // Panorama so drehen, dass die hellste Stelle grob zur Sonne passt
        scene.environmentRotation.set(0, night ? 0 : -1.1, 0);
      })
      .catch(() => {
        /* ohne HDRI bleibt das Licht aus Sonne und Himmel */
      });
    return () => {
      disposed = true;
      if (env && scene.environment === env) scene.environment = null;
      env?.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, night]);
  return null;
}

// ---------------------------------------------------------------- Himmel

const SKY_GLSL_NOISE = /* glsl */ `
float h13(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float n2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h12(i),h12(i+vec2(1,0)),u.x), mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),u.x), u.y); }
float fbm2(vec2 p){ float s=0., a=.5; for(int i=0;i<6;i++){ s+=a*n2(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s; }
`;

function SkyDome({ sunDir, moonDir, night }: { sunDir: Vector3; moonDir: Vector3; night: boolean }) {
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { uSun: { value: new Vector3() }, uMoon: { value: new Vector3() }, uNight: { value: 0 }, uTime: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position = p.xyww; }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uSun; uniform vec3 uMoon; uniform float uNight; uniform float uTime;
          varying vec3 vDir;
          ${SKY_GLSL_NOISE}
          void main(){
            vec3 d = normalize(vDir);
            float h = d.y;
            float hp = max(h, 0.0);
            // Tag: Rayleigh-ähnlicher Verlauf, Dunst am Horizont, Sonne mit Hof
            vec3 zen = vec3(0.10, 0.27, 0.66);
            vec3 hor = vec3(0.62, 0.74, 0.86);
            vec3 day = mix(hor, zen, pow(hp, 0.45));
            day = mix(day, vec3(0.50, 0.56, 0.58), smoothstep(0.0, -0.08, h));
            float sd = max(dot(d, uSun), 0.0);
            day += vec3(1.0, 0.85, 0.62) * (pow(sd, 6.0) * 0.22 + pow(sd, 64.0) * 0.6);
            day += vec3(1.0, 0.97, 0.9) * smoothstep(0.99955, 0.99975, sd) * 30.0;
            // Wolken (Schichtwolken + Cumulus), ziehen langsam
            if (h > 0.0) {
              vec2 uv = d.xz / (h + 0.12);
              float c = fbm2(uv * 1.1 + vec2(uTime * 0.004, uTime * 0.0015));
              float cov = smoothstep(0.52, 0.78, c) * smoothstep(0.0, 0.18, h);
              float lit = 0.82 + 0.25 * pow(sd, 3.0) - 0.22 * smoothstep(0.6, 0.85, c);
              day = mix(day, vec3(1.0, 0.99, 0.97) * lit, cov * 0.92);
            }
            // Nacht: dunkelblauer Verlauf, Sterne, Milchstraße, Mond
            vec3 nz = vec3(0.004, 0.008, 0.025);
            vec3 nh = vec3(0.035, 0.05, 0.10);
            vec3 nightCol = mix(nh, nz, pow(hp, 0.35));
            if (h > 0.0) {
              vec3 p = d * 260.0;
              vec3 cell = floor(p);
              float s = h13(cell);
              vec3 off = vec3(h13(cell + 1.3), h13(cell + 2.7), h13(cell + 4.1)) * 0.6 + 0.2;
              float dist = length(fract(p) - off);
              float star = smoothstep(0.12, 0.0, dist) * step(0.985, s) * (0.4 + 0.6 * h13(cell + 9.0));
              star *= 0.75 + 0.25 * sin(uTime * (2.0 + s * 6.0) + s * 40.0);
              nightCol += vec3(0.9, 0.95, 1.0) * star * 1.6 * smoothstep(0.0, 0.15, h);
              vec3 axis = normalize(vec3(0.35, 0.25, 0.9));
              float band = exp(-pow(dot(d, axis) * 4.5, 2.0));
              nightCol += vec3(0.10, 0.11, 0.16) * band * fbm2(d.xz * 6.0 + d.y * 3.0) * smoothstep(0.0, 0.3, h);
            }
            float md = max(dot(d, uMoon), 0.0);
            nightCol += vec3(0.75, 0.8, 0.9) * smoothstep(0.99935, 0.9996, md) * 3.0;
            nightCol += vec3(0.08, 0.1, 0.16) * pow(md, 40.0);
            vec3 col = mix(day, nightCol, uNight);
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => {
    mat.uniforms.uSun!.value.copy(sunDir);
    mat.uniforms.uMoon!.value.copy(moonDir);
    mat.uniforms.uNight!.value = night ? 1 : 0;
  }, [mat, sunDir, moonDir, night]);
  useFrame((_, dt) => {
    mat.uniforms.uTime!.value += dt;
  });
  return (
    <mesh material={mat} raycast={noRaycast} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[SKY_R, 48, 24]} />
    </mesh>
  );
}

// ---------------------------------------------------------------- Bodentexturen (prozedural)

function canvasTexture(size: number, paint: (ctx: CanvasRenderingContext2D, r: () => number) => void, seed: number, srgb = true): CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  paint(ctx, rng(seed));
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = SRGBColorSpace;
  return t;
}

/** Wiese von oben: dichte Halme in vielen Grüntönen, dazwischen trockene Halme und Erde. */
function grassTexture() {
  return canvasTexture(
    1024,
    (ctx, r) => {
      ctx.fillStyle = "#3f5a26";
      ctx.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(${60 + r() * 30},${50 + r() * 25},${25 + r() * 15},${0.25 + r() * 0.3})`;
        ctx.beginPath();
        ctx.arc(r() * 1024, r() * 1024, 2 + r() * 6, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 26000; i++) {
        const x = r() * 1024;
        const y = r() * 1024;
        const a = r() * Math.PI * 2;
        const l = 5 + r() * 14;
        const dry = r() < 0.1;
        const g = dry ? `rgba(${150 + r() * 50},${140 + r() * 40},${70 + r() * 30},0.8)` : `rgba(${45 + r() * 55},${85 + r() * 75},${25 + r() * 30},${0.55 + r() * 0.4})`;
        ctx.strokeStyle = g;
        ctx.lineWidth = 0.8 + r() * 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        ctx.stroke();
      }
    },
    11,
  );
}

/** Erde/Feinkies: Sand-/Brauntöne mit Steinchen, Schatten und Lichtkanten. */
function dirtTexture() {
  return canvasTexture(
    1024,
    (ctx, r) => {
      ctx.fillStyle = "#7d6b55";
      ctx.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 2500; i++) {
        ctx.fillStyle = `rgba(${95 + r() * 50},${80 + r() * 40},${60 + r() * 30},${0.2 + r() * 0.3})`;
        ctx.beginPath();
        ctx.arc(r() * 1024, r() * 1024, 3 + r() * 14, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 9000; i++) {
        const x = r() * 1024;
        const y = r() * 1024;
        const s = 1.2 + r() * r() * 7;
        const v = 110 + r() * 110;
        ctx.fillStyle = "rgba(30,24,18,0.45)";
        ctx.beginPath();
        ctx.ellipse(x + s * 0.35, y + s * 0.35, s, s * 0.8, r() * 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${v},${v * (0.88 + r() * 0.1)},${v * (0.75 + r() * 0.12)})`;
        ctx.beginPath();
        ctx.ellipse(x, y, s, s * 0.8, r() * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    23,
  );
}

function rippleNormalTexture() {
  return canvasTexture(
    512,
    (ctx, r) => {
      const img = ctx.createImageData(512, 512);
      const hgt = (x: number, y: number) => vnoise(x / 23, y / 9) * 0.6 + vnoise(x / 9 + 5, y / 4) * 0.3 + vnoise(x / 4, y / 2) * 0.1;
      for (let y = 0; y < 512; y++)
        for (let x = 0; x < 512; x++) {
          const dx = hgt((x + 1) % 512, y) - hgt((x + 511) % 512, y);
          const dy = hgt(x, (y + 1) % 512) - hgt(x, (y + 511) % 512);
          const i = (y * 512 + x) * 4;
          img.data[i] = 128 - dx * 300;
          img.data[i + 1] = 128 - dy * 300;
          img.data[i + 2] = 255;
          img.data[i + 3] = 255;
        }
      void r;
      ctx.putImageData(img, 0, 0);
    },
    5,
    false,
  );
}

// ---------------------------------------------------------------- Gelände

const GROUND_GLSL = /* glsl */ `
float gh(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float gn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(gh(i),gh(i+vec2(1,0)),u.x), mix(gh(i+vec2(0,1)),gh(i+vec2(1,1)),u.x), u.y); }
float trackX(float z){ return 6.0 * sin((z - 1.5) * 0.045) * smoothstep(0.0, 22.0, z - 1.5); }
float dirtMask(vec2 p){
  float n = gn(p * 1.3) - 0.5;
  float e = pow(p.x / 2.15, 2.0) + pow(p.y / 3.75, 2.0) + n * 0.35;
  float m = 1.0 - smoothstep(0.72, 1.1, e);
  if (p.y > 0.5) {
    float px = abs(p.x - trackX(p.y));
    float rut = 1.0 - smoothstep(0.16, 0.34, abs(px - 0.78) + n * 0.12);
    m = max(m, rut * (1.0 - smoothstep(35.0, 70.0, p.y)));
  }
  float fd = length(p - vec2(${FIRE.x.toFixed(2)}, ${FIRE.z.toFixed(2)}));
  m = max(m, 1.0 - smoothstep(0.9, 1.5, fd + n * 0.4));
  return m;
}
`;

function Ground({ night }: { night: boolean }) {
  const grass = useMemo(() => grassTexture(), []);
  const dirt = useMemo(() => dirtTexture(), []);
  const geo = useMemo(() => {
    // Feines Raster nah am Fahrzeug, gröber nach außen: radiales Netz
    const rings: number[] = [];
    for (let r = 0; r <= 1300; ) {
      rings.push(r);
      r += r < 30 ? 1 : r < 120 ? 4 : r < 400 ? 12 : 40;
    }
    const seg = 160;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const f2 = (x: number, z: number) => fbm(x, z, 5);
    pos.push(0, 0, 0);
    uv.push(0, 0);
    for (let i = 1; i < rings.length; i++) {
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const x = Math.cos(a) * rings[i]!;
        const z = Math.sin(a) * rings[i]!;
        pos.push(x, terrainHeight(x, z, f2), z);
        uv.push(x, z);
      }
    }
    for (let k = 0; k < seg; k++) idx.push(0, 1 + ((k + 1) % seg), 1 + k);
    for (let i = 1; i < rings.length - 1; i++) {
      const a0 = 1 + (i - 1) * seg;
      const a1 = 1 + i * seg;
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg;
        idx.push(a0 + k, a0 + k1, a1 + k, a0 + k1, a1 + k1, a1 + k);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, []);
  const mat = useMemo(() => {
    const m = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.97, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.tGrass = { value: grass };
      sh.uniforms.tDirt = { value: dirt };
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vGp; varying float vGy;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGp = position.xz; vGy = position.y;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D tGrass; uniform sampler2D tDirt; varying vec2 vGp; varying float vGy;\n" + GROUND_GLSL)
        .replace(
          "#include <map_fragment>",
          /* glsl */ `
          float macro = gn(vGp * 0.045) * 0.6 + gn(vGp * 0.21) * 0.4;
          // zwei Maßstäbe mischen, damit keine Kachelung sichtbar ist
          vec3 g1 = texture2D(tGrass, vGp / 3.1).rgb;
          vec3 g2 = texture2D(tGrass, vGp / 11.7 + 0.37).rgb;
          vec3 gcol = mix(g1, g2, 0.35) * mix(vec3(0.78, 0.86, 0.72), vec3(1.12, 1.08, 0.86), macro);
          // Schilf/feuchte Wiese am See dunkler und satter
          vec2 lk = (vGp - vec2(${LAKE.x.toFixed(1)}, ${LAKE.z.toFixed(1)})) / vec2(${LAKE.rx.toFixed(1)}, ${LAKE.rz.toFixed(1)});
          float shore = 1.0 - smoothstep(0.95, 1.35, length(lk));
          gcol = mix(gcol, gcol * vec3(0.7, 0.85, 0.7), shore);
          vec3 dcol = texture2D(tDirt, vGp / 1.6).rgb * mix(0.85, 1.08, gn(vGp * 0.7));
          float dm = dirtMask(vGp);
          // Ufer: Kies/Schlamm unter Wasserlinie
          float wet = smoothstep(-0.05, -0.45, vGy);
          vec3 col = mix(gcol, dcol, dm);
          col = mix(col, dcol * vec3(0.55, 0.55, 0.5), wet);
          // weit entfernte Wiese leicht entsättigt (Luftperspektive kommt zusätzlich vom Nebel)
          diffuseColor.rgb *= col;
          `,
        )
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.95, 0.88, dirtMask(vGp));");
    };
    m.customProgramCacheKey = () => "vf-ground";
    return m;
  }, [grass, dirt]);
  useEffect(() => () => [geo, mat, grass, dirt].forEach((x) => x?.dispose()), [geo, mat, grass, dirt]);
  void night;
  return <mesh geometry={geo} material={mat} receiveShadow raycast={noRaycast} />;
}

// ---------------------------------------------------------------- Blumen

function Flowers() {
  const ref = useRef<InstancedMesh>(null);
  const { geo, mat, items } = useMemo(() => {
    const g = new IcosahedronGeometry(0.02, 0);
    g.scale(1, 0.55, 1);
    const m = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 });
    const r = rng(5);
    const palette = ["#f4f1e8", "#f4f1e8", "#f6d33c", "#f6d33c", "#9a7fd1", "#e9e2f5", "#e85d4a"];
    const items: { m: Matrix4; c: Color }[] = [];
    const o = new Object3D();
    const f2 = (x: number, z: number) => fbm(x, z, 4);
    for (let i = 0; i < 2600 && items.length < 1400; i++) {
      // in Gruppen (Blumeninseln)
      const cx = (r() - 0.5) * 50;
      const cz = (r() - 0.5) * 50;
      const col = new Color(palette[Math.floor(r() * palette.length)]!);
      for (let k = 0; k < 6; k++) {
        const x = cx + (r() - 0.5) * 1.6;
        const z = cz + (r() - 0.5) * 1.6;
        if (dirtMask(x, z) > 0.2 || Math.hypot(x, z) < 3.2) continue;
        o.position.set(x, terrainHeight(x, z, f2) + 0.12 + r() * 0.2, z);
        o.rotation.set(r(), r() * 6, r());
        o.scale.setScalar(0.7 + r() * 0.7);
        o.updateMatrix();
        items.push({ m: o.matrix.clone(), c: col });
      }
    }
    return { geo: g, mat: m, items };
  }, []);
  useEffect(() => {
    const im = ref.current;
    if (!im) return;
    items.forEach((it, i) => {
      im.setMatrixAt(i, it.m);
      im.setColorAt(i, it.c);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [items]);
  useEffect(() => () => [geo, mat].forEach((x) => x.dispose()), [geo, mat]);
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} raycast={noRaycast} />;
}

// ---------------------------------------------------------------- Hilfen

function jitter(g: BufferGeometry, amount: number, seed: number) {
  const r = rng(seed);
  const pos = g.attributes.position!;
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let o = seen.get(k);
    if (!o) {
      o = [(r() - 0.5) * amount, (r() - 0.5) * amount * 0.6, (r() - 0.5) * amount];
      seen.set(k, o);
    }
    pos.setXYZ(i, pos.getX(i) + o[0], pos.getY(i) + o[1], pos.getZ(i) + o[2]);
  }
  return g;
}

// ---------------------------------------------------------------- Berge

function Mountains() {
  const geo = useMemo(() => {
    const radial = 46;
    const seg = 320;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= radial; i++) {
      const t = i / radial;
      const rad = 760 + t * 1100;
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2;
        const x = Math.cos(a) * rad;
        const z = Math.sin(a) * rad;
        // Hauptkamm hinter dem See (Blickrichtung der Startansicht), sonst niedrigere Hügelketten
        const toward = Math.max(0, Math.cos(a - Math.atan2(LAKE.z, LAKE.x)));
        const amp = 70 + 230 * Math.pow(toward, 1.5);
        const ridge = ridged(x / 520, z / 520, 6);
        const prof = smoothstep(0, 0.22, t) * (1 - 0.35 * smoothstep(0.7, 1, t));
        const hgt = ridge * amp * prof + fbm(x / 200, z / 200, 4) * 40 * prof - 12;
        pos.push(x, hgt, z);
        // Farbe: bewaldete Hänge, Fels, Schnee (nach Höhe und Rauschen)
        const n = vnoise(x / 40, z / 40);
        const snow = smoothstep(190 + n * 50, 235 + n * 50, hgt);
        const rock = smoothstep(95 + n * 40, 160 + n * 40, hgt);
        const c = new Color(0.1, 0.17, 0.09).lerp(new Color(0.33, 0.32, 0.31), rock).lerp(new Color(0.92, 0.94, 0.97), snow);
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < radial; i++)
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg;
        const a = i * seg + k;
        const b = i * seg + k1;
        const c = (i + 1) * seg + k;
        const d = (i + 1) * seg + k1;
        idx.push(a, b, c, b, d, c);
      }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, []);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <mesh geometry={geo} raycast={noRaycast}>
      <meshStandardMaterial vertexColors roughness={0.95} />
    </mesh>
  );
}

// ---------------------------------------------------------------- See

function Lake() {
  const normal = useMemo(() => rippleNormalTexture(), []);
  const geo = useMemo(() => {
    const g = new CircleGeometry(1, 96);
    g.rotateX(-Math.PI / 2);
    g.scale(LAKE.rx * 1.25, 1, LAKE.rz * 1.25);
    return g;
  }, []);
  const mat = useMemo(() => {
    const m = new MeshPhysicalMaterial({ color: "#1d3a40", roughness: 0.04, metalness: 0, ior: 1.33, normalMap: normal, normalScale: new Vector2(0.35, 0.35), envMapIntensity: 1.6 });
    if (normal) normal.repeat.set(18, 18);
    return m;
  }, [normal]);
  useFrame((_, dt) => {
    if (normal) normal.offset.x += dt * 0.004;
  });
  useEffect(() => () => [geo, mat, normal].forEach((x) => x?.dispose()), [geo, mat, normal]);
  return <mesh geometry={geo} material={mat} position={[LAKE.x, -0.25, LAKE.z]} raycast={noRaycast} />;
}

// ---------------------------------------------------------------- Steine

function rockGeometry(seed: number) {
  const g = jitter(new DodecahedronGeometry(1, 1), 0.35, seed);
  g.scale(1, 0.6, 0.85);
  g.computeVertexNormals();
  return g;
}

function Rocks() {
  const ref = useRef<InstancedMesh>(null);
  const { geo, items } = useMemo(() => {
    const g = rockGeometry(9);
    const r = rng(31);
    const f2 = (x: number, z: number) => fbm(x, z, 5);
    const items: Matrix4[] = [];
    const o = new Object3D();
    // Steinring der Feuerstelle
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2;
      o.position.set(FIRE.x + Math.cos(a) * 0.55, 0.04, FIRE.z + Math.sin(a) * 0.55);
      o.rotation.set(r(), r() * 6, r() * 0.3);
      o.scale.set(0.13 + r() * 0.05, 0.11 + r() * 0.04, 0.12 + r() * 0.05);
      o.updateMatrix();
      items.push(o.matrix.clone());
    }
    // Findlinge und Steine in der Wiese
    for (let i = 0; i < 60; i++) {
      const rad = 6 + r() * 70;
      const a = r() * Math.PI * 2;
      const x = Math.cos(a) * rad;
      const z = Math.sin(a) * rad;
      if (dirtMask(x, z) > 0.3) continue;
      const big = r() < 0.15;
      const s = big ? 0.6 + r() * 1.1 : 0.1 + r() * 0.3;
      o.position.set(x, terrainHeight(x, z, f2) + s * 0.15, z);
      o.rotation.set(r() * 0.4, r() * 6, r() * 0.4);
      o.scale.set(s * (0.8 + r() * 0.5), s * (0.6 + r() * 0.4), s);
      o.updateMatrix();
      items.push(o.matrix.clone());
    }
    return { geo: g, items };
  }, []);
  useEffect(() => {
    const im = ref.current;
    if (!im) return;
    items.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }, [items]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <instancedMesh ref={ref} args={[geo, undefined, items.length]} castShadow receiveShadow raycast={noRaycast}>
      <meshStandardMaterial color="#8a8780" roughness={0.93} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------- Feuerstelle (nachts mit Feuer)

function Campfire({ night }: { night: boolean }) {
  const light = useRef<PointLight>(null);
  const flameMat = useMemo(
    () =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
        fragmentShader: /* glsl */ `
          uniform float uTime; varying vec2 vUv;
          ${SKY_GLSL_NOISE}
          void main(){
            vec2 uv = vUv;
            float n = fbm2(vec2(uv.x * 3.0, uv.y * 2.2 - uTime * 2.4));
            float w = (1.0 - uv.y) * 0.42 + 0.06;
            float shape = smoothstep(w, w * 0.35, abs(uv.x - 0.5 + (n - 0.5) * 0.25 * uv.y));
            shape *= smoothstep(1.0, 0.25, uv.y + (n - 0.5) * 0.5) * smoothstep(0.0, 0.08, uv.y);
            vec3 col = mix(vec3(1.0, 0.25, 0.02), vec3(1.0, 0.85, 0.4), smoothstep(0.55, 0.0, uv.y) * shape);
            gl_FragColor = vec4(col * shape * 2.2, shape);
          }`,
      }),
    [],
  );
  useEffect(() => () => flameMat.dispose(), [flameMat]);
  useFrame((_, dt) => {
    flameMat.uniforms.uTime!.value += dt;
    if (light.current) {
      const t = flameMat.uniforms.uTime!.value;
      light.current.intensity = 3.6 + Math.sin(t * 13) * 0.45 + Math.sin(t * 7.3) * 0.55 + Math.sin(t * 23.1) * 0.25;
    }
  });
  const logs = [
    { r: [0, 0.3, 1.1], p: [0.0, 0.12, 0.0] },
    { r: [0, 2.3, 1.15], p: [0.0, 0.12, 0.0] },
    { r: [0, 4.4, 1.12], p: [0.0, 0.12, 0.0] },
    { r: [0, 1.2, Math.PI / 2], p: [0.05, 0.05, 0.05] },
  ] as const;
  return (
    <group position={[FIRE.x, 0, FIRE.z]}>
      {logs.map((l, i) => (
        <mesh key={i} position={l.p as unknown as [number, number, number]} rotation={l.r as unknown as [number, number, number]} castShadow raycast={noRaycast}>
          <cylinderGeometry args={[0.045, 0.055, 0.6, 8]} />
          <meshStandardMaterial color={night ? "#2a1a12" : "#3b2a1e"} roughness={0.95} emissive="#ff4a10" emissiveIntensity={night ? 0.35 : 0} />
        </mesh>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]} raycast={noRaycast}>
        <circleGeometry args={[0.45, 24]} />
        <meshStandardMaterial color="#1c1a18" roughness={1} emissive="#ff5a10" emissiveIntensity={night ? 0.6 : 0} />
      </mesh>
      {night && (
        <group>
          {[0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => (
            <mesh key={a} rotation={[0, a, 0]} position={[0, 0.42, 0]} material={flameMat} raycast={noRaycast}>
              <planeGeometry args={[0.6, 0.85]} />
            </mesh>
          ))}
          <pointLight ref={light} position={[0, 0.5, 0]} color="#ff8a3a" intensity={3.6} distance={16} decay={2} />
        </group>
      )}
    </group>
  );
}

// ---------------------------------------------------------------- Licht

function SunLight({ dir, color, intensity, center }: { dir: Vector3; color: string; intensity: number; center: Vector3 }) {
  const light = useMemo(() => {
    const l = new DirectionalLight(color, intensity);
    l.castShadow = true;
    l.shadow.mapSize.set(4096, 4096);
    const s = l.shadow.camera;
    s.left = -7;
    s.right = 7;
    s.top = 7;
    s.bottom = -7;
    s.near = 1;
    s.far = 60;
    l.shadow.bias = -0.00015;
    l.shadow.normalBias = 0.025;
    l.shadow.radius = 3;
    return l;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    light.color.set(color);
    light.intensity = intensity;
    light.position.copy(center).addScaledVector(dir, 25);
    light.target.position.copy(center);
    light.target.updateMatrixWorld();
    light.shadow.needsUpdate = true;
  }, [light, dir, color, intensity, center]);
  useEffect(() => () => light.dispose(), [light]);
  return (
    <>
      <primitive object={light} />
      <primitive object={light.target} />
    </>
  );
}

// ---------------------------------------------------------------- Szene

export const SUN_DIR = new Vector3(0.72, 0.52, -0.2).normalize();
export const MOON_DIR = new Vector3(-0.45, 0.48, -0.75).normalize();
const FOG_DAY = new Color().setRGB(0.62, 0.72, 0.82);
const FOG_NIGHT = new Color().setRGB(0.03, 0.045, 0.085);

function Atmosphere({ night }: { night: boolean }) {
  const { scene } = useThree();
  useEffect(() => {
    const prev = scene.fog;
    scene.fog = new FogExp2(night ? FOG_NIGHT : FOG_DAY, night ? 0.0032 : 0.00105);
    return () => {
      scene.fog = prev;
    };
  }, [scene, night]);
  return null;
}

/**
 * @param center Fahrzeugmitte am Boden (Weltkoordinaten, m)
 * @param interior Position der Innenraumleuchte (Weltkoordinaten), nachts warmweiß an
 */
export function Scenery({ center, night, interior }: { center: Vector3; night: boolean; interior: Vector3 }) {
  return (
    <group>
      <HdriEnvironment night={night} />
      <Atmosphere night={night} />
      <group position={center}>
        <SkyDome sunDir={SUN_DIR} moonDir={MOON_DIR} night={night} />
        <Ground night={night} />
        <GrassField />
        <Flowers />
        <Rocks />
        <Forest />
        <Mountains />
        <Lake />
        <Campfire night={night} />
      </group>
      {night ? (
        <>
          <SunLight dir={MOON_DIR} color="#a9bcff" intensity={0.7} center={center} />
          <hemisphereLight args={["#34477a", "#0b0f08", 0.32]} />
          <pointLight position={interior} color="#ffc98a" intensity={1.6} distance={4.5} decay={1.4} />
        </>
      ) : (
        <>
          <SunLight dir={SUN_DIR} color="#fff2df" intensity={2.7} center={center} />
          <hemisphereLight args={["#cfe2ff", "#4f5d31", 0.32]} />
        </>
      )}
    </group>
  );
}
