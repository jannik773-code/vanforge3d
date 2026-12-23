import { defaultVehicle } from "../core/project";
import type { Project } from "../core/model";
import { VEHICLE_DEFINITIONS } from "../vehicle/resolve";

/**
 * "My vehicle": the owner's van with its measured values, remembered on this device. New projects start with it, so
 * nobody has to enter registration data and measurements again. The app itself ships only vehicle types.
 */
const KEY = "vanforge.myVehicle";

type Vehicle = Project["vehicle"];

export function loadMyVehicle(): Vehicle | null {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "null") as Partial<Vehicle> | null;
    const def = v?.definitionId ? VEHICLE_DEFINITIONS[v.definitionId] : undefined;
    if (!v || !def || !def.variants.some((x) => x.id === v.variant)) return null;
    const overrides = Object.fromEntries(Object.entries(v.overrides ?? {}).filter(([, o]) => typeof o?.value === "number" && Number.isFinite(o.value)));
    return { ...defaultVehicle(), definitionId: def.id, definitionVersion: def.version, variant: v.variant!, overrides, ...(typeof v.name === "string" && v.name ? { name: v.name } : {}) };
  } catch {
    return null;
  }
}

/** Remembers the vehicle; false when the browser refuses to store it. */
export function saveMyVehicle(v: Vehicle): boolean {
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export function forgetMyVehicle(): void {
  try {
    globalThis.localStorage.removeItem(KEY);
  } catch {
    /* storage not available */
  }
}

export function newProjectVehicle(): Vehicle {
  return loadMyVehicle() ?? defaultVehicle();
}
