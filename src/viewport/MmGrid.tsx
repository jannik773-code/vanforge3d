import { useMemo } from "react";
import { Color, DoubleSide, ShaderMaterial } from "three";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { useResolvedPlane } from "./SketchLayer";

/**
 * Millimeterpapier-Raster (sichtbar, solange das Fangraster an ist): feine Linien im Rasterabstand,
 * kräftigere Linien alle 5 und 10 Raster (bei 25 mm: 100/500 mm). Linien bleiben unabhängig vom Zoom
 * etwa 1–2 Pixel breit; zu dichte Linien blenden weich aus, statt zu flimmern.
 * Liegt im CAD-Koordinatensystem (mm) auf dem fertigen Boden bzw. auf der aktiven Zeichenebene.
 */
const vertex = /* glsl */ `
uniform vec2 uOffset;
varying vec2 vP;
void main() {
  vP = position.xy + uOffset;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragment = /* glsl */ `
uniform float uCell;
uniform float uMid;
uniform float uBold;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vP;
float gridLine(float stepMm, float widthPx) {
  vec2 c = vP / stepMm;
  vec2 fw = fwidth(c);
  vec2 g = abs(fract(c - 0.5) - 0.5) / max(fw, vec2(1e-6));
  float d = min(g.x, g.y);
  float a = 1.0 - smoothstep(widthPx * 0.5, widthPx * 0.5 + 0.8, d);
  // Ausblenden, wenn eine Rasterzelle kleiner als ca. 4–8 Pixel wird
  a *= 1.0 - smoothstep(0.12, 0.28, max(fw.x, fw.y));
  return a;
}
void main() {
  float f = gridLine(uCell, 0.6) * 0.32;
  float m = gridLine(uCell * uMid, 0.9) * 0.55;
  float b = gridLine(uCell * uBold, 1.4) * 0.85;
  float a = max(f, max(m, b)) * uOpacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;

export function gridLevels(gridMm: number): { mid: number; bold: number } {
  // 1/10/100 mm wie Millimeterpapier (×5, ×10); 25 mm -> 100/500 mm; 5/50 mm -> ×5/×10 bzw. 250/500
  if (gridMm === 25) return { mid: 4, bold: 20 };
  return { mid: 5, bold: 10 };
}

function GridPlane({ center, size, rotation, offset, gridMm, color, opacity }: { center: [number, number, number]; size: [number, number]; rotation: [number, number, number]; offset: [number, number]; gridMm: number; color: string; opacity: number }) {
  const lv = gridLevels(gridMm);
  const mat = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        toneMapped: false,
        uniforms: {
          uOffset: { value: [0, 0] },
          uCell: { value: 10 },
          uMid: { value: 5 },
          uBold: { value: 10 },
          uColor: { value: new Color() },
          uOpacity: { value: 1 },
        },
      }),
    [],
  );
  mat.uniforms.uOffset!.value = offset;
  mat.uniforms.uCell!.value = gridMm;
  mat.uniforms.uMid!.value = lv.mid;
  mat.uniforms.uBold!.value = lv.bold;
  (mat.uniforms.uColor!.value as Color).set(color);
  mat.uniforms.uOpacity!.value = opacity;
  return (
    <mesh position={center} rotation={rotation} material={mat} renderOrder={2} raycast={() => null}>
      <planeGeometry args={size} />
    </mesh>
  );
}

export function MmGrid() {
  const snap = useStore((s) => s.project.settings.snapEnabled);
  const gridMm = useStore((s) => s.project.settings.gridMm);
  const theme = useStore((s) => s.ui.theme);
  const sketching = useStore((s) => s.ui.sketchTool !== null);
  const plane = useResolvedPlane();
  const { geometry } = useVehicle();
  if (!snap || !geometry || gridMm <= 0) return null;
  const W = geometry.usable.clearWidthMax;
  const L = geometry.dims.L;
  const H = geometry.dims.H;
  const floorZ = geometry.usable.finishedFloorZ;
  const color = theme === "dark" ? "#f2a25c" : "#e0682f";
  const lift = 0.6; // mm über der Fläche, gegen Flimmern
  const planes: React.ReactNode[] = [];
  const floorPlane = (z: number, key: string) => (
    <GridPlane key={key} center={[0, L / 2, z + lift]} size={[W, L]} rotation={[0, 0, 0]} offset={[0, L / 2]} gridMm={gridMm} color={color} opacity={1} />
  );
  planes.push(floorPlane(floorZ, "floor"));
  if (sketching && plane.kind === "height") planes.push(floorPlane(plane.offset, "height"));
  if (sketching && (plane.kind === "wallLeft" || plane.kind === "wallRight")) {
    const x = plane.offset + (plane.kind === "wallLeft" ? lift : -lift);
    // Ebene lokal xy -> Fahrzeug Y/Z: um Y drehen (Normale = X), dann um X, damit u = Y, v = Z
    planes.push(<GridPlane key="wall" center={[x, L / 2, (floorZ + H) / 2]} size={[L, H - floorZ]} rotation={[Math.PI / 2, Math.PI / 2, 0]} offset={[L / 2, (floorZ + H) / 2]} gridMm={gridMm} color={color} opacity={0.9} />);
  }
  return <>{planes}</>;
}
