import type { VerificationStatus } from "../core/model";
import { tr } from "../core/i18n";

export interface SourceRef {
  id: string;
  title: string;
  publisher: string;
  url: string;
  /** Dokumentversion / Artikelnummer, so wie im Dokument angegeben */
  version: string;
  /** Erscheinungs- bzw. Standdatum laut Dokument */
  documentDate: string;
  /** Für welche Fahrzeugvariante die Quelle gilt */
  variantScope: string;
  /** Wann in VanForge geprüft */
  checkedAt: string;
  note?: string;
}

export interface MeasurementDef {
  key: string;
  label: string;
  group: "Außen" | "Laderaum" | "Türen" | "Radkasten" | "Karosserie" | "Kabine" | "Gewicht";
  unit: "mm" | "kg";
  /** Value per variant id; "all" applies when the variant has none */
  values: Record<string, number | undefined>;
  /** Herstellerangabe als Spanne (z. B. ausstattungsabhängig) */
  range?: Record<string, [number, number] | undefined>;
  status: VerificationStatus;
  /** ± mm bzw. kg */
  tolerance: number;
  sourceIds: string[];
  /** Für Geometrie verwendet? */
  usedInGeometry: boolean;
  note: string;
}

/** Layer thicknesses (mm) a vehicle suggests for its build-up; core/buildUps.ts turns them into layers. */
export interface BuildUpSizes {
  floor: { insulation: number; battenWidth: number; battenSpacing: number; board: number; cover: number };
  wall: { insulation: number; lining: number };
  ceiling: { insulation: number; battenWidth: number; battenSpacing: number; lining: number };
  wheelarch: { lining: number };
}

export interface VehicleVariant {
  id: string;
  label: string;
  /** Id of an extracted body contour (vehicle/contour.ts); without one the body is built from the measurements */
  contour?: string;
  /** Id of a detailed 3D model (viewport/vehicleAsset.ts) */
  model?: string;
  /** Sizes that differ from the vehicle's build-up */
  buildUp?: { [Z in keyof BuildUpSizes]?: Partial<BuildUpSizes[Z]> };
}

/** Everything the app knows about a vehicle type. A new vehicle is one JSON file (docs/adding-a-vehicle.md). */
export interface VehicleDefinition {
  id: string;
  version: string;
  /** Short display name */
  name: string;
  manufacturer: string;
  model: string;
  identification: {
    hsn: string;
    tsn: string;
    status: VerificationStatus;
    sourceIds: string[];
    note: string;
  };
  variants: VehicleVariant[];
  defaultVariant: string;
  /** Complete layouts (presets, generator) exist for this vehicle's dimensions */
  layoutLibrary: boolean;
  buildUp: BuildUpSizes;
  coordinateSystem: string;
  bodyFacts: {
    slidingDoorSide: "right" | "left" | "both";
    partitionRemoved: boolean;
    frontSeating?: "driver+passenger" | "driver+doubleBench";
  };
  sources: SourceRef[];
  measurements: MeasurementDef[];
  openQuestions: string[];
}

/** Aufgelöster Messwert für eine Variante inkl. Projekt-Kalibrierung. */
export interface ResolvedMeasurement {
  key: string;
  label: string;
  group: MeasurementDef["group"];
  unit: MeasurementDef["unit"];
  value: number | null;
  range?: [number, number];
  status: VerificationStatus;
  tolerance: number;
  sourceIds: string[];
  note: string;
  usedInGeometry: boolean;
  overridden: boolean;
  verifiedAt?: string;
}

export const STATUS_ORDER: VerificationStatus[] = ["BESTAETIGT", "GEMESSEN", "ABGELEITET", "GESCHAETZT", "UNBEKANNT"];

export const STATUS_LABEL: Record<VerificationStatus, string> = {
  BESTAETIGT: tr("BESTÄTIGT"),
  GEMESSEN: tr("GEMESSEN"),
  ABGELEITET: tr("ABGELEITET"),
  GESCHAETZT: tr("GESCHÄTZT"),
  UNBEKANNT: tr("UNBEKANNT"),
};

export function worstStatus(...s: VerificationStatus[]): VerificationStatus {
  let worst = 0;
  for (const x of s) worst = Math.max(worst, STATUS_ORDER.indexOf(x));
  return STATUS_ORDER[worst]!;
}

export function isUnconfirmed(s: VerificationStatus): boolean {
  return s === "GESCHAETZT" || s === "UNBEKANNT";
}
