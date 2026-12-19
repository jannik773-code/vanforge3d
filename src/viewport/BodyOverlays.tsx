import { useMemo } from "react";
import { Html, Line } from "@react-three/drei";
import { datumDistance, profileAtHeight, widthAtHeight, type BodyContour } from "../vehicle/contour";
import { useStore } from "../state/store";
import { numberLocale, tr } from "../core/i18n";

const fmt = (v: number) => Math.round(v).toLocaleString(numberLocale());

/** Scale checks of the reference model: datum pairs and the nominal value they must reproduce */
export const DATUM_CHECKS = [
  { a: "DATUM_WHEEL_CLEAR_LEFT", b: "DATUM_WHEEL_CLEAR_RIGHT", nominal: 1229, label: "zwischen den Radkästen" },
  { a: "DATUM_REAR_FLOOR_CENTER", b: "DATUM_CARGO_FRONT", nominal: 2167, label: "Laderaumboden" },
  { a: "DATUM_REAR_AXLE", b: "DATUM_FRONT_AXLE", nominal: 2975, label: "Radstand" },
] as const;

const DATUM_LABEL: Record<string, string> = {
  DATUM_REAR_FLOOR_CENTER: "Ursprung: Ladekante, Bodenblech",
  DATUM_CARGO_FRONT: "Laderaum vorne (Bodenlänge)",
  DATUM_WHEEL_CLEAR_LEFT: "Radkasten links innen",
  DATUM_WHEEL_CLEAR_RIGHT: "Radkasten rechts innen",
  DATUM_REAR_AXLE: "Hinterachse",
  DATUM_FRONT_AXLE: "Vorderachse",
};

/** Reference points of the vehicle model with the measured model distances next to the nominal values. */
export function DatumMarkers({ contour }: { contour: BodyContour }) {
  return (
    <group>
      {Object.entries(contour.datum).map(([k, p]) => (
        <group key={k} position={[p.x, p.y, p.z]}>
          <mesh>
            <sphereGeometry args={[14, 16, 12]} />
            <meshBasicMaterial color="#d9534f" depthTest={false} transparent opacity={0.9} />
          </mesh>
          <Html center position={[0, 0, 60]} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="scene-label veh datum">{tr(DATUM_LABEL[k] ?? k)}</div>
          </Html>
        </group>
      ))}
      {DATUM_CHECKS.map((c) => {
        const p = contour.datum[c.a];
        const q = contour.datum[c.b];
        const d = datumDistance(contour, c.a, c.b);
        if (!p || !q || d === null) return null;
        const ok = Math.abs(d - c.nominal) <= 1;
        return (
          <group key={c.a}>
            <Line points={[[p.x, p.y, p.z], [q.x, q.y, q.z]]} color={ok ? "#2fa56a" : "#d9534f"} lineWidth={2} dashed dashSize={30} gapSize={20} depthTest={false} />
            <Html center position={[(p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2 + 40]} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
              <div className={`scene-label veh dim ${ok ? "" : "warn"}`} data-testid={`datum-${c.a}`}>
                {tr("{0}: Modell {1} mm · Nennmaß {2} mm", tr(c.label), fmt(d), fmt(c.nominal))}
              </div>
            </Html>
          </group>
        );
      })}
    </group>
  );
}

/**
 * "Einbauraum": the free contour at one height. Both walls as lines along the length (after wall build-up), the
 * wheel housings when the height is below their top, and the narrowest and typical widths as labels.
 */
export function SpaceSlice({ contour, z, wallBuildUp, arch }: { contour: BodyContour; z: number; wallBuildUp: number; arch: { y0: number; y1: number; height: number; half: number } }) {
  const slideOpen = useStore((s) => s.ui.doors.slide >= 1);
  const lines = useMemo(() => {
    const out: [number, number, number][][] = [];
    for (const side of ["left", "right"] as const) {
      const sign = side === "left" ? -1 : 1;
      let run: [number, number, number][] = [];
      for (const p of profileAtHeight(contour, side, z, !slideOpen)) {
        if (p.x === null) {
          if (run.length > 1) out.push(run);
          run = [];
          continue;
        }
        const x = sign * (p.x - wallBuildUp);
        run.push([x, p.y - 25, z], [x, p.y + 25, z]);
      }
      if (run.length > 1) out.push(run);
    }
    return out;
  }, [contour, z, wallBuildUp, slideOpen]);
  const row = useMemo(() => widthAtHeight(contour, z, wallBuildUp), [contour, z, wallBuildUp]);
  const archLines: [number, number, number][][] =
    z < arch.height
      ? [-1, 1].map((s) => [
          [s * arch.half, arch.y0, z],
          [s * arch.half, arch.y1, z],
        ])
      : [];
  return (
    <group>
      {lines.map((l, i) => (
        <Line key={i} points={l} color="#e0532f" lineWidth={2.5} depthTest={false} />
      ))}
      {archLines.map((l, i) => (
        <Line key={`a${i}`} points={l} color="#e0532f" lineWidth={2.5} dashed dashSize={25} gapSize={15} depthTest={false} />
      ))}
      <Html center position={[0, 1100, z]} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div className="scene-label veh dim" data-testid="space-slice-label">
          {tr("Höhe {0} mm: engste Stelle {1} mm, typisch {2} mm{3}", fmt(z), row.min === null ? "–" : fmt(row.min), row.typical === null ? "–" : fmt(row.typical), z < arch.height ? tr(", zwischen den Radkästen {0} mm", fmt(arch.half * 2)) : "")}
          <br />
          {tr("Modellkontur, geschätzt – vor dem Zuschnitt nachmessen")}
        </div>
      </Html>
    </group>
  );
}
