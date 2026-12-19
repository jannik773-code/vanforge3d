import { useMemo } from "react";
import { Box3, Vector3 } from "three";
import { useStore } from "../state/store";
import { useVehicle } from "../state/derived";
import { buildContour, clearanceToBody } from "../vehicle/contour";
import { descendantIds, indexNodes, worldMatrix } from "../core/transforms";
import type { SceneNode } from "../core/model";
import { numberLocale, tr } from "../core/i18n";

const fmt = (v: number | null) => (v === null ? "–" : Math.round(v).toLocaleString(numberLocale()));

/**
 * Distances of the selected assembly to the body (left wall, right wall, ceiling) at its own height and length,
 * read from the model contour. Estimated values: a check, not a cutting dimension.
 */
export function BodyClearance({ node }: { node: SceneNode }) {
  const project = useStore((s) => s.project);
  const { measurements, geometry } = useVehicle();
  const variant = project.vehicle.variant;
  const contour = useMemo(() => (variant === "L2" ? (geometry?.contour ?? buildContour(measurements)) : null), [variant, geometry, measurements]);
  const box = useMemo(() => {
    const index = indexNodes(project.nodes);
    const ids = new Set([node.id, ...descendantIds(project.nodes, node.id)]);
    const b = new Box3();
    for (const n of project.nodes) {
      if (n.type !== "part" || !ids.has(n.id) || n.fastenerId) continue;
      const m = worldMatrix(n.id, index);
      for (const x of [0, n.size.x]) for (const y of [0, n.size.y]) for (const z of [0, n.size.z]) b.expandByPoint(new Vector3(x, y, z).applyMatrix4(m));
    }
    return b.isEmpty() ? null : b;
  }, [project.nodes, node.id]);
  if (!contour || !box) return null;
  const c = clearanceToBody(contour, box.min, box.max);
  const cls = (v: number | null) => (v !== null && v < 0 ? "neg" : "");
  return (
    <section className="body-clearance" data-testid="body-clearance">
      <h4>{tr("Abstand zur Karosserie (Modellkontur)")}</h4>
      <div className="kv">
        <span>{tr("Wand links")}</span>
        <b className={cls(c.left)}>{tr("{0} mm", fmt(c.left))}</b>
      </div>
      <div className="kv">
        <span>{tr("Wand rechts")}</span>
        <b className={cls(c.right)}>{tr("{0} mm", fmt(c.right))}</b>
      </div>
      <div className="kv">
        <span>{tr("Decke/Spriegel")}</span>
        <b className={cls(c.ceiling)}>{tr("{0} mm", fmt(c.ceiling))}</b>
      </div>
      <p className="hint">{tr("Engste Stelle über Länge und Höhe der Auswahl, ohne Wandaufbau. Geschätzte Kontur (±25 mm) – vor dem Zuschnitt am Fahrzeug messen.")}</p>
    </section>
  );
}
