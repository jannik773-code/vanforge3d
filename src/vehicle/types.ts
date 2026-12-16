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
  /** Wert je Variante; fehlt eine Variante, gilt "all" */
  values: { all?: number; L1?: number; L2?: number };
  /** Herstellerangabe als Spanne (z. B. ausstattungsabhängig) */
  range?: { L1?: [number, number]; L2?: [number, number]; all?: [number, number] };
  status: VerificationStatus;
  /** ± mm bzw. kg */
  tolerance: number;
  sourceIds: string[];
  /** Für Geometrie verwendet? */
  usedInGeometry: boolean;
  note: string;
}

export interface VehicleDefinition {
  id: string;
  version: string;
  manufacturer: string;
  model: string;
  identification: {
    hsn: string;
    tsn: string;
    status: VerificationStatus;
    sourceIds: string[];
    note: string;
  };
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
