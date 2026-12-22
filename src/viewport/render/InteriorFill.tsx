import { useMemo } from "react";
import { cadToThree } from "../registry";

/**
 * Shadowless fill light for the planning view, so the whole cargo area and cab are bright and evenly lit and every
 * part stays visible from any camera position.
 *
 * - A row of point lights along the roof centre line, from the rear doors into the cab. They cast no shadows, and
 *   since they sit inside the body they only light surfaces that face the interior (outward-facing paint is lit
 *   from behind and stays unaffected).
 * - A soft ambient base so corners and the undersides of furniture never drop to black.
 *
 * Together with the scene lights this has to stay clearly below the white point: on white sheet metal every extra
 * bit of flat fill erases the pressed shapes (wheel arches, ribs, window recesses). The dark studio has hardly any
 * other light, so it gets a stronger fill.
 *
 * Only mounted outside the path-traced photo mode, which keeps its physically plausible lighting.
 *
 * @param L cargo length (mm), @param H interior height (mm), @param dark dark studio around the van
 */
export function InteriorFill({ L, H, dark }: { L: number; H: number; dark: boolean }) {
  const lights = useMemo(() => {
    const z = H * 0.72;
    // Rear third, middle, front third of the cargo area and one in the cab
    return [0.12, 0.45, 0.8, 1.0].map((f, i) => cadToThree({ x: 0, y: i === 3 ? L + 650 : L * f, z: i === 3 ? H * 0.6 : z }));
  }, [L, H]);
  const color = "#fffaf2";
  const intensity = dark ? 0.95 : 0.5;
  return (
    <group>
      <ambientLight color={color} intensity={dark ? 0.45 : 0.35} />
      {lights.map((p, i) => (
        <pointLight key={i} position={p} color={color} intensity={intensity} distance={3.2} decay={1} />
      ))}
    </group>
  );
}
