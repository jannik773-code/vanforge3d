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
    m("birch", "Birke Multiplex", 680, "#e2c79c", "wood", 15, { length: 2500, width: 1250 }),
    m("poplar", "Pappelsperrholz", 450, "#ead8b2", "wood", 15, { length: 2500, width: 1250 }),
    m("mdf", "MDF", 750, "#b99a76", "wood", 18, { length: 2800, width: 2070 }),
    m("alu", "Aluminiumprofil", 2700, "#c8cdd3", "metal"),
    m("steel", "Stahl (verzinkt)", 7850, "#a4aab1", "metal"),
    m("plastic", "Kunststoff (PP)", 910, "#33373e", "plastic"),
    m("felt", "Filz / Dämmvlies", 100, "#8d9198", "textile"),
    m("vinyl", "Vinyl", 1300, "#8a8178", "plastic"),
    m("foam", "Schaumstoff / XPS", 35, "#a8c3dc", "foam"),
    m("upholstery", "Polster", 60, "#56606c", "textile"),
    // Ausbau-Presets (Dämmung/Verkleidung/Polster); Dichten sind Richtwerte
    m("alubutyl", "Alubutyl 2 mm (Entdröhnung)", 1700, "#9aa0a6", "metal", 2),
    m("armaflex", "Armaflex AF (Kautschuk-Dämmung)", 60, "#2d3035", "foam", 19),
    m("felt-light", "Filz hell (Nadelfilz/Akustikfilz)", 220, "#ddd6ca", "textile", 3),
    m("oak", "Eiche massiv (Deckenlamellen)", 690, "#d2ae7c", "wood", 12),
    m("cushion-sand", "Polster Kaltschaum, Bezug Sand", 45, "#b9ab95", "textile", 100),
    m("cushion-olive", "Polster Kaltschaum, Bezug Oliv", 45, "#7d8466", "textile", 100),
    m("glass", "Acrylglas getönt (Fenster)", 1190, "#30363d", "plastic"),
    m("stainless", "Edelstahl", 7900, "#c9ced3", "metal"),
  ];
}

export const PANEL_THICKNESS_PRESETS = [9, 12, 15, 18] as const;
