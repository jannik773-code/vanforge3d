import { ROOF_GAP } from "../core/roofMount";
import type { ProductSpec } from "../core/products";
import type { Vec3 } from "../core/model";

/**
 * Recognisable faces for batteries, inverters and chargers on top of the plain box: terminals and lid seam, or front
 * panel, cooling slots and connection bay. Purely visual, a few mm proud of the box; collision uses the box only.
 */
const RED = "#c62f2f";
const BLACK = "#1b1d20";

function Slab({ at, size, color, metal = 0 }: { at: [number, number, number]; size: [number, number, number]; color: string; metal?: number }) {
  return (
    <mesh position={at} raycast={() => null}>
      <boxGeometry args={size} />
      <meshStandardMaterial color={color} roughness={metal ? 0.35 : 0.6} metalness={metal} />
    </mesh>
  );
}

export function DeviceDetails({ product, size }: { product: ProductSpec; size: Vec3 }) {
  const { x, y, z } = size;
  if (product.kind === "battery") {
    const r = Math.min(x, y) * 0.07;
    return (
      <>
        {[
          [0.12, RED],
          [0.88, BLACK],
        ].map(([f, color]) => (
          <group key={color} position={[x * (f as number), y * 0.25, z]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 2]} raycast={() => null}>
              <cylinderGeometry args={[r * 1.6, r * 1.6, 4, 24]} />
              <meshStandardMaterial color={color as string} roughness={0.6} />
            </mesh>
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 6]} raycast={() => null}>
              <cylinderGeometry args={[r * 0.6, r * 0.6, 8, 20]} />
              <meshStandardMaterial color="#c9cdd2" roughness={0.3} metalness={0.9} />
            </mesh>
          </group>
        ))}
        {/* label on both long sides */}
        <Slab at={[x / 2, -0.6, z * 0.48]} size={[x * 0.72, 1.2, z * 0.4]} color="#eef1f4" />
        <Slab at={[x / 2, y + 0.6, z * 0.48]} size={[x * 0.72, 1.2, z * 0.4]} color="#eef1f4" />
      </>
    );
  }
  if (product.kind === "solar") {
    // Cells of about 105 mm with fine gaps, a light frame, and brackets down to the roof skin
    const cols = Math.max(2, Math.round((x - 40) / 105));
    const rows = Math.max(2, Math.round((y - 40) / 105));
    const line = (n: number, len: number) => Array.from({ length: n - 1 }, (_, i) => 20 + ((i + 1) * (len - 40)) / n);
    return (
      <>
        {line(cols, x).map((p) => <Slab key={`x${p}`} at={[p, y / 2, z + 0.3]} size={[2, y - 40, 0.6]} color="#5f6b7c" />)}
        {line(rows, y).map((p) => <Slab key={`y${p}`} at={[x / 2, p, z + 0.3]} size={[x - 40, 2, 0.6]} color="#5f6b7c" />)}
        {[8, y - 8].map((p) => <Slab key={`fx${p}`} at={[x / 2, p, z / 2 + 0.5]} size={[x + 1, 17, z + 2]} color="#c3c8ce" metal={0.6} />)}
        {[8, x - 8].map((p) => <Slab key={`fy${p}`} at={[p, y / 2, z / 2 + 0.5]} size={[17, y + 1, z + 2]} color="#c3c8ce" metal={0.6} />)}
        {[60, x - 60].flatMap((px) => [60, y - 60].map((py) => <Slab key={`b${px}-${py}`} at={[px, py, -ROOF_GAP / 2]} size={[70, 90, ROOF_GAP]} color={BLACK} />))}
      </>
    );
  }
  if (product.kind !== "inverter" && product.kind !== "charger") return null;
  const slots = 5;
  return (
    <>
      <Slab at={[x / 2, -0.6, z * 0.62]} size={[x * 0.5, 1.2, z * 0.12]} color="#eef1f4" />
      <Slab at={[x / 2, -1, z * 0.09]} size={[x * 0.96, 2, z * 0.16]} color={BLACK} />
      <Slab at={[x * 0.35, -2.5, z * 0.09]} size={[x * 0.06, 3, z * 0.06]} color={RED} />
      <Slab at={[x * 0.5, -2.5, z * 0.09]} size={[x * 0.06, 3, z * 0.06]} color="#c9cdd2" metal={0.6} />
      {Array.from({ length: slots }, (_, i) => (
        <Slab key={i} at={[x / 2, -0.6, z * (0.8 + i * 0.03)]} size={[x * 0.7, 1.2, z * 0.012]} color={BLACK} />
      ))}
    </>
  );
}
