import { useLayoutEffect, useMemo, useRef } from "react";
import { BoxGeometry, Color, EdgesGeometry, InstancedMesh, Object3D } from "three";
import type { Box3mm, StorageAnalysis } from "../core/storage";
import { useStorage } from "../state/storage";
import { useStore } from "../state/store";

/** Heat map colours: good storage, optimizable storage, wasted pocket. */
const HEAT_COLORS = ["#000000", "#2fa86a", "#e8a33a", "#e0483e"];
const FREQ_COLORS = { daily: "#2f6fe0", often: "#8a5cd6", rare: "#7b828c" } as const;

/** Voxels of one heat class that border another class (the inside of a region is not drawn). */
function surfaceVoxels(a: StorageAnalysis, heat: Uint8Array): { idx: number; cls: number }[] {
  const { nx, ny, nz } = a.grid;
  const out: { idx: number; cls: number }[] = [];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const idx = (k * ny + j) * nx + i;
        const c = heat[idx]!;
        if (!c) continue;
        const nb = [i > 0 ? idx - 1 : -1, i < nx - 1 ? idx + 1 : -1, j > 0 ? idx - nx : -1, j < ny - 1 ? idx + nx : -1, k > 0 ? idx - nx * ny : -1, k < nz - 1 ? idx + nx * ny : -1];
        if (nb.some((b) => b < 0 || heat[b] !== c)) out.push({ idx, cls: c });
      }
  return out;
}

function Heatmap({ analysis, night }: { analysis: StorageAnalysis; night: boolean }) {
  const ref = useRef<InstancedMesh>(null);
  const voxels = useMemo(() => surfaceVoxels(analysis, night ? analysis.night.heat : analysis.day.heat), [analysis, night]);
  const geom = useMemo(() => new BoxGeometry(1, 1, 1), []);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const g = analysis.grid;
    const o = new Object3D();
    const col = new Color();
    voxels.forEach((v, n) => {
      const i = v.idx % g.nx;
      const j = Math.floor(v.idx / g.nx) % g.ny;
      const k = Math.floor(v.idx / (g.nx * g.ny));
      o.position.set(g.interior.x0 + (i + 0.5) * g.voxel, g.interior.y0 + (j + 0.5) * g.voxel, g.interior.z0 + (k + 0.5) * g.voxel);
      o.scale.setScalar(g.voxel * 0.82);
      o.updateMatrix();
      mesh.setMatrixAt(n, o.matrix);
      mesh.setColorAt(n, col.set(HEAT_COLORS[v.cls]!));
    });
    mesh.count = voxels.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [voxels, analysis]);
  if (!voxels.length) return null;
  return (
    <instancedMesh key={voxels.length} ref={ref} args={[geom, undefined, voxels.length]} renderOrder={5} raycast={() => null}>
      <meshBasicMaterial transparent opacity={0.38} depthWrite={false} depthTest={false} />
    </instancedMesh>
  );
}

function BoxMark({ box, color, opacity = 0.22, edges = true }: { box: Box3mm; color: string; opacity?: number; edges?: boolean }) {
  const size: [number, number, number] = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
  const pos: [number, number, number] = [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2];
  const edgeGeom = useMemo(() => new EdgesGeometry(new BoxGeometry(...size)), [size[0], size[1], size[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={pos} raycast={() => null}>
      <mesh renderOrder={6} raycast={() => null}>
        <boxGeometry args={size} />
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      {edges && (
        <lineSegments geometry={edgeGeom} renderOrder={7} raycast={() => null}>
          <lineBasicMaterial color={color} transparent opacity={0.9} depthTest={false} />
        </lineSegments>
      )}
    </group>
  );
}

/** Storage heat map, packed inventory items and the highlighted box (inside the scene root, mm). */
export function StorageOverlay() {
  const open = useStore((s) => s.ui.storageOpen);
  const heat = useStore((s) => s.ui.storageHeatmap);
  const showItems = useStore((s) => s.ui.storageItems);
  const focus = useStore((s) => s.ui.storageFocus);
  const night = useStore((s) => (s.project.mode ?? "day") === "night");
  const photo = useStore((s) => s.ui.photoRender);
  const { analysis, plan, items } = useStorage();
  if (!open || !analysis || photo) return null;
  const freq = new Map(items.map((i) => [i.id, i.frequency]));
  return (
    <group name="storage-overlay">
      {heat && <Heatmap analysis={analysis} night={night} />}
      {showItems &&
        plan?.placements.map((p) =>
          p.box && p.status === "placed" ? <BoxMark key={`${p.itemId}-${p.piece}`} box={p.box} color={p.note ? "#e0483e" : FREQ_COLORS[freq.get(p.itemId) ?? "often"]} opacity={0.3} /> : null,
        )}
      {focus && <BoxMark box={focus} color="#ffd400" opacity={0.12} />}
    </group>
  );
}
