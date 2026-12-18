import type { BedSystem, ConceptCandidate } from "../core/buildGenerator";
import { buildVehicleGeometry, type VehicleGeometry } from "../vehicle/geometry";
import { PROACE_CITY, resolveMeasurements } from "../vehicle/resolve";
import { NO_BODY_HOLES, PRESETS, buildPresetProject, presetCosts, type PresetId } from "./presets";

/** Bed system of each preset: how the bed is made at night. */
export const PRESET_BED_SYSTEM: Record<PresetId, BedSystem> = {
  klappsofa: "pullout",
  laengssofa: "pullout",
  rocknroll: "fold",
  festbett: "fixed",
  boxen: "modular",
  baenke: "infill",
  querstau: "pullout",
  laengsstau: "pullout",
  baenkestau: "infill",
  rollrost: "infill",
  boxenstau: "modular",
  dinette: "fold",
  hochbett: "raised",
  tuerkueche: "fold",
  dachzelt: "rooftent",
  transportbox: "infill",
  draussen: "infill",
  sofaklapp: "fold",
};

/** All presets as generator candidates (complete, collision-checked layouts). */
export function presetCandidates(): ConceptCandidate[] {
  return PRESETS.map((p) => ({
    id: p.id,
    label: p.label,
    short: p.short,
    bedSystem: PRESET_BED_SYSTEM[p.id],
    bodyHoles: !NO_BODY_HOLES.includes(p.id),
    roofTent: p.id === "dachzelt",
    costEur: presetCosts(p.id).total,
    build: (mode) => buildPresetProject(p.id, mode),
  }));
}

/** Vehicle geometry the presets are built for (their own floor, wall and ceiling layers). */
export function conceptGeometry(): VehicleGeometry {
  const p = buildPresetProject("klappsofa", "day");
  return buildVehicleGeometry(resolveMeasurements(PROACE_CITY, p.vehicle.variant, p.vehicle.overrides), p.layers);
}
