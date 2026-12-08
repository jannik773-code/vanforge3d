import type { VerificationStatus } from "./model";

/**
 * Fertige Produkte (Kaufteile) mit Herstellerangaben.
 * Maße: x = längste Seite (quer eingebaut), y = Tiefe, z = Höhe – jeweils Außenmaße in mm laut Quelle,
 * ohne Griffe/Anschlussfreiraum. Vor dem Einbau Lüftungsabstände laut Anleitung einplanen.
 * Abgerufen am 08.12.2026.
 */
export interface ProductSpec {
  id: string;
  kind: "fridge" | "power";
  manufacturer: string;
  model: string;
  /** Herstellernummer, falls angegeben */
  sku?: string;
  size: { x: number; y: number; z: number };
  weightKg: number;
  /** Kurzbeschreibung, z. B. Volumen oder Kapazität */
  spec: string;
  source: string;
  sourceUrl: string;
  status: VerificationStatus;
  note?: string;
  color: string;
}

export const PRODUCTS: ProductSpec[] = [
  {
    id: "dometic-cfx3-35",
    kind: "fridge",
    manufacturer: "Dometic",
    model: "CFX3 35",
    sku: "9600028179",
    size: { x: 694, y: 398, z: 407 },
    weightKg: 16.9,
    spec: "Kompressor, 36 l Gesamtvolumen",
    source: "Dometic Produktseite (B × H × T 398 × 407 × 694 mm, 16,9 kg)",
    sourceUrl: "https://www.dometic.com/en/product/dometic-cfx3-35-9600028179",
    status: "BESTAETIGT",
    color: "#3a3e44",
  },
  {
    id: "dometic-cfx3-45",
    kind: "fridge",
    manufacturer: "Dometic",
    model: "CFX3 45",
    sku: "9600025326",
    size: { x: 694, y: 398, z: 476 },
    weightKg: 18.7,
    spec: "Kompressor, 46 l Gesamtvolumen",
    source: "Dometic Produktseite (B × T × H 398 × 694 × 476 mm, 18,7 kg)",
    sourceUrl: "https://www.dometic.com/en/product/dometic-cfx3-45-9600025326",
    status: "BESTAETIGT",
    color: "#3a3e44",
  },
  {
    id: "dometic-cff-45",
    kind: "fridge",
    manufacturer: "Dometic",
    model: "CFF 45",
    sku: "9600012980",
    size: { x: 715, y: 398, z: 475 },
    weightKg: 18.6,
    spec: "Kompressor, 44 l Gesamtvolumen",
    source: "Dometic Produktseite (B × T × H 715 × 398 × 475 mm, 18,6 kg)",
    sourceUrl: "https://www.dometic.com/en/product/dometic-cff-45-97000150806",
    status: "BESTAETIGT",
    color: "#4a4f56",
  },
  {
    id: "truma-cooler-c44",
    kind: "fridge",
    manufacturer: "Truma",
    model: "Cooler C44",
    size: { x: 652, y: 412, z: 488 },
    weightKg: 23.4,
    spec: "Kompressor, 43 l Nutzvolumen",
    source: "Truma Cooler Broschüre 2025 (L × B × H 652 × 412 × 488 mm, 23,4 kg)",
    sourceUrl: "https://www.truma.com/wp-content/uploads/truma-cooler-brochure-2025-en.pdf",
    status: "BESTAETIGT",
    color: "#55595f",
  },
  {
    id: "alpicool-tww35",
    kind: "fridge",
    manufacturer: "Alpicool",
    model: "TWW35",
    size: { x: 711, y: 460, z: 441 },
    weightKg: 17.5,
    spec: "Kompressor, 35 l (2 Zonen 10 + 25 l)",
    source: "Händlerangabe energian.co.uk (711 × 460 × 441 mm, 17,5 kg)",
    sourceUrl: "https://energian.co.uk/pages/alpicool-tww35-portable-fridge-detailed-specifications",
    status: "GESCHAETZT",
    note: "Nur Händlerangabe, kein Herstellerdatenblatt gefunden – vor dem Bau nachmessen.",
    color: "#5b6168",
  },
  {
    id: "berger-beps-1200",
    kind: "power",
    manufacturer: "Berger Energy",
    model: "BEPS 1200",
    sku: "216444",
    size: { x: 329, y: 209, z: 262 },
    weightKg: 12,
    spec: "1.024 Wh LiFePO₄, 1.200 W",
    source: "Fritz Berger Produktseite (32,9 × 20,9 × 26,2 cm, 12 kg)",
    sourceUrl: "https://www.fritz-berger.de/artikel/berger-energy-beps-1200-tragbare-powerstation-1.024-wh-1.200-w-480552",
    status: "BESTAETIGT",
    color: "#3d4248",
  },
  {
    id: "ecoflow-delta-2",
    kind: "power",
    manufacturer: "EcoFlow",
    model: "DELTA 2",
    size: { x: 400, y: 211, z: 281 },
    weightKg: 12,
    spec: "1.024 Wh LiFePO₄, 1.800 W (Spitze 2.700 W)",
    source: "EcoFlow Datenblatt DELTA 2 (400 × 211 × 281 mm, 12 kg)",
    sourceUrl: "https://www.cliftoncameras.co.uk/uploads/specifications/EcoFlow%20DELTA%202%20UK%20Specifications.pdf",
    status: "BESTAETIGT",
    note: "1.024 Wh wie die BEPS 1200, aber 1.800 W Dauerleistung.",
    color: "#6b7077",
  },
];

export function findProduct(id: string | undefined): ProductSpec | undefined {
  return id ? PRODUCTS.find((p) => p.id === id) : undefined;
}
