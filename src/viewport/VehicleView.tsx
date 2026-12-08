import { useMemo } from "react";
import { DoubleSide, Matrix4 } from "three";
import { Edges, Html, Line } from "@react-three/drei";
import type { VehicleGeometry, VehicleSolid } from "../vehicle/geometry";
import { isUnconfirmed, STATUS_LABEL } from "../vehicle/types";
import { useStore, type VehicleZoneToggle } from "../state/store";
import type { Material } from "../core/model";
import type { ResolvedMeasurement } from "../vehicle/types";
import { partPointer, worldToCad } from "./registry";

const COLORS = {
  confirmed: "#7d8a99",
  derived: "#8fa3b8",
  estimated: "#e08a3c",
  opening: "#3ccf7a",
  seat: "#59606b",
};

function zoneToggle(s: VehicleSolid): VehicleZoneToggle {
  if (s.kind === "opening") return "openings";
  if (s.kind === "layer") return "layers";
  if (s.kind === "wheelarch") return "arches";
  switch (s.zone) {
    case "roof":
      return "roof";
    case "wallLeft":
      return "wallLeft";
    case "wallRight":
      return "wallRight";
    case "rear":
      return "rear";
    case "cab":
      return "cab";
    case "floor":
      return "floor";
    default:
      return "layers";
  }
}

function SolidMesh({ s, xray, layerColor }: { s: VehicleSolid; xray: boolean; layerColor?: string | undefined }) {
  const select = useStore((st) => st.select);
  const unconfirmed = isUnconfirmed(s.status);
  let color = s.status === "BESTAETIGT" || s.status === "GEMESSEN" ? COLORS.confirmed : unconfirmed ? COLORS.estimated : COLORS.derived;
  if (s.kind === "seat") color = unconfirmed ? COLORS.estimated : COLORS.seat;
  if (s.kind === "opening") color = COLORS.opening;
  if (s.kind === "layer") {
    color = layerColor ?? "#c9a86b";
  }
  // Karosserie standardmäßig halbtransparent, damit Möbel sichtbar bleiben; Röntgen nochmals deutlich transparenter
  const opacity = s.kind === "opening" ? 0.1 : xray ? 0.12 : s.kind === "layer" ? 0.85 : s.zone === "floor" ? 0.95 : unconfirmed ? 0.32 : 0.45;
  const matrix = useMemo(() => new Matrix4().copy(s.matrix).multiply(new Matrix4().makeTranslation(s.size.x / 2, s.size.y / 2, s.size.z / 2)), [s]);
  return (
    <mesh
      matrixAutoUpdate={false}
      matrix={matrix}
      receiveShadow
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const st = useStore.getState();
        if (st.ui.measureMode) {
          e.stopPropagation();
          const p = worldToCad(e.point.clone());
          st.setUi({ measurePoints: st.ui.measurePoints.length >= 2 ? [p] : [...st.ui.measurePoints, p] });
          return;
        }
        // Halbtransparente Karosserie darf Klicks auf dahinterliegende Möbel nicht abfangen:
        // Ereignis weiterreichen; nur wenn kein Bauteil getroffen wurde, Auswahl aufheben.
        const stamp = e.nativeEvent.timeStamp;
        setTimeout(() => {
          if (partPointer.lastTimeStamp !== stamp) select([]);
        }, 0);
      }}
      userData={{ vehicleSolid: s.id, label: s.label }}
    >
      <boxGeometry args={[s.size.x, s.size.y, s.size.z]} />
      <meshStandardMaterial color={color} transparent opacity={opacity} depthWrite={opacity > 0.6} side={DoubleSide} roughness={0.8} metalness={0.05} />
      {s.kind !== "opening" && <Edges color={unconfirmed ? "#ffb066" : "#2b313a"} threshold={15} />}
      {s.kind === "opening" && <Edges color={COLORS.opening} />}
    </mesh>
  );
}

export function VehicleView({ geometry, measurements }: { geometry: VehicleGeometry; measurements: Map<string, ResolvedMeasurement> }) {
  const hidden = useStore((s) => s.ui.hidden);
  const xray = useStore((s) => s.ui.xray);
  const showDims = useStore((s) => s.ui.showDimensions);
  const layers = useStore((s) => s.project.layers);
  const materials = useStore((s) => s.project.materials);
  const layerColor = (s: VehicleSolid): string | undefined => {
    const l = layers.find((x) => x.id === s.layerId);
    return materials.find((m: Material) => m.id === l?.materialId)?.color;
  };
  const visible = geometry.solids.filter((s) => {
    if (hidden[zoneToggle(s)]) return false;
    if (s.kind === "layer" && s.layerId) return layers.find((l) => l.id === s.layerId)?.visible !== false;
    return true;
  });
  const { W, Wa, H, L } = geometry.dims;
  const ext = {
    len: measurements.get("ext.length")?.value ?? null,
    width: measurements.get("ext.width")?.value ?? null,
    height: measurements.get("ext.height")?.value ?? null,
    overhang: measurements.get("ext.overhangRear")?.value ?? null,
    arch: measurements.get("arch.centerY")?.value ?? null,
    sill: measurements.get("door.rearSillHeight")?.value ?? null,
  };
  // Außenhülle (vereinfachter Hüllquader) aus bestätigten Außenmaßen; Lage in Y/Z abgeleitet
  const hull = ext.len && ext.width && ext.height && ext.overhang && ext.arch && ext.sill ? { y0: ext.arch - ext.overhang, z0: -ext.sill } : null;
  return (
    <group>
      {visible.map((s) => (
        <SolidMesh key={s.id} s={s} xray={xray} layerColor={layerColor(s)} />
      ))}
      {/* Trennwandebene (entfernt) als gestrichelte Markierung */}
      <Line points={[[-W / 2, L, 0], [W / 2, L, 0], [W / 2, L, H], [-W / 2, L, H], [-W / 2, L, 0]]} color="#6aa9ff" dashed dashSize={40} gapSize={30} lineWidth={1} />
      {hull && ext.len && ext.width && ext.height && (
        <group>
          <Line
            points={boxLines(-ext.width / 2, hull.y0, hull.z0, ext.width / 2, hull.y0 + ext.len, hull.z0 + ext.height)}
            segments
            color="#4b5563"
            lineWidth={1}
            dashed
            dashSize={60}
            gapSize={40}
          />
        </group>
      )}
      {showDims && (
        <group>
          <DimLine a={[-W / 2, -150, 2]} b={[W / 2, -150, 2]} text={`${W} mm max. Breite`} />
          <DimLine a={[-Wa / 2, -60, 2]} b={[Wa / 2, -60, 2]} text={`${Wa} mm zw. Radkästen`} />
          <DimLine a={[-W / 2 - 120, 0, 2]} b={[-W / 2 - 120, L, 2]} text={`${L} mm Bodenlänge bis Trennwandebene`} />
          <DimLine a={[-W / 2 - 60, -40, 0]} b={[-W / 2 - 60, -40, H]} text={`${H} mm Höhe`} />
          <Html position={[0, L, H + 60]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
            <div className="scene-label info">Trennwand entfernt – freier Durchgang</div>
          </Html>
          {geometry.solids
            .filter((s) => s.kind === "wheelarch" || s.id === "opening-side")
            .map((s) => (
              <Html key={s.id} position={[s.matrix.elements[12]! + s.size.x / 2, s.matrix.elements[13]! + s.size.y / 2, s.size.z + s.matrix.elements[14]! + 40]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
                <div className={`scene-label ${isUnconfirmed(s.status) ? "warn" : ""}`}>
                  {s.label}
                  <br />
                  {STATUS_LABEL[s.status]}
                  {isUnconfirmed(s.status) ? ` ±${s.tolerance} mm` : ""}
                </div>
              </Html>
            ))}
        </group>
      )}
    </group>
  );
}

function boxLines(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): [number, number, number][] {
  const c = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ] as [number, number, number][];
  const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  return e.flatMap(([a, b]) => [c[a!]!, c[b!]!]);
}

export function DimLine({ a, b, text, color = "#9fb4cc" }: { a: [number, number, number]; b: [number, number, number]; text: string; color?: string }) {
  const mid: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return (
    <group>
      <Line points={[a, b]} color={color} lineWidth={1.5} />
      <Html position={mid} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div className="scene-label dim">{text}</div>
      </Html>
    </group>
  );
}
