import type { BatteryChemistry } from "./model";
import type { ProductSpec } from "./products";
import { numberLocale, tr } from "./i18n";

/**
 * Batteries, inverters and chargers for fixed installations. `electric` holds the values the electrics planner works
 * with, so a chosen device fills in the plan (core/electricDevices.ts).
 *
 * Dimensions as mounted: x = width, y = depth, z = height. Retrieved on 2026-12-21. Prices include 19 % VAT: the shops
 * list many of these devices at the 0 % rate for photovoltaics on buildings, those prices were multiplied by 1.19.
 */
export type ElectricData =
  | { role: "battery"; chemistry: BatteryChemistry; volts: 12 | 24; ah: number; maxDischargeA?: number; maxChargeA?: number }
  /** `chargerA` set = inverter/charger with transfer switch */
  | { role: "inverter"; volts: 12 | 24; watts: number; idleW: number; chargerA?: number }
  | { role: "mppt"; maxV: number; maxA: number }
  /** `volts` = voltage of the leisure battery it charges */
  | { role: "booster"; volts: 12 | 24; amps: number }
  /** One module, values from its label */
  | { role: "solar"; wp: number; vocV: number; iscA: number }
  | { role: "charger"; volts: 12 | 24; amps: number };

const BLUE = "#2a4a6e";
const VICTRON_BMS_NOTE = tr("Braucht ein externes BMS des Herstellers (nicht im Preis enthalten), das Verbraucher und Ladegeräte abschaltet.");

const lfpSmart = (volts: 12 | 24, ah: number, size: ProductSpec["size"], weightKg: number, maxDischargeA: number, maxChargeA: number, priceEur?: number): ProductSpec => ({
  id: `victron-lfp-smart-${volts}-${ah}`,
  kind: "battery",
  manufacturer: "Victron",
  model: `Lithium Smart ${volts === 12 ? "12,8" : "25,6"} V / ${ah} Ah`,
  size,
  weightKg,
  spec: tr("LiFePO₄, {0} V, dauerhaft bis {1} A, Laden bis {2} A empfohlen", volts, maxDischargeA, maxChargeA),
  key: { value: ah, unit: "Ah" },
  electric: { role: "battery", chemistry: "lifepo4", volts, ah, maxDischargeA, maxChargeA },
  source: `Victron Handbuch Lithium Battery Smart, Technical data (H × B × T ${size.z} × ${size.x} × ${size.y} mm)`,
  sourceUrl: "https://www.victronenergy.com/media/pg/Lithium_Battery_Smart/en/technical-data.html",
  status: "BESTAETIGT",
  note: VICTRON_BMS_NOTE,
  color: BLUE,
  ...(priceEur ? { priceEur } : {}),
});

const lead = (chemistry: "agm" | "gel", weightKg: number, priceEur: number, sourceUrl: string): ProductSpec => ({
  id: `victron-${chemistry}-110`,
  kind: "battery",
  manufacturer: "Victron",
  model: `${chemistry === "agm" ? "AGM" : "Gel"} Deep Cycle 12 V / 110 Ah`,
  size: { x: 330, y: 171, z: 220 },
  weightKg,
  spec: chemistry === "agm" ? tr("AGM (Blei), 12 V, etwa die Hälfte nutzbar") : tr("Gel (Blei), 12 V, etwa die Hälfte nutzbar"),
  key: { value: 110, unit: "Ah" },
  electric: { role: "battery", chemistry, volts: 12, ah: 110 },
  source: `Händlerangabe set-stromerzeuger.de (330 × 171 × 220 mm, ${weightKg} kg)`,
  sourceUrl,
  status: "GESCHAETZT",
  note: tr("Händlerangabe, vor dem Bau mit dem Datenblatt abgleichen."),
  color: "#4a4f56",
  priceEur,
});

const inverterSmart = (volts: 12 | 24, va: number, watts: number, idleW: number, size: ProductSpec["size"], weightKg: number, priceEur?: number): ProductSpec => ({
  id: `victron-inverter-smart-${volts}-${va}`,
  kind: "inverter",
  manufacturer: "Victron",
  model: `Phoenix Inverter Smart ${volts}/${va}`,
  size,
  weightKg,
  spec: tr("Wechselrichter reiner Sinus, {0} V, dauerhaft {1} W", volts, watts),
  key: { value: watts, unit: "W" },
  electric: { role: "inverter", volts, watts, idleW },
  source: `Victron Handbuch Inverter Smart, Technical specifications (H × B × T ${size.z} × ${size.x} × ${size.y} mm)`,
  sourceUrl: "https://victronenergy.com/media/pg/Inverter_Smart/en/technical-specifications.html",
  status: "BESTAETIGT",
  color: BLUE,
  ...(priceEur ? { priceEur } : {}),
});

const multiplus = (volts: 12 | 24, va: number, chargerA: number, watts: number, idleW: number, size: ProductSpec["size"], weightKg: number, priceEur?: number): ProductSpec => ({
  id: `victron-multiplus-${volts}-${va}`,
  kind: "inverter",
  manufacturer: "Victron",
  model: `MultiPlus ${volts}/${va}/${chargerA}`,
  size,
  weightKg,
  spec: tr("Kombigerät {0} V: Wechselrichter {1} W, Ladegerät {2} A, Netzumschaltung", volts, watts, chargerA),
  key: { value: watts, unit: "W" },
  electric: { role: "inverter", volts, watts, idleW, chargerA },
  source: `Victron Datenblatt MultiPlus 800VA–5kVA (H × B × T ${size.z} × ${size.x} × ${size.y} mm, ${weightKg} kg)`,
  sourceUrl: "https://www.victronenergy.com/upload/documents/Datasheet-MultiPlus-inverter-charger-800VA-5kVA-EN-.pdf",
  status: "BESTAETIGT",
  color: BLUE,
  ...(priceEur ? { priceEur } : {}),
});

const mppt = (maxV: number, maxA: number, size: ProductSpec["size"], weightKg: number, priceEur: number): ProductSpec => ({
  id: `victron-mppt-${maxV}-${maxA}`,
  kind: "charger",
  manufacturer: "Victron",
  model: `SmartSolar MPPT ${maxV}/${maxA}`,
  size,
  weightKg,
  spec: tr("Solar-Laderegler, Module bis {0} V, Ladestrom {1} A", maxV, maxA),
  key: { value: maxA, unit: "A" },
  electric: { role: "mppt", maxV, maxA },
  source: `Victron Handbuch SmartSolar MPPT (H × B × T ${size.z} × ${size.x} × ${size.y} mm)`,
  sourceUrl:
    maxA >= 30
      ? "https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_100-30__100-50/en/technical-specifications.html"
      : "https://www.victronenergy.com/media/pg/Manual_SmartSolar_MPPT_75-10_up_to_100-20/en/technical-specifications.html",
  status: "BESTAETIGT",
  color: BLUE,
  priceEur,
});

const orion = (volts: 12 | 24, amps: number, priceEur?: number): ProductSpec => ({
  id: `victron-orion-12-${volts}-${amps}`,
  kind: "charger",
  manufacturer: "Victron",
  model: `Orion-Tr Smart 12/${volts}-${amps}`,
  size: { x: 187, y: 86, z: 131 },
  weightKg: 1.8,
  spec: tr("Ladebooster von der Starterbatterie, 12 → {0} V, {1} A, nicht isoliert", volts, amps),
  key: { value: amps, unit: "A" },
  electric: { role: "booster", volts, amps },
  source: "Victron Handbuch Orion-Tr Smart, Specifications (H × B × T 131 × 187 × 86 mm, 1,8 kg)",
  sourceUrl: "https://www.victronenergy.com/media/pg/Orion-Tr_Smart_DC-DC_Charger_-_Non-Isolated/en/specifications--non-isolated-.html",
  status: "BESTAETIGT",
  color: BLUE,
  ...(priceEur ? { priceEur } : {}),
});

const blueSmart = (volts: 12 | 24, amps: number, priceEur?: number): ProductSpec => ({
  id: `victron-ip22-${volts}-${amps}`,
  kind: "charger",
  manufacturer: "Victron",
  model: `Blue Smart IP22 ${volts}/${amps}`,
  size: { x: 108, y: 65, z: 235 },
  weightKg: 1.3,
  spec: tr("Landstrom-Ladegerät, {0} V, {1} A", volts, amps),
  key: { value: amps, unit: "A" },
  electric: { role: "charger", volts, amps },
  source: "Victron Handbuch Blue Smart IP22, Technical specifications (H × B × T 235 × 108 × 65 mm, 1,3 kg)",
  sourceUrl: "https://victronenergy.com/media/pg/Blue_Smart_IP22_Charger_230V_manual/en/technical-specifications.html",
  status: "BESTAETIGT",
  color: BLUE,
  ...(priceEur ? { priceEur } : {}),
});

const solar = (wp: number, sku: string, vocV: number, iscA: number, size: ProductSpec["size"], weightKg: number, priceEur?: number): ProductSpec => ({
  id: `victron-solar-${wp}`,
  kind: "solar",
  manufacturer: "Victron",
  model: `BlueSolar Mono ${wp} W`,
  sku,
  size,
  weightKg,
  spec: tr("Solarmodul mit Rahmen, {0} Wp, Voc {1} V, Isc {2} A", wp, vocV.toLocaleString(numberLocale()), iscA.toLocaleString(numberLocale())),
  key: { value: wp, unit: "W" },
  electric: { role: "solar", wp, vocV, iscA },
  source: `Victron Datenblatt BlueSolar Monocrystalline (${Math.max(size.x, size.y)} × ${Math.min(size.x, size.y)} × ${size.z} mm, ${weightKg} kg)`,
  sourceUrl: "https://www.victronenergy.de/upload/documents/Datasheet-BlueSolar-Monocrystalline-Panels-DE.pdf",
  status: "BESTAETIGT",
  note: tr("Gewicht ohne Halter und Kleber. Zulässige Dachlast steht im Fahrzeughandbuch."),
  color: "#141a26",
  ...(priceEur ? { priceEur } : {}),
});

export const ELECTRIC_PRODUCTS: ProductSpec[] = [
  lfpSmart(12, 100, { x: 321, y: 152, z: 197 }, 14, 200, 50, 550),
  lfpSmart(12, 160, { x: 321, y: 152, z: 237 }, 18, 320, 80),
  lfpSmart(12, 200, { x: 321, y: 152, z: 237 }, 20, 400, 100, 820),
  lfpSmart(12, 330, { x: 359, y: 206, z: 265 }, 29, 400, 150),
  lfpSmart(24, 200, { x: 650, y: 163, z: 237 }, 39, 400, 100),
  lead("agm", 32, 268, "https://set-stromerzeuger.de/shop/victron-12v-110ah-agm-deep-cycle-battery-bat412101084/"),
  lead("gel", 33, 272, "https://set-stromerzeuger.de/shop/victron-12v-110ah-gel-deep-cycle-battery-bat412101104/"),
  {
    id: "bulltron-100-basic",
    kind: "battery",
    manufacturer: "BullTron",
    model: "LiFePO₄ Basic 12,8 V / 100 Ah",
    sku: "LI100B150-12-B",
    size: { x: 318, y: 175, z: 189 },
    weightKg: 11.5,
    spec: tr("LiFePO₄, {0} V, dauerhaft bis {1} A, Laden bis {2} A empfohlen", 12, 150, 50),
    key: { value: 100, unit: "Ah" },
    electric: { role: "battery", chemistry: "lifepo4", volts: 12, ah: 100, maxDischargeA: 150, maxChargeA: 50 },
    source: "BullTron Datenblatt LI100B150-12-B (L × B × H 318 × 175 × 189 mm, 11,5 kg)",
    sourceUrl: "https://www.akkuman.de/shop/mediafiles/PDF/BullTron/datenblatt-bullton-100Ah-Basic.pdf",
    status: "BESTAETIGT",
    note: tr("BMS ist eingebaut, ein externes ist nicht nötig."),
    color: "#2c3036",
  },
  inverterSmart(12, 1600, 1300, 8, { x: 219, y: 125, z: 485 }, 12),
  inverterSmart(12, 2000, 1600, 8, { x: 219, y: 125, z: 485 }, 13, 500),
  inverterSmart(12, 3000, 2400, 12, { x: 285, y: 150, z: 533 }, 19),
  inverterSmart(24, 3000, 2400, 13, { x: 285, y: 150, z: 485 }, 19),
  multiplus(12, 1600, 70, 1300, 8, { x: 214, y: 110, z: 375 }, 10, 725),
  multiplus(12, 2000, 80, 1600, 9, { x: 255, y: 125, z: 520 }, 12, 940),
  multiplus(12, 3000, 120, 2400, 15, { x: 258, y: 218, z: 362 }, 18, 1030),
  multiplus(24, 3000, 70, 2400, 15, { x: 258, y: 218, z: 362 }, 18),
  mppt(75, 15, { x: 113, y: 40, z: 100 }, 0.5, 69),
  mppt(100, 20, { x: 131, y: 60, z: 100 }, 0.65, 97),
  mppt(100, 30, { x: 186, y: 70, z: 130 }, 1.3, 139),
  mppt(100, 50, { x: 186, y: 70, z: 130 }, 1.3, 199),
  orion(12, 30, 199),
  orion(24, 15),
  blueSmart(12, 20, 148),
  blueSmart(12, 30, 178),
  blueSmart(24, 16),
  solar(115, "SPM041151202", 23.32, 6.61, { x: 1030, y: 668, z: 30 }, 8, 106),
  solar(140, "SPM041401200", 23.6, 8.05, { x: 1250, y: 668, z: 30 }, 9, 147),
  solar(175, "SPM041751200", 23.7, 9.89, { x: 1485, y: 668, z: 30 }, 11, 154),
  solar(215, "SPM042152402", 46.01, 5.65, { x: 1580, y: 705, z: 35 }, 11.7, 208),
  solar(305, "SPM043052002", 39.7, 10.27, { x: 1658, y: 1002, z: 35 }, 19),
];
