import type { Project, VerificationStatus } from "../core/model";
import rawDefinition from "./data/toyota-proace-city.json";
import rawCustomVan from "./data/custom-van.json";
import type { BuildUpSizes, MeasurementDef, ResolvedMeasurement, VehicleDefinition, VehicleVariant } from "./types";
import { tr } from "../core/i18n";

export const PROACE_CITY: VehicleDefinition = rawDefinition as unknown as VehicleDefinition;
/** Template for any van: size-class starting values, to be replaced by the owner's measurements */
export const CUSTOM_VAN: VehicleDefinition = rawCustomVan as unknown as VehicleDefinition;

export const VEHICLE_DEFINITIONS: Record<string, VehicleDefinition> = {
  [PROACE_CITY.id]: PROACE_CITY,
  [CUSTOM_VAN.id]: CUSTOM_VAN,
};

/** What a project stores about its vehicle, as far as lookups need it */
export type VehicleRef = Pick<Project["vehicle"], "definitionId" | "variant">;

export function variantOf(v: VehicleRef): VehicleVariant {
  const def = getDefinition(v.definitionId);
  return def.variants.find((x) => x.id === v.variant) ?? def.variants.find((x) => x.id === def.defaultVariant) ?? def.variants[0]!;
}

/** Suggested layer thicknesses: vehicle values with the variant's differences on top */
export function buildUpSizes(v: VehicleRef): BuildUpSizes {
  const base = getDefinition(v.definitionId).buildUp;
  const own = variantOf(v).buildUp ?? {};
  return { floor: { ...base.floor, ...own.floor }, wall: { ...base.wall, ...own.wall }, ceiling: { ...base.ceiling, ...own.ceiling }, wheelarch: { ...base.wheelarch, ...own.wheelarch } };
}

/** Display name: the owner's name for the vehicle, otherwise vehicle type and variant */
export function vehicleName(v: Project["vehicle"]): string {
  const def = getDefinition(v.definitionId);
  if (v.name?.trim()) return v.name.trim();
  return `${tr(def.name)} ${tr(variantOf(v).label).split(" (")[0]}`;
}

export function getDefinition(id: string): VehicleDefinition {
  const d = VEHICLE_DEFINITIONS[id];
  if (!d) throw new Error(tr("Unbekannte Fahrzeugdefinition: {0}", id));
  return d;
}

function baseValue(m: MeasurementDef, variant: string): number | null {
  const v = m.values[variant] ?? m.values.all;
  return v === undefined ? null : v;
}

export function resolveMeasurements(
  def: VehicleDefinition,
  variant: string,
  overrides: Project["vehicle"]["overrides"],
): Map<string, ResolvedMeasurement> {
  const out = new Map<string, ResolvedMeasurement>();
  for (const m of def.measurements) {
    const o = overrides[m.key];
    const range = m.range?.[variant] ?? m.range?.all;
    const base: ResolvedMeasurement = {
      key: m.key,
      label: m.label,
      group: m.group,
      unit: m.unit,
      value: baseValue(m, variant),
      status: m.status,
      tolerance: m.tolerance,
      sourceIds: m.sourceIds,
      note: m.note,
      usedInGeometry: m.usedInGeometry,
      overridden: false,
      ...(range ? { range } : {}),
    };
    if (o) {
      base.value = o.value;
      base.status = o.status;
      base.tolerance = o.tolerance;
      base.overridden = true;
      base.verifiedAt = o.verifiedAt;
      if (o.note) base.note = o.note;
    }
    out.set(m.key, base);
  }
  return out;
}

/** Liefert Wert + Status; wirft, wenn ein für die Geometrie benötigter Wert fehlt. */
export function need(ms: Map<string, ResolvedMeasurement>, key: string): { v: number; s: VerificationStatus; tol: number } {
  const m = ms.get(key);
  if (!m || m.value === null || !Number.isFinite(m.value)) {
    throw new Error(tr("Fahrzeugmaß \"{0}\" fehlt – Geometrie kann nicht erzeugt werden.", key));
  }
  return { v: m.value, s: m.status, tol: m.tolerance };
}

export function measurementsOf(p: Pick<Project, "vehicle">): Map<string, ResolvedMeasurement> {
  return resolveMeasurements(getDefinition(p.vehicle.definitionId), variantOf(p.vehicle).id, p.vehicle.overrides);
}
