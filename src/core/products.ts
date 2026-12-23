import type { VerificationStatus } from "./model";
import { ELECTRIC_PRODUCTS, type ElectricData } from "./electricProducts";
import { numberLocale, tr } from "./i18n";

/**
 * Ready-made products (bought parts) with manufacturer data.
 * Dimensions: x = longest side (installed transversely), y = depth, z = height – outer dimensions in mm as stated by the
 * source, without handles or connection clearance. Plan ventilation clearances from the manual before installing.
 * Retrieved on 2026-12-08.
 *
 * Batteries, inverters and chargers live in electricProducts.ts.
 *
 * Adding a product: add an entry to PRODUCTS (order does not matter, the library sorts by category, kind and key figure).
 * Adding a kind: extend ProductKind and PRODUCT_KIND_LABEL and list it in one PRODUCT_CATEGORIES entry.
 */
export type ProductKind = "fridge" | "power" | "battery" | "inverter" | "charger" | "solar" | "vent" | "window" | "cooking" | "sink" | "water";

export interface ProductSpec {
  id: string;
  kind: ProductKind;
  /** Empty for generic products (typical dimensions, no specific manufacturer) */
  manufacturer: string;
  model: string;
  /** Manufacturer's part number, if stated */
  sku?: string;
  size: { x: number; y: number; z: number };
  weightKg: number;
  /** Short description, e.g. volume or capacity */
  spec: string;
  /** Key figure of the kind (battery Wh, volume in l, …): shown first in lists and used for sorting */
  key?: { value: number; unit: "Wh" | "Ah" | "A" | "l" | "W" | "mm" };
  /** Values for the electrics planner (batteries, inverters, chargers) */
  electric?: ElectricData;
  source: string;
  sourceUrl: string;
  status: VerificationStatus;
  note?: string;
  color: string;
  /** Guide price in € incl. VAT according to the source (when retrieved); missing = unknown */
  priceEur?: number;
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
    spec: tr("Kompressor, 36 l Gesamtvolumen"),
    key: { value: 36, unit: "l" },
    source: "Dometic Produktseite (B × H × T 398 × 407 × 694 mm, 16,9 kg)",
    sourceUrl: "https://www.dometic.com/en/product/dometic-cfx3-35-9600028179",
    status: "BESTAETIGT",
    color: "#3a3e44",
  },
  {
    id: "dometic-cff-12",
    kind: "fridge",
    manufacturer: "Dometic",
    model: "CFF 12",
    sku: "97000133103",
    size: { x: 562, y: 235, z: 380 },
    weightKg: 9.7,
    spec: tr("Kompressor, 13 l, 12/24 V, 45 W"),
    key: { value: 13, unit: "l" },
    source: "Dometic Produktseite (B × H × T 235 × 380 × 562 mm, 9,7 kg, 349 €)",
    sourceUrl: "https://www.dometic.com/de-de/outdoor/kuhlboxen/elektrische-kuhlboxen/dometic-cff-12-265692",
    status: "BESTAETIGT",
    color: "#3a3e44",
    priceEur: 349,
  },
  {
    id: "dometic-cfx3-45",
    kind: "fridge",
    manufacturer: "Dometic",
    model: "CFX3 45",
    sku: "9600025326",
    size: { x: 694, y: 398, z: 476 },
    weightKg: 18.7,
    spec: tr("Kompressor, 46 l Gesamtvolumen"),
    key: { value: 46, unit: "l" },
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
    spec: tr("Kompressor, 44 l Gesamtvolumen"),
    key: { value: 44, unit: "l" },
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
    spec: tr("Kompressor, 43 l Nutzvolumen"),
    key: { value: 43, unit: "l" },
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
    spec: tr("Kompressor, 35 l (2 Zonen 10 + 25 l)"),
    key: { value: 35, unit: "l" },
    source: "Händlerangabe energian.co.uk (711 × 460 × 441 mm, 17,5 kg)",
    sourceUrl: "https://energian.co.uk/pages/alpicool-tww35-portable-fridge-detailed-specifications",
    status: "GESCHAETZT",
    note: tr("Nur Händlerangabe, kein Herstellerdatenblatt gefunden – vor dem Bau nachmessen."),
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
    spec: tr("1.024 Wh LiFePO₄, 1.200 W"),
    key: { value: 1024, unit: "Wh" },
    source: "Fritz Berger Produktseite (32,9 × 20,9 × 26,2 cm, 12 kg)",
    sourceUrl: "https://www.fritz-berger.de/artikel/berger-energy-beps-1200-tragbare-powerstation-1.024-wh-1.200-w-480552",
    status: "BESTAETIGT",
    priceEur: 469,
    note: tr("Laden: 230 V bis 1.000 W, Solar/Kfz XT60 11,5–50 V bis 400 W (Fritz Berger, abgerufen 10.12.2026)."),
    color: "#3d4248",
  },
  {
    id: "ecoflow-delta-2",
    kind: "power",
    manufacturer: "EcoFlow",
    model: "DELTA 2",
    size: { x: 400, y: 211, z: 281 },
    weightKg: 12,
    spec: tr("1.024 Wh LiFePO₄, 1.800 W (Spitze 2.700 W)"),
    key: { value: 1024, unit: "Wh" },
    source: "EcoFlow Datenblatt DELTA 2 (400 × 211 × 281 mm, 12 kg)",
    sourceUrl: "https://www.cliftoncameras.co.uk/uploads/specifications/EcoFlow%20DELTA%202%20UK%20Specifications.pdf",
    status: "BESTAETIGT",
    note: tr("1.800 W Dauerleistung bei 1.024 Wh Kapazität."),
    color: "#6b7077",
  },
  {
    id: "berger-plus-fan-40",
    kind: "vent",
    manufacturer: "Berger",
    model: "Plus Fan Dachhaube 40 × 40 cm",
    sku: "739507",
    size: { x: 593, y: 450, z: 174 },
    weightKg: 4.9,
    spec: tr("Ventilator (max. 20 W), LED (4 W), Fliegengitter, Verdunkelungsrollo, Fernbedienung; Dachstärke 27–80 mm"),
    source: "Fritz Berger Produktseite (593 × 450 × 174 mm, Ausschnitt 400 × 400 mm, 4,9 kg, 219 €)",
    sourceUrl: "https://www.fritz-berger.de/artikel/berger-plus-fan-dachhaube-mit-ventilator,-led,-fernbedienung,-fliegengitter-und-verdunkelungsrollo-40-x-40-cm-413186?varid=412850",
    status: "BESTAETIGT",
    priceEur: 219,
    note: tr("Aufbauhöhe über Dach 127 mm. Vor dem Ausschnitt Dachspriegel und Dachträger prüfen."),
    color: "#2c2f33",
  },
  {
    id: "reimo-rw-style-500x300",
    kind: "window",
    manufacturer: "Reimo",
    model: "RW Style Ausstellfenster 500 × 300 mm",
    sku: "318112",
    size: { x: 527, y: 40, z: 327 },
    weightKg: 3.5,
    spec: tr("Ausstellfenster 37°, Ausschnitt 500 × 300 mm, Wandstärke 30 mm; Innenrahmen mit Plissee + Fliegengitter optional"),
    source: "Reimo Produktseite (Außenmaß 527 × 327 mm, 169 €; Gewicht nicht angegeben)",
    sourceUrl: "https://reimo.com/en/camping-shop/van-windows-caravan-windows-camper-windows-blinds-vents/van-conversion-windows-ford-renault-fiat-mercedes/77287/rw-style-fenster-500x300?c=1143",
    status: "GESCHAETZT",
    note: tr("Maße und Preis laut Reimo, Gewicht geschätzt. Innenrahmen mit Plissee/Fliegengitter ca. 90 € extra (geschätzt). Einbau laut Reimo durch Fachpersonal. Alternative: Dometic S4 500 × 300 (ca. 485 €). Lage zwischen den Wandsicken am Fahrzeug prüfen."),
    priceEur: 169,
    color: "#30363d",
  },
  {
    id: "induction-1zone-1000",
    kind: "cooking",
    manufacturer: "",
    model: "Einbau-Induktion 1 Zone (auf ≤ 1.000 W begrenzbar)",
    size: { x: 340, y: 290, z: 55 },
    weightKg: 2.5,
    spec: tr("230 V über Wechselrichter oder Powerstation; braucht mindestens 1.000 W Dauerleistung"),
    key: { value: 1000, unit: "W" },
    source: "Platzhalter – Maße typischer Einzonen-Kochfelder, nicht herstellerbezogen",
    sourceUrl: "https://www.dometic.com/de-de/produkt/dometic-cvi1350-9600050570",
    status: "GESCHAETZT",
    note: tr("Nicht jedes Induktionsfeld passt: z. B. Dometic CVI1350 zieht 2.300 W und überlastet kleine Wechselrichter. Gerät mit Leistungsbegrenzung passend zum Wechselrichter wählen."),
    priceEur: 120,
    color: "#1d1f22",
  },
  {
    id: "sink-round-260",
    kind: "sink",
    manufacturer: "",
    model: "Edelstahl-Rundspüle Ø 260 mm mit Klapphahn",
    size: { x: 280, y: 280, z: 140 },
    weightKg: 1.8,
    spec: tr("Spüle mit Klappwasserhahn und 12-V-Tauchpumpe"),
    source: "Platzhalter – typische Campingspüle",
    sourceUrl: "https://www.reimo.com/Camping-Shop/",
    status: "GESCHAETZT",
    priceEur: 110,
    color: "#c9ced3",
  },
  {
    id: "canister-10l",
    kind: "water",
    manufacturer: "",
    model: "Frischwasserkanister 10 l (gefüllt)",
    size: { x: 300, y: 190, z: 270 },
    weightKg: 10.8,
    spec: tr("10 l Frischwasser, Gewicht inkl. Füllung"),
    key: { value: 10, unit: "l" },
    source: "Platzhalter – typischer 10-l-Kanister",
    sourceUrl: "https://www.reimo.com/Camping-Shop/",
    status: "GESCHAETZT",
    priceEur: 18,
    color: "#5d8fb8",
  },
  {
    id: "canister-5l-grey",
    kind: "water",
    manufacturer: "",
    model: "Grauwasserkanister 5 l (leer)",
    size: { x: 250, y: 190, z: 150 },
    weightKg: 0.5,
    spec: tr("Abwasser der Spüle"),
    key: { value: 5, unit: "l" },
    source: "Platzhalter – typischer 5-l-Kanister",
    sourceUrl: "https://www.reimo.com/Camping-Shop/",
    status: "GESCHAETZT",
    priceEur: 12,
    color: "#7b7f86",
  },
  ...ELECTRIC_PRODUCTS,
];

export const PRODUCT_KIND_LABEL: Record<ProductKind, string> = {
  fridge: tr("Kühlbox"),
  power: tr("Powerstation"),
  battery: tr("Batterie"),
  inverter: tr("Wechselrichter"),
  charger: tr("Laderegler & Ladegeräte"),
  solar: tr("Solarmodul"),
  vent: tr("Dachhaube"),
  window: tr("Fenster"),
  cooking: tr("Kochfeld"),
  sink: tr("Spüle"),
  water: tr("Wasser"),
};

export type ProductCategoryId = "electrics" | "cooling" | "kitchen" | "water" | "openings";

/** Library categories in display order; every kind belongs to exactly one category. */
export const PRODUCT_CATEGORIES: { id: ProductCategoryId; label: string; kinds: ProductKind[] }[] = [
  { id: "electrics", label: tr("Elektrik"), kinds: ["power", "battery", "inverter", "charger", "solar"] },
  { id: "cooling", label: tr("Kühlen"), kinds: ["fridge"] },
  { id: "kitchen", label: tr("Kochen & Spülen"), kinds: ["cooking", "sink"] },
  { id: "water", label: tr("Wasser"), kinds: ["water"] },
  { id: "openings", label: tr("Fenster & Dachhauben"), kinds: ["window", "vent"] },
];

export function findProduct(id: string | undefined): ProductSpec | undefined {
  return id ? PRODUCTS.find((p) => p.id === id) : undefined;
}

/** Belongs to the electrics budget: power stations, batteries, inverters, chargers. */
export const isElectricProduct = (p: ProductSpec) => PRODUCT_CATEGORIES.find((c) => c.id === "electrics")!.kinds.includes(p.kind);

/** Generic products carry typical dimensions instead of one manufacturer's data. */
export const isGenericProduct = (p: ProductSpec) => p.manufacturer === "";

/** Name as stored in projects (German, translated at display with tr()). */
export function productName(p: ProductSpec): string {
  return isGenericProduct(p) ? p.model : `${p.manufacturer} ${p.model}`;
}

/** Name in the current UI language. */
export function productLabel(p: ProductSpec): string {
  return isGenericProduct(p) ? tr(p.model) : `${tr(p.manufacturer)} ${tr(p.model)}`;
}

/** Products of a category: by kind, brand products before generic ones, then small to large by key figure, then by name. */
export function productsIn(category: ProductCategoryId, products: readonly ProductSpec[] = PRODUCTS): ProductSpec[] {
  const kinds = PRODUCT_CATEGORIES.find((c) => c.id === category)!.kinds;
  return products
    .filter((p) => kinds.includes(p.kind))
    .sort(
      (a, b) =>
        kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
        Number(isGenericProduct(a)) - Number(isGenericProduct(b)) ||
        (a.key?.value ?? 1e9) - (b.key?.value ?? 1e9) ||
        productName(a).localeCompare(productName(b), "de"),
    );
}

/** One comparable line per product: key figure, outer dimensions, weight, guide price. */
export function productFacts(p: ProductSpec): string {
  const n = (v: number) => v.toLocaleString(numberLocale());
  return [
    ...(p.key ? [`${n(p.key.value)} ${p.key.unit}`] : []),
    `${p.size.x} × ${p.size.y} × ${p.size.z} mm`,
    `${n(p.weightKg)} kg`,
    ...(isGenericProduct(p) ? [tr("typische Maße")] : []),
    ...(p.priceEur ? [tr("ca. {0} €", n(p.priceEur))] : []),
  ]
    .map((x) => x.replace(/ /g, "\u00a0")) // wrap only between the facts, not inside "469 €"
    .join(" · ");
}
