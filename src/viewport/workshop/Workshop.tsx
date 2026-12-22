import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Group, type Texture, type Vector3 } from "three";
import { HdriEnvironment } from "../render/environment";
import { photoListeners, texturesFor, tileOf, type Look } from "../materialLook";
import { HALL, BAY, wallVisible, type WallSide } from "../../core/workshopLayout";

/**
 * Small, tidy workshop around the vehicle (display only, never part of collision or the bill of materials).
 *
 * Lighting is deliberately studio-like: an HDR panorama for reflections, a strong hemisphere/ambient base and two
 * opposed, shadowless directional lights. Nothing in the planning view casts a shadow, so the van, its interior and
 * the workshop stay evenly bright from every camera position. The ceiling LED fixtures are emissive, so the
 * path-traced photo mode gets real light from them.
 *
 * Walls are single-sided and face inward, and each wall group (wall + what stands against it) hides itself while the
 * camera is behind it. Orbiting out of the hall therefore looks into the room like a dollhouse instead of at a wall.
 *
 * Coordinates: metres, origin on the floor below the vehicle centre; x = right (sliding door side), z = rear,
 * y = up. The vehicle front points to −z.
 */

const noRaycast = () => null;

type V3 = [number, number, number];

/** Photographed surface of a material look, tiled at real scale over a w × h (m) face. */
function useSurface(look: Look, color: string, w: number, h: number) {
  const tex = useMemo(() => {
    const t = texturesFor(look, color);
    if (!t) return null;
    const [tu, tv] = tileOf(look);
    const out = { map: t.map.clone(), normalMap: t.normal.clone(), roughnessMap: t.roughness.clone() };
    for (const x of Object.values(out)) {
      x.wrapS = x.wrapT = RepeatWrapping;
      x.repeat.set((w * 1000) / tu, (h * 1000) / tv);
    }
    return out;
  }, [look, color, w, h]);
  // the clones share the canvases; refresh them when the photographed scan has been painted in
  useEffect(() => {
    if (!tex) return;
    const fn = () => Object.values(tex).forEach((t) => (t.needsUpdate = true));
    photoListeners.add(fn);
    return () => void photoListeners.delete(fn);
  }, [tex]);
  return tex ?? {};
}

/** Perforated hardboard (pegboard), 25 mm hole pitch. */
function usePegboard(w: number, h: number): Texture | null {
  return useMemo(() => {
    if (typeof document === "undefined") return null;
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#c9a77c";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#3b2e22";
    // 8 × 8 holes per 200 mm tile
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 8; j++) {
        ctx.beginPath();
        ctx.arc(8 + i * 16, 8 + j * 16, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    const t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(w / 0.2, h / 0.2);
    t.anisotropy = 4;
    return t;
  }, [w, h]);
}

interface BoxProps {
  p: V3;
  s: V3;
  c: string;
  r?: number;
  m?: number;
  e?: string;
  ei?: number;
  rot?: V3;
}
function Box({ p, s, c, r = 0.7, m = 0, e, ei = 1, rot }: BoxProps) {
  return (
    <mesh position={p} rotation={rot} raycast={noRaycast}>
      <boxGeometry args={s} />
      <meshStandardMaterial color={c} roughness={r} metalness={m} emissive={e ?? "#000000"} emissiveIntensity={e ? ei : 0} />
    </mesh>
  );
}
function Cyl({ p, rad, h, c, r = 0.6, m = 0, rot, seg = 20 }: { p: V3; rad: number; h: number; c: string; r?: number; m?: number; rot?: V3; seg?: number }) {
  return (
    <mesh position={p} rotation={rot} raycast={noRaycast}>
      <cylinderGeometry args={[rad, rad, h, seg]} />
      <meshStandardMaterial color={c} roughness={r} metalness={m} />
    </mesh>
  );
}

/** Wall group that hides itself (with everything mounted on it) while the camera is outside the hall on its side. */
function Side({ side, center, children }: { side: WallSide; center: Vector3; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(({ camera }) => {
    if (!ref.current) return;
    ref.current.visible = wallVisible(side, camera.position.x - center.x, camera.position.y - center.y, camera.position.z - center.z);
  });
  return <group ref={ref}>{children}</group>;
}

/** Painted wall with a plywood dado (1.25 m) and a skirting board; `w` along the wall, built in the XY plane facing +z. */
function Wall({ w, openings = [] }: { w: number; openings?: { x: number; w: number; h: number }[] }) {
  const paint = useSurface("painted", "#eeece7", w, HALL.height);
  const ply = useSurface("plywood", "#dcc49c", w, 1.25);
  // The dado is split around floor-level openings (doors)
  const dado: [number, number][] = [];
  let x0 = -w / 2;
  for (const o of [...openings].sort((a, b) => a.x - b.x)) {
    dado.push([x0, o.x - o.w / 2]);
    x0 = o.x + o.w / 2;
  }
  dado.push([x0, w / 2]);
  return (
    <group>
      <mesh position={[0, HALL.height / 2, 0]} raycast={noRaycast}>
        <planeGeometry args={[w, HALL.height]} />
        <meshStandardMaterial color="#ffffff" roughness={0.9} {...paint} />
      </mesh>
      {dado.map(([a, b], i) =>
        b - a > 0.05 ? (
          <group key={i}>
            <mesh position={[(a + b) / 2, 0.625, 0.009]} raycast={noRaycast}>
              <boxGeometry args={[b - a, 1.25, 0.018]} />
              <meshStandardMaterial color="#ffffff" roughness={0.75} {...ply} />
            </mesh>
            {/* panel joints every 1.25 m and a top cap */}
            {Array.from({ length: Math.floor((b - a) / 1.25) }, (_, k) => (
              <Box key={k} p={[a + (k + 1) * 1.25, 0.625, 0.019]} s={[0.004, 1.25, 0.002]} c="#8a7356" />
            ))}
            <Box p={[(a + b) / 2, 1.26, 0.016]} s={[b - a, 0.025, 0.032]} c="#c8ad84" r={0.6} />
            <Box p={[(a + b) / 2, 0.04, 0.02]} s={[b - a, 0.08, 0.02]} c="#6f7378" r={0.5} />
          </group>
        ) : null,
      )}
    </group>
  );
}

/** Glazed window with a dark aluminium frame; daylight behind it (bright glass), dark at night. */
function Window({ p, w, h, night }: { p: V3; w: number; h: number; night: boolean }) {
  return (
    <group position={p}>
      <Box p={[0, 0, 0.01]} s={[w + 0.08, h + 0.08, 0.03]} c="#3b4047" r={0.4} m={0.6} />
      <Box p={[0, 0, 0.028]} s={[w, h, 0.005]} c={night ? "#121a28" : "#e9f2fb"} r={0.1} e={night ? undefined : "#eaf3ff"} ei={0.9} />
      <Box p={[0, 0, 0.034]} s={[0.03, h, 0.012]} c="#3b4047" r={0.4} m={0.6} />
      <Box p={[0, -h / 2 - 0.05, 0.05]} s={[w + 0.12, 0.025, 0.1]} c="#d9d6d0" r={0.5} />
    </group>
  );
}

/** Workbench with butcher-block top, drawer cabinet, pegboard with tools, shelf and under-shelf LED. */
function Workbench({ len }: { len: number }) {
  const top = useSurface("butcherblock", "#c79a63", len, 0.7);
  const peg = usePegboard(len - 0.2, 1.0);
  const drawers = Math.floor(len / 0.6);
  return (
    <group>
      {/* top */}
      <mesh position={[0, 0.9, 0.37]} raycast={noRaycast}>
        <boxGeometry args={[len, 0.04, 0.7]} />
        <meshStandardMaterial color="#ffffff" roughness={0.55} {...top} />
      </mesh>
      {/* cabinet: anthracite carcass, light grey drawer fronts */}
      <Box p={[0, 0.46, 0.34]} s={[len - 0.04, 0.84, 0.62]} c="#3a3f46" r={0.5} m={0.3} />
      {Array.from({ length: drawers }, (_, i) => {
        const x = -len / 2 + 0.3 + (i * (len - 0.6)) / Math.max(1, drawers - 1);
        return [0, 1, 2, 3].map((k) => (
          <group key={`${i}-${k}`}>
            <Box p={[x, 0.17 + k * 0.19, 0.655]} s={[0.56, 0.175, 0.012]} c="#c7ccd2" r={0.45} m={0.2} />
            <Box p={[x, 0.225 + k * 0.19, 0.668]} s={[0.36, 0.018, 0.018]} c="#8d949c" r={0.3} m={0.8} />
          </group>
        ));
      })}
      {/* pegboard */}
      <mesh position={[0, 1.65, 0.012]} raycast={noRaycast}>
        <boxGeometry args={[len - 0.2, 1.0, 0.006]} />
        <meshStandardMaterial color="#ffffff" map={peg} roughness={0.8} />
      </mesh>
      <Tools len={len - 0.2} />
      {/* shelf with LED strip underneath */}
      <Box p={[0, 2.26, 0.16]} s={[len, 0.03, 0.3]} c="#d8be93" r={0.6} />
      <Box p={[0, 2.238, 0.27]} s={[len - 0.1, 0.012, 0.03]} c="#ffffff" e="#fff6e8" ei={2.2} />
      {[-0.5, 0, 0.5].map((f) => (
        <Box key={f} p={[f * (len - 0.3), 2.2, 0.04]} s={[0.03, 0.1, 0.08]} c="#3a3f46" m={0.5} r={0.4} />
      ))}
      {/* storage boxes on the shelf */}
      {Array.from({ length: Math.floor(len / 0.45) }, (_, i) => (
        <Box key={i} p={[-len / 2 + 0.3 + i * 0.45, 2.36, 0.16]} s={[0.4, 0.17, 0.26]} c={i % 3 === 1 ? "#2f6db0" : "#a3a9b0"} r={0.55} />
      ))}
      {/* bench vise and a few items on the top */}
      <group position={[len / 2 - 0.25, 0.98, 0.55]}>
        <Box p={[0, 0, 0]} s={[0.16, 0.12, 0.2]} c="#2c5aa0" r={0.4} m={0.4} />
        <Box p={[0, 0.02, 0.15]} s={[0.16, 0.1, 0.06]} c="#2c5aa0" r={0.4} m={0.4} />
        <Cyl p={[0, 0.02, 0.26]} rad={0.012} h={0.22} c="#b8bec5" m={0.9} r={0.25} rot={[Math.PI / 2, 0, 0]} />
      </group>
      <Box p={[-len / 2 + 0.5, 0.99, 0.4]} s={[0.36, 0.14, 0.22]} c="#c8302b" r={0.45} />
      <Box p={[-len / 2 + 0.5, 1.075, 0.4]} s={[0.2, 0.03, 0.03]} c="#222" r={0.5} />
      <Cyl p={[-0.2, 0.96, 0.45]} rad={0.04} h={0.08} c="#d4a020" r={0.5} />
      <Box p={[0.3, 0.93, 0.42]} s={[0.6, 0.018, 0.3]} c="#e3d3b5" r={0.7} rot={[0, 0.08, 0]} />
    </group>
  );
}

/** Hand tools on the pegboard: spanners graded by size, screwdrivers, hammers, a saw, pliers. */
function Tools({ len }: { len: number }) {
  const x0 = -len / 2;
  const items: ReactNode[] = [];
  // combination spanners
  for (let i = 0; i < 10; i++) {
    const l = 0.13 + i * 0.012;
    items.push(<Box key={`s${i}`} p={[x0 + 0.2 + i * 0.045, 1.55, 0.025]} s={[0.018, l, 0.006]} c="#c2c8ce" m={0.9} r={0.25} />);
  }
  // screwdrivers with coloured handles
  for (let i = 0; i < 7; i++) {
    const x = x0 + 0.8 + i * 0.05;
    items.push(<Cyl key={`d${i}`} p={[x, 1.86, 0.035]} rad={0.013} h={0.1} c={i % 2 ? "#d23a2c" : "#f0c23a"} r={0.5} />);
    items.push(<Cyl key={`dd${i}`} p={[x, 1.75, 0.035]} rad={0.003} h={0.12 + (i % 3) * 0.03} c="#c9ced3" m={0.9} r={0.25} />);
  }
  // hammers
  for (let i = 0; i < 2; i++) {
    const x = x0 + 1.35 + i * 0.16;
    items.push(<Cyl key={`h${i}`} p={[x, 1.5, 0.03]} rad={0.012} h={0.3} c="#b0834c" r={0.6} />);
    items.push(<Box key={`hh${i}`} p={[x, 1.66, 0.035]} s={[0.11, 0.03, 0.03]} c="#3d4248" m={0.7} r={0.35} />);
  }
  // saw
  items.push(<Box key="saw" p={[x0 + 1.85, 1.6, 0.022]} s={[0.12, 0.45, 0.002]} c="#cfd4d8" m={0.9} r={0.2} rot={[0, 0, 0.06]} />);
  items.push(<Box key="sawh" p={[x0 + 1.85, 1.86, 0.03]} s={[0.12, 0.1, 0.025]} c="#2b2b2b" r={0.6} />);
  // pliers and clamps
  for (let i = 0; i < 4; i++) {
    items.push(<Box key={`p${i}`} p={[x0 + 2.1 + i * 0.07, 1.52, 0.03]} s={[0.03, 0.18, 0.012]} c={i < 2 ? "#d23a2c" : "#2f6db0"} r={0.5} />);
  }
  for (let i = 0; i < 3; i++) {
    const x = x0 + 2.45 + i * 0.12;
    if (x > len / 2 - 0.08) break;
    items.push(<Box key={`c${i}`} p={[x, 1.68, 0.03]} s={[0.012, 0.32, 0.02]} c="#8c939a" m={0.8} r={0.3} />);
    items.push(<Box key={`cj${i}`} p={[x + 0.03, 1.58, 0.035]} s={[0.07, 0.03, 0.03]} c="#e25d1f" r={0.5} />);
  }
  return <group>{items}</group>;
}

/** Open steel shelving with plywood shelves, euro boxes and paint cans. */
function Shelving({ len }: { len: number }) {
  const levels = [0.12, 0.62, 1.12, 1.62, 2.12];
  return (
    <group>
      {[-len / 2 + 0.02, len / 2 - 0.02].flatMap((x) =>
        [0.03, 0.47].map((z) => <Box key={`${x}${z}`} p={[x, 1.15, z]} s={[0.035, 2.3, 0.035]} c="#5a6068" m={0.5} r={0.4} />),
      )}
      {levels.map((y, i) => (
        <group key={i}>
          <Box p={[0, y, 0.25]} s={[len, 0.022, 0.5]} c="#dcc49c" r={0.7} />
          {Array.from({ length: Math.floor((len - 0.1) / 0.42) }, (_, k) => {
            const x = -len / 2 + 0.26 + k * 0.42;
            const kind = (i * 7 + k * 3) % 5;
            if (i === levels.length - 1 && kind > 2) return null;
            if (kind === 4)
              return (
                <group key={k}>
                  <Cyl p={[x - 0.08, y + 0.1, 0.22]} rad={0.08} h={0.18} c="#c6cbd0" m={0.8} r={0.3} />
                  <Cyl p={[x + 0.1, y + 0.08, 0.28]} rad={0.065} h={0.14} c="#e9e4da" r={0.5} />
                </group>
              );
            return <Box key={k} p={[x, y + 0.13, 0.26]} s={[0.38, 0.24, 0.44]} c={kind === 1 ? "#2f6db0" : kind === 3 ? "#d9a520" : "#9ea4ab"} r={0.55} />;
          })}
        </group>
      ))}
    </group>
  );
}

/** Vertical sheet rack with plywood boards leaning in it. */
function SheetRack() {
  const ply = useSurface("plywood", "#dcc49c", 1.25, 2.5);
  return (
    <group>
      <Box p={[0, 0.05, 0.35]} s={[1.4, 0.1, 0.7]} c="#3a3f46" m={0.4} r={0.5} />
      {[-0.68, 0.68].map((x) => (
        <Box key={x} p={[x, 1.1, 0.35]} s={[0.04, 2.2, 0.7]} c="#3a3f46" m={0.4} r={0.5} />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} position={[0, 1.33, 0.12 + i * 0.022]} rotation={[-0.06, 0, 0]} raycast={noRaycast}>
          <boxGeometry args={[1.25, 2.5, 0.018]} />
          <meshStandardMaterial color={i === 5 ? "#e6d6b8" : "#ffffff"} roughness={0.75} {...ply} />
        </mesh>
      ))}
    </group>
  );
}

/** Red rolling tool trolley. */
function Trolley() {
  return (
    <group>
      <Box p={[0, 0.5, 0]} s={[0.75, 0.82, 0.46]} c="#c8302b" r={0.4} m={0.3} />
      <Box p={[0, 0.93, 0]} s={[0.79, 0.03, 0.5]} c="#2b2e33" r={0.7} />
      {[0, 1, 2, 3, 4].map((k) => (
        <group key={k}>
          <Box p={[0, 0.2 + k * 0.15, 0.234]} s={[0.7, 0.135, 0.008]} c="#b72a25" r={0.4} m={0.3} />
          <Box p={[0, 0.25 + k * 0.15, 0.245]} s={[0.5, 0.015, 0.015]} c="#c0c6cc" r={0.3} m={0.8} />
        </group>
      ))}
      {[-0.3, 0.3].flatMap((x) => [-0.17, 0.17].map((z) => <Cyl key={`${x}${z}`} p={[x, 0.05, z]} rad={0.045} h={0.035} c="#202226" rot={[0, 0, Math.PI / 2]} />))}
    </group>
  );
}

/** Tall two-door metal locker. */
function Locker() {
  return (
    <group>
      <Box p={[0, 0.95, 0.25]} s={[0.9, 1.9, 0.5]} c="#c5cad0" r={0.45} m={0.3} />
      <Box p={[0, 0.95, 0.501]} s={[0.004, 1.86, 0.004]} c="#6a7078" />
      {[-0.06, 0.06].map((x) => (
        <Box key={x} p={[x, 1.05, 0.51]} s={[0.015, 0.16, 0.02]} c="#3b4047" m={0.7} r={0.3} />
      ))}
      {[-0.225, 0.225].flatMap((x) => [1.6, 1.64, 1.68].map((y) => <Box key={`${x}${y}`} p={[x, y, 0.502]} s={[0.25, 0.012, 0.003]} c="#8f959c" />))}
    </group>
  );
}

/** Sectional garage door (in the rear wall), four panels with a glazed row. */
function SectionalDoor({ w, h, night }: { w: number; h: number; night: boolean }) {
  const ph = h / 4;
  return (
    <group>
      <Box p={[0, h / 2, 0.02]} s={[w + 0.2, h + 0.1, 0.04]} c="#5a6068" m={0.4} r={0.5} />
      {[0, 1, 2, 3].map((k) => (
        <group key={k}>
          <Box p={[0, ph * (k + 0.5), 0.05]} s={[w, ph - 0.012, 0.03]} c="#e7e9ec" r={0.45} m={0.15} />
          {k !== 2 &&
            [0.25, 0.5, 0.75].map((f) => <Box key={f} p={[0, ph * k + ph * f, 0.066]} s={[w - 0.04, 0.006, 0.002]} c="#c4c8cd" r={0.5} />)}
          {k === 2 &&
            Array.from({ length: 4 }, (_, i) => (
              <Box key={i} p={[-w / 2 + w / 8 + (i * w) / 4, ph * 2.5, 0.067]} s={[w / 4 - 0.18, ph * 0.5, 0.004]} c={night ? "#121a28" : "#e9f2fb"} r={0.1} e={night ? undefined : "#eaf3ff"} ei={0.9} />
            ))}
        </group>
      ))}
      <Box p={[0, 0.02, 0.1]} s={[w, 0.04, 0.06]} c="#202226" r={0.8} />
    </group>
  );
}

/** Wall-mounted round clock and a fire extinguisher. */
function SafetyAndClock() {
  return (
    <group>
      <mesh position={[0, 2.75, 0.03]} rotation={[Math.PI / 2, 0, 0]} raycast={noRaycast}>
        <cylinderGeometry args={[0.17, 0.17, 0.04, 40]} />
        <meshStandardMaterial color="#f5f5f2" roughness={0.4} />
      </mesh>
      <Box p={[0, 2.78, 0.055]} s={[0.012, 0.11, 0.004]} c="#1d1f22" rot={[0, 0, 0.5]} />
      <Box p={[0, 2.75, 0.056]} s={[0.012, 0.14, 0.004]} c="#1d1f22" rot={[0, 0, -1.9]} />
      <group position={[0.9, 0, 0.12]}>
        <Cyl p={[0, 0.55, 0]} rad={0.08} h={0.5} c="#c8241d" r={0.35} />
        <Box p={[0, 0.84, 0]} s={[0.05, 0.08, 0.05]} c="#202226" />
        <Box p={[0, 1.05, -0.08]} s={[0.25, 0.25, 0.01]} c="#c8241d" r={0.5} />
      </group>
    </group>
  );
}

/** Compressor on wheels and a shop vacuum in the rear-right corner. */
function CornerMachines() {
  return (
    <group>
      <group position={[0, 0, 0]}>
        <mesh position={[0, 0.25, 0]} rotation={[0, 0, Math.PI / 2]} raycast={noRaycast}>
          <capsuleGeometry args={[0.16, 0.45, 8, 20]} />
          <meshStandardMaterial color="#c8302b" roughness={0.35} metalness={0.3} />
        </mesh>
        <Box p={[0, 0.48, 0]} s={[0.32, 0.18, 0.22]} c="#2b2e33" r={0.5} />
        <Cyl p={[0.12, 0.6, 0]} rad={0.04} h={0.04} c="#e9ecef" />
      </group>
      <group position={[0, 0, -0.7]}>
        <Cyl p={[0, 0.3, 0]} rad={0.2} h={0.55} c="#f0c23a" r={0.45} />
        <Cyl p={[0, 0.6, 0]} rad={0.21} h={0.08} c="#2b2e33" r={0.6} />
      </group>
    </group>
  );
}

/** Linear LED ceiling fixtures in three rows. */
function CeilingLights() {
  const rows = [-HALL.halfWidth * 0.5, 0, HALL.halfWidth * 0.5];
  const len = HALL.rear - HALL.front - 2;
  const n = Math.round(len / 1.6);
  return (
    <group>
      {rows.flatMap((x) =>
        Array.from({ length: n }, (_, i) => {
          const z = HALL.front + 1 + (i + 0.5) * (len / n);
          return (
            <group key={`${x}|${i}`} position={[x, HALL.height - 0.05, z]}>
              <Box p={[0, 0, 0]} s={[0.16, 0.06, 1.4]} c="#d9dcdf" r={0.4} m={0.4} />
              <Box p={[0, -0.032, 0]} s={[0.13, 0.004, 1.36]} c="#ffffff" e="#ffffff" ei={2.5} />
            </group>
          );
        }),
      )}
    </group>
  );
}

/** Polished floor with a painted parking bay around the vehicle. */
function Floor() {
  const w = HALL.halfWidth * 2;
  const d = HALL.rear - HALL.front;
  const conc = useSurface("concrete", "#c6c8c6", w, d);
  const lines: { p: V3; s: V3 }[] = [
    { p: [-BAY.halfWidth, 0.001, (BAY.front + BAY.rear) / 2], s: [0.08, 0.002, BAY.rear - BAY.front] },
    { p: [BAY.halfWidth, 0.001, (BAY.front + BAY.rear) / 2], s: [0.08, 0.002, BAY.rear - BAY.front] },
    { p: [0, 0.001, BAY.front], s: [BAY.halfWidth * 2 + 0.08, 0.002, 0.08] },
  ];
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, (HALL.front + HALL.rear) / 2]} raycast={noRaycast}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color="#ffffff" roughness={0.55} {...conc} />
      </mesh>
      {lines.map((l, i) => (
        <Box key={i} p={l.p} s={l.s} c="#e8b923" r={0.5} />
      ))}
      {/* anti-fatigue mat in front of the workbench */}
      <Box p={[-HALL.halfWidth + 1.05, 0.006, -0.6]} s={[0.6, 0.012, 2.4]} c="#2a2c30" r={0.9} />
    </group>
  );
}

/**
 * @param center floor point below the vehicle centre (world coordinates)
 * @param night windows dark; the hall lighting itself stays the same
 * @param photo path-traced photo mode: ignores ambient and hemisphere light, so panorama and lamps are stronger there
 */
export function Workshop({ center, night, photo }: { center: Vector3; night: boolean; photo: boolean }) {
  const W = HALL.halfWidth * 2;
  const D = HALL.rear - HALL.front;
  const H = HALL.height;
  const zMid = (HALL.front + HALL.rear) / 2;
  return (
    <>
      {/* Lighting: even and shadowless; the HDRI only adds reflections in paint, glass and metal. It shines mostly from
          above, so a higher intensity burns out the white cargo floor first. */}
      <HdriEnvironment name="studio" intensity={photo ? 0.55 : 0.12} rotationY={0} />
      <ambientLight color="#ffffff" intensity={1.15} />
      <hemisphereLight args={["#ffffff", "#d8d4cc", 0.25]} />
      <directionalLight position={[2.5, 6, 3.5]} intensity={photo ? 0.7 : 0.3} color="#ffffff" />
      <directionalLight position={[-3, 5, -4]} intensity={photo ? 0.55 : 0.15} color="#ffffff" />
      <group position={center}>
        <Floor />
        <Side side="left" center={center}>
          <group position={[-HALL.halfWidth, 0, zMid]} rotation={[0, Math.PI / 2, 0]}>
            <Wall w={D} />
          </group>
          <group position={[-HALL.halfWidth, 0, -0.6]} rotation={[0, Math.PI / 2, 0]}>
            <Workbench len={3.4} />
          </group>
          <group position={[-HALL.halfWidth, 0, 2.9]} rotation={[0, Math.PI / 2, 0]}>
            <Locker />
          </group>
          <group position={[-HALL.halfWidth, 0, -3.9]} rotation={[0, Math.PI / 2, 0]}>
            <Window p={[0, 2.4, 0]} w={1.6} h={0.9} night={night} />
          </group>
        </Side>
        <Side side="right" center={center}>
          <group position={[HALL.halfWidth, 0, zMid]} rotation={[0, -Math.PI / 2, 0]}>
            <Wall w={D} openings={[{ x: -4.0 - zMid, w: 1.1, h: 2.1 }]} />
          </group>
          {/* personnel door near the front-right corner */}
          <group position={[HALL.halfWidth, 0, -4.0]} rotation={[0, -Math.PI / 2, 0]}>
            <Box p={[0, 1.05, 0.02]} s={[1.08, 2.14, 0.04]} c="#5a6068" m={0.4} r={0.5} />
            <Box p={[0, 1.05, 0.045]} s={[0.96, 2.06, 0.03]} c="#dfe2e5" r={0.45} />
            <Box p={[-0.38, 1.05, 0.075]} s={[0.14, 0.025, 0.04]} c="#a7adb3" m={0.85} r={0.25} />
          </group>
          <group position={[HALL.halfWidth, 0, -1.2]} rotation={[0, -Math.PI / 2, 0]}>
            <SafetyAndClock />
          </group>
          <group position={[HALL.halfWidth - 0.4, 0, 2.6]} rotation={[0, -Math.PI / 2, 0]}>
            <Trolley />
          </group>
          <group position={[HALL.halfWidth - 0.35, 0, 4.4]}>
            <CornerMachines />
          </group>
          <group position={[HALL.halfWidth, 0, 0.9]} rotation={[0, -Math.PI / 2, 0]}>
            <Window p={[0, 2.4, 0]} w={1.6} h={0.9} night={night} />
          </group>
        </Side>
        <Side side="front" center={center}>
          <group position={[0, 0, HALL.front]}>
            <Wall w={W} />
            <group position={[-2.1, 0, 0]}>
              <Shelving len={2.8} />
            </group>
            <group position={[2.2, 0, 0]}>
              <SheetRack />
            </group>
            <Window p={[0.2, 2.75, 0]} w={1.4} h={0.8} night={night} />
            <Window p={[-2.1, 2.95, 0]} w={1.4} h={0.6} night={night} />
          </group>
        </Side>
        <Side side="rear" center={center}>
          <group position={[0, 0, HALL.rear]} rotation={[0, Math.PI, 0]}>
            <Wall w={W} openings={[{ x: 0, w: 3.6, h: 3.0 }]} />
            <SectionalDoor w={3.4} h={2.9} night={night} />
          </group>
        </Side>
        <Side side="ceiling" center={center}>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, H, zMid]} raycast={noRaycast}>
            <planeGeometry args={[W, D]} />
            <meshStandardMaterial color="#f4f4f2" roughness={0.9} />
          </mesh>
          <CeilingLights />
        </Side>
      </group>
    </>
  );
}
