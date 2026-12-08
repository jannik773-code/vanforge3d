import type { Material } from "./model";

/**
 * Standard-Materialbibliothek. Dichten sind typische Richtwerte aus Herstellerdatenblättern
 * gängiger Produkte und dienen ausschließlich einer GESCHÄTZTEN Gewichtsangabe.
 * Preise sind bewusst leer (null) – bitte eigene Einkaufspreise eintragen.
 */
export function defaultMaterials(): Material[] {
  const m = (
    id: string,
    name: string,
    density: number,
    color: string,
    kind: Material["kind"],
    defaultThickness?: number,
    sheetFormat: Material["sheetFormat"] = null,
  ): Material => ({ id, name, density, color, kind, pricePerM2: null, builtin: true, sheetFormat, ...(defaultThickness ? { defaultThickness } : {}) });
  return [
    m("birch", "Birke Multiplex", 680, "#d9b98a", "wood", 15, { length: 2500, width: 1250 }),
    m("poplar", "Pappelsperrholz", 450, "#e6d3a8", "wood", 15, { length: 2500, width: 1250 }),
    m("mdf", "MDF", 750, "#b59a7a", "wood", 18, { length: 2800, width: 2070 }),
    m("alu", "Aluminiumprofil", 2700, "#b8bec6", "metal"),
    m("steel", "Stahl (verzinkt)", 7850, "#8a9099", "metal"),
    m("plastic", "Kunststoff (PP)", 910, "#3c4150", "plastic"),
    m("felt", "Filz / Dämmvlies", 100, "#5d636e", "textile"),
    m("vinyl", "Vinyl", 1300, "#6f6a64", "plastic"),
    m("foam", "Schaumstoff / XPS", 35, "#9fb6c9", "foam"),
    m("upholstery", "Polster", 60, "#4b5a6b", "textile"),
  ];
}

export const PANEL_THICKNESS_PRESETS = [9, 12, 15, 18] as const;
