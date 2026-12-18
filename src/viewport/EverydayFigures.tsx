import { Html } from "@react-three/drei";
import { useMemo, type ReactElement } from "react";
import { Matrix4, Quaternion, Vector3 } from "three";
import type { Figure } from "../core/everydayTest";
import { useEveryday } from "../state/everyday";

/**
 * Scale figures of the everyday test (display only, never part of collision or analysis). Drawn inside the CAD root
 * group: millimetres, Z up, +Y forward. Each figure is built facing +Y with its feet (or hips, when sitting) at the
 * origin and rotated by its heading about Z. Proportions follow common anthropometric ratios of body height.
 */

const noRaycast = () => null;
const SKIN = "#e0b896";
const PERSON_COLORS = ["#3f6fa8", "#b8664a", "#5c8a5a"];
const LEG_COLORS = ["#2c3e57", "#4b3a35", "#394b38"];

function Capsule({ from, to, r, color }: { from: [number, number, number]; to: [number, number, number]; r: number; color: string }) {
  const { pos, quat, len } = useMemo(() => {
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as const;
    const len = Math.hypot(d[0], d[1], d[2]);
    // three's capsule runs along +Y: rotate +Y onto the segment direction
    const q = new Quaternion();
    if (len > 1e-6) q.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(d[0] / len, d[1] / len, d[2] / len));
    return { pos: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2] as [number, number, number], quat: q, len };
  }, [from, to]);
  return (
    <mesh position={pos} quaternion={quat} raycast={noRaycast}>
      <capsuleGeometry args={[r, Math.max(0.01, len), 4, 10]} />
      <meshStandardMaterial color={color} roughness={0.75} />
    </mesh>
  );
}

function Ball({ at, r, color, scale }: { at: [number, number, number]; r: number; color: string; scale?: [number, number, number] }) {
  return (
    <mesh position={at} scale={scale} raycast={noRaycast}>
      <sphereGeometry args={[r, 18, 14]} />
      <meshStandardMaterial color={color} roughness={0.8} />
    </mesh>
  );
}

/** Standing or sitting person; local frame: facing +Y, Z up. Stand: origin between the feet. Sit: origin at the hips on the seat. */
function Person({ H, pose, color, legColor, armsDown }: { H: number; pose: "stand" | "sit"; color: string; legColor: string; armsDown?: boolean }) {
  const hipZ = pose === "stand" ? 0.53 * H : 0.05 * H;
  const shoulderZ = hipZ + 0.29 * H;
  const headZ = shoulderZ + 0.12 * H;
  const hx = 0.055 * H;
  const sx = 0.13 * H;
  const legR = 0.032 * H;
  const armR = 0.024 * H;
  const legs =
    pose === "stand"
      ? ([-hx, hx].map((x) => <Capsule key={x} from={[x, 0, 0.04 * H]} to={[x, 0, hipZ - 0.02 * H]} r={legR} color={legColor} />) as ReactElement[])
      : ([-hx, hx].flatMap((x) => [
          <Capsule key={`t${x}`} from={[x, 0, hipZ]} to={[x, 0.24 * H, hipZ]} r={legR} color={legColor} />,
          <Capsule key={`s${x}`} from={[x, 0.24 * H, hipZ]} to={[x, 0.27 * H, hipZ - 0.23 * H]} r={legR * 0.85} color={legColor} />,
        ]) as ReactElement[]);
  // Arms: standing ones reach forward (cooking), sitting ones rest towards the lap/table
  const hand = armsDown ? 0.02 * H : pose === "stand" ? 0.2 * H : 0.17 * H;
  const handZ = armsDown ? hipZ - 0.04 * H : pose === "stand" ? hipZ + 0.06 * H : hipZ + 0.1 * H;
  return (
    <group>
      {legs}
      <Capsule from={[0, 0, hipZ + 0.04 * H]} to={[0, 0, shoulderZ - 0.03 * H]} r={0.085 * H} color={color} />
      {[-sx, sx].map((x) => (
        <group key={x}>
          <Capsule from={[x * 0.9, 0, shoulderZ - 0.02 * H]} to={[x, armsDown ? 0 : 0.03 * H, shoulderZ - 0.17 * H]} r={armR} color={color} />
          <Capsule from={[x, armsDown ? 0 : 0.03 * H, shoulderZ - 0.17 * H]} to={[armsDown ? x : x * 0.7, hand, handZ]} r={armR * 0.9} color={SKIN} />
        </group>
      ))}
      <Capsule from={[0, 0, shoulderZ - 0.01 * H]} to={[0, 0, shoulderZ + 0.04 * H]} r={0.03 * H} color={SKIN} />
      <Ball at={[0, 0.005 * H, headZ]} r={0.062 * H} color={SKIN} scale={[0.9, 1, 1.12]} />
    </group>
  );
}

/** Lying on the back, head towards +Y: the standing body turned so that up → +Y and front → up. */
function LyingPerson({ H, color, legColor }: { H: number; color: string; legColor: string }) {
  const q = useMemo(() => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0))), []);
  return (
    <group quaternion={q}>
      {/* back on the mattress: lift by the torso depth, centre the body on the origin */}
      <group position={[0, 0.09 * H, -H / 2]}>
        <Person H={H} pose="stand" color={color} legColor={legColor} armsDown />
      </group>
    </group>
  );
}

/** Long-haired collie lying in sphinx pose; local frame: nose towards +Y, origin under the middle of the body. */
function Collie({ S, L }: { S: number; L: number }) {
  const sable = "#b8763a";
  const white = "#f1ede4";
  const dark = "#3a2a1d";
  return (
    <group>
      <Ball at={[0, -0.12 * L, 0.2 * S]} r={1} color={sable} scale={[0.17 * S, 0.36 * L, 0.2 * S]} />
      <Ball at={[0, 0.1 * L, 0.3 * S]} r={1} color={white} scale={[0.15 * S, 0.12 * L, 0.24 * S]} />
      <Ball at={[0, 0.27 * L, 0.55 * S]} r={0.12 * S} color={sable} scale={[1, 1.15, 1]} />
      <Capsule from={[0, 0.3 * L, 0.52 * S]} to={[0, 0.45 * L, 0.47 * S]} r={0.055 * S} color={white} />
      <Ball at={[0, 0.465 * L, 0.47 * S]} r={0.03 * S} color={dark} />
      {[-1, 1].map((s) => (
        <group key={s}>
          <Capsule from={[s * 0.06 * S, 0.27 * L, 0.66 * S]} to={[s * 0.08 * S, 0.25 * L, 0.78 * S]} r={0.03 * S} color={sable} />
          <Capsule from={[s * 0.08 * S, 0.08 * L, 0.05 * S]} to={[s * 0.08 * S, 0.36 * L, 0.05 * S]} r={0.045 * S} color={white} />
          <Ball at={[s * 0.14 * S, -0.32 * L, 0.1 * S]} r={1} color={sable} scale={[0.07 * S, 0.14 * L, 0.1 * S]} />
        </group>
      ))}
      <Capsule from={[0.02 * S, -0.48 * L, 0.08 * S]} to={[0.12 * S, -0.75 * L, 0.05 * S]} r={0.06 * S} color={sable} />
      <Ball at={[0.12 * S, -0.77 * L, 0.05 * S]} r={0.06 * S} color={white} />
    </group>
  );
}

function FigureView({ f, index }: { f: Figure; index: number }) {
  const color = PERSON_COLORS[index % PERSON_COLORS.length]!;
  const legColor = LEG_COLORS[index % LEG_COLORS.length]!;
  const H = f.heightMm;
  const labelZ = f.kind === "dog" ? f.heightMm * 0.95 : f.pose === "stand" ? H + 80 : f.pose === "sit" ? 0.55 * H : 220;
  return (
    <group position={[f.position.x, f.position.y, f.position.z]} rotation={[0, 0, (f.headingDeg * Math.PI) / 180]}>
      {f.kind === "dog" ? <Collie S={f.heightMm} L={f.lengthMm ?? 800} /> : f.pose === "lie" ? <LyingPerson H={H} color={color} legColor={legColor} /> : <Person H={H} pose={f.pose === "sit" ? "sit" : "stand"} color={color} legColor={legColor} />}
      <Html position={[0, f.pose === "lie" ? H * 0.42 : 0, labelZ]} center zIndexRange={[19, 0]} style={{ pointerEvents: "none" }}>
        <div className="figure-label">{f.label}</div>
      </Html>
    </group>
  );
}

export function EverydayFigures() {
  const scenario = useEveryday((s) => s.scenario);
  const show = useEveryday((s) => s.showFigures);
  const result = useEveryday((s) => s.result);
  if (!scenario || !show || !result || result.scenario !== scenario) return null;
  let personIndex = 0;
  return (
    <group>
      {result.figures.map((f) => (
        <FigureView key={f.id} f={f} index={f.kind === "person" ? personIndex++ : 0} />
      ))}
    </group>
  );
}
