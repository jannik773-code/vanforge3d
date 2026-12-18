import { useDeferredValue, useMemo } from "react";
import { inventoryOf, planInventory, type InventoryPlan } from "../core/inventory";
import type { InventoryItem, Project } from "../core/model";
import { analyzeStorage, type StorageAnalysis } from "../core/storage";
import type { VehicleGeometry } from "../vehicle/geometry";
import { useVehicle } from "./derived";
import { useStore } from "./store";

/** The storage analysis only depends on the construction: drawer positions and other joint values are left out. */
function structureKey(p: Project): string {
  return JSON.stringify(p.nodes.map((n) => (n.type === "group" && n.joint ? { ...n, joint: { ...n.joint, value: 0 } } : n))) + JSON.stringify(p.layers);
}

let cache: { key: string; geom: VehicleGeometry; analysis: StorageAnalysis } | null = null;

function cachedAnalysis(p: Project, geom: VehicleGeometry): StorageAnalysis {
  const key = structureKey(p);
  if (cache && cache.key === key && cache.geom === geom) return cache.analysis;
  const analysis = analyzeStorage(p, geom);
  cache = { key, geom, analysis };
  return analysis;
}

export interface StorageState {
  analysis: StorageAnalysis | null;
  plan: InventoryPlan | null;
  items: InventoryItem[];
}

/**
 * Storage analysis and inventory plan of the current project, computed only while the storage panel is open.
 * Panel and viewport share one cached result.
 */
export function useStorage(): StorageState {
  const open = useStore((s) => s.ui.storageOpen);
  const project = useDeferredValue(useStore((s) => s.project));
  const { geometry } = useVehicle();
  const analysis = useMemo(() => (open && geometry ? cachedAnalysis(project, geometry) : null), [open, project, geometry]);
  const items = useMemo(() => inventoryOf(project), [project]);
  const plan = useMemo(() => (analysis ? planInventory(items, analysis, project) : null), [analysis, items, project]);
  return { analysis, plan, items };
}
