import type { ElectricData } from "./electricProducts";
import { DEFAULT_BOOSTER, DEFAULT_INVERTER, DEFAULT_SHORE, DEFAULT_SOLAR, mpptNeedV, solarWp, type DeviceRole } from "./electrics";
import { tr } from "./i18n";
import type { ElectricSystem, Project } from "./model";
import { PRODUCTS, findProduct, productLabel, type ProductSpec } from "./products";

/**
 * Link between the electrics plan (`planning.power.system`) and the real devices of the parts library. A product counts
 * as chosen while the plan has exactly its values (`system.devices` only settles ties), and as built in when it stands
 * in the van.
 */

export type ElectricProduct = ProductSpec & { electric: ElectricData };

export const ROLE_LABEL: Record<DeviceRole, string> = {
  battery: tr("Batterie"),
  inverter: tr("Wechselrichter"),
  solar: tr("Solarmodule"),
  mppt: tr("Solar-Laderegler"),
  booster: tr("Ladebooster"),
  charger: tr("Landstrom-Ladegerät"),
};
const ROLES = Object.keys(ROLE_LABEL) as DeviceRole[];

const isElectric = (p: ProductSpec | undefined): p is ElectricProduct => !!p?.electric;

/** Devices the plan needs; an inverter/charger replaces the separate shore power charger. */
export function neededRoles(s: ElectricSystem): DeviceRole[] {
  return ROLES.filter((r) => {
    switch (r) {
      case "battery":
        return true;
      case "inverter":
        return !!s.inverter;
      case "solar":
      case "mppt":
        return solarWp(s) > 0;
      case "booster":
        return !!s.booster && s.booster.amps > 0;
      case "charger":
        return !!s.shore && s.shore.chargerA > 0 && !s.inverter?.combi;
    }
  });
}

/** Whether the product can work at the system voltage (12 V batteries in pairs also make 24 V). */
function fitsVoltage(p: ElectricProduct, s: ElectricSystem): boolean {
  const e = p.electric;
  if (e.role === "mppt" || e.role === "solar") return true;
  if (e.role === "battery") return e.volts <= s.systemVoltage;
  return e.volts === s.systemVoltage;
}

export function productsForRole(role: DeviceRole, s: ElectricSystem): ElectricProduct[] {
  return PRODUCTS.filter(isElectric)
    .filter((p) => p.electric.role === role && fitsVoltage(p, s))
    .sort((a, b) => (a.key?.value ?? 0) - (b.key?.value ?? 0));
}

/** Batteries wired in series to reach the system voltage */
const inSeries = (p: ElectricProduct, s: ElectricSystem) => (p.electric.role === "battery" ? s.systemVoltage / p.electric.volts : 1);
/** How many pieces of the product the plan needs */
export function piecesNeeded(p: ElectricProduct, s: ElectricSystem): number {
  if (p.electric.role === "battery") return s.battery.count * inSeries(p, s);
  if (p.electric.role === "solar") return s.solar ? s.solar.series * s.solar.parallel : 0;
  return 1;
}

type SolarData = Extract<ElectricData, { role: "solar" }>;
/** Modules in series until an MPPT controller can charge the battery with them on a hot day */
const solarSeries = (e: SolarData, s: ElectricSystem) => Math.max(1, Math.ceil(mpptNeedV(s) / (0.9 * e.vocV)));

/** How many of these modules come closest to the solar power of the plan */
export function solarPieces(p: ElectricProduct, s: ElectricSystem): number {
  const e = p.electric;
  if (e.role !== "solar") return 0;
  const series = solarSeries(e, s);
  return series * Math.min(10, Math.max(1, Math.round(solarWp(s) / (e.wp * series))));
}

/** Writes the values of the product into the plan; use times and module data stay as they are. */
export function applyDevice(s: ElectricSystem, p: ElectricProduct): void {
  const e = p.electric;
  s.devices = { ...s.devices, [e.role]: p.id };
  switch (e.role) {
    case "battery": {
      if (e.volts > s.systemVoltage) s.systemVoltage = e.volts;
      const { count } = s.battery;
      s.battery = { chemistry: e.chemistry, ah: e.ah, count, ...(e.maxDischargeA ? { maxDischargeA: e.maxDischargeA } : {}), ...(e.maxChargeA ? { maxChargeA: e.maxChargeA } : {}) };
      break;
    }
    case "inverter":
      // The charger of the combined unit leaves with it
      if (s.inverter?.combi && e.chargerA === undefined && s.shore) s.shore.chargerA = DEFAULT_SHORE.chargerA;
      s.inverter = { ...(s.inverter ?? DEFAULT_INVERTER), watts: e.watts, idleW: e.idleW, combi: e.chargerA !== undefined };
      if (e.chargerA !== undefined) s.shore = { ...(s.shore ?? DEFAULT_SHORE), chargerA: e.chargerA };
      break;
    case "solar": {
      // Other modules: about the same power as before
      const pieces = solarPieces(p, s);
      const series = solarSeries(e, s);
      s.solar = { ...(s.solar ?? DEFAULT_SOLAR), moduleWp: e.wp, vocV: e.vocV, iscA: e.iscA, series, parallel: pieces / series };
      break;
    }
    case "mppt":
      s.solar = { ...(s.solar ?? DEFAULT_SOLAR), mpptMaxV: e.maxV, mpptMaxA: e.maxA };
      break;
    case "booster":
      s.booster = { ...(s.booster ?? DEFAULT_BOOSTER), amps: e.amps };
      break;
    case "charger":
      s.shore = { ...(s.shore ?? DEFAULT_SHORE), chargerA: e.amps };
      break;
  }
}

/** The plan has exactly the values of this product. */
export function matchesPlan(p: ElectricProduct, s: ElectricSystem): boolean {
  const e = p.electric;
  if (!fitsVoltage(p, s)) return false;
  switch (e.role) {
    case "battery":
      return s.battery.chemistry === e.chemistry && s.battery.ah === e.ah && s.battery.maxDischargeA === e.maxDischargeA && s.battery.maxChargeA === e.maxChargeA;
    case "inverter":
      return !!s.inverter && s.inverter.watts === e.watts && s.inverter.idleW === e.idleW && s.inverter.combi === (e.chargerA !== undefined) && (e.chargerA === undefined || s.shore?.chargerA === e.chargerA);
    case "solar":
      return s.solar?.moduleWp === e.wp && s.solar.vocV === e.vocV && s.solar.iscA === e.iscA;
    case "mppt":
      return s.solar?.mpptMaxV === e.maxV && s.solar.mpptMaxA === e.maxA;
    case "booster":
      return s.booster?.amps === e.amps;
    case "charger":
      return !s.inverter?.combi && s.shore?.chargerA === e.amps;
  }
}

export function chosenDevice(role: DeviceRole, s: ElectricSystem): ElectricProduct | undefined {
  const fits = productsForRole(role, s).filter((p) => matchesPlan(p, s));
  return fits.find((p) => p.id === s.devices?.[role]) ?? fits[0];
}

/** Smallest product that is at least as strong as the plan; undefined when the library has none. */
export function suggestDevice(role: DeviceRole, s: ElectricSystem): ElectricProduct | undefined {
  return productsForRole(role, s).find((p) => {
    const e = p.electric;
    switch (e.role) {
      case "battery":
        return e.chemistry === s.battery.chemistry && e.ah >= s.battery.ah;
      case "inverter":
        return !!s.inverter && (e.chargerA !== undefined) === s.inverter.combi && e.watts >= s.inverter.watts;
      case "solar":
        return !!s.solar && solarPieces(p, s) * e.wp >= solarWp(s) * 0.8;
      case "mppt":
        return !!s.solar && e.maxV >= s.solar.mpptMaxV && e.maxA >= s.solar.mpptMaxA;
      case "booster":
        return !!s.booster && e.amps >= s.booster.amps;
      case "charger":
        return !!s.shore && e.amps >= s.shore.chargerA;
    }
  });
}

export interface PlacedDevice {
  product: ElectricProduct;
  nodeIds: string[];
}

/** Electric devices in the van by role; parts that only exist by day are skipped, like in the cost planner. */
export function placedDevices(project: Project): Record<DeviceRole, PlacedDevice[]> {
  const out: Record<DeviceRole, PlacedDevice[]> = { battery: [], inverter: [], solar: [], mppt: [], booster: [], charger: [] };
  for (const n of project.nodes) {
    if (n.type !== "part" || n.modeOnly === "day") continue;
    const product = findProduct(n.productId);
    if (!isElectric(product)) continue;
    const list = out[product.electric.role];
    const cur = list.find((x) => x.product.id === product.id);
    if (cur) cur.nodeIds.push(n.id);
    else list.push({ product, nodeIds: [n.id] });
  }
  return out;
}

export interface DeviceRow {
  role: DeviceRole;
  /** Library product whose values the plan has; undefined = own values */
  chosen?: ElectricProduct;
  placed: PlacedDevice[];
  /** Pieces the plan needs (batteries: parallel × series) */
  needed: number;
  /** unplaced: nothing in the van · differs: other device or other number · extra: in the van, but not in the plan */
  status: "ok" | "unplaced" | "differs" | "extra";
}

/** Compares plan and van, one row per device of the plan plus one for every surplus role in the van. */
export function deviceRows(project: Project, s: ElectricSystem): DeviceRow[] {
  const placed = placedDevices(project);
  const needed = neededRoles(s);
  return ROLES.filter((r) => needed.includes(r) || placed[r].length > 0).map((role) => {
    const list = placed[role];
    if (!needed.includes(role)) return { role, placed: list, needed: 0, status: "extra" };
    const chosen = chosenDevice(role, s);
    const pieces = chosen ? piecesNeeded(chosen, s) : 1;
    const same = !!chosen && list.length === 1 && list[0]!.product.id === chosen.id && list[0]!.nodeIds.length === pieces;
    return { role, ...(chosen ? { chosen } : {}), placed: list, needed: pieces, status: list.length === 0 ? "unplaced" : same ? "ok" : "differs" };
  });
}

/** Takes the devices in the van over into the plan (several kinds in one role: the most frequent one counts). */
export function adoptPlaced(s: ElectricSystem, list: PlacedDevice[]): void {
  const main = [...list].sort((a, b) => b.nodeIds.length - a.nodeIds.length)[0];
  if (!main) return;
  applyDevice(s, main.product);
  if (main.product.electric.role === "battery") s.battery.count = Math.min(16, Math.max(1, Math.floor(main.nodeIds.length / inSeries(main.product, s))));
  if (main.product.electric.role === "solar" && s.solar) {
    const n = main.nodeIds.length;
    if (n % s.solar.series !== 0) s.solar.series = 1;
    s.solar.parallel = Math.min(10, n / s.solar.series);
  }
  // A separate charger in the van only makes sense without a combined unit
  if (main.product.electric.role === "charger" && s.inverter) s.inverter.combi = false;
}

/** Chosen products by role, for the parts list */
export function chosenDevices(s: ElectricSystem): Partial<Record<DeviceRole, { label: string; pieces: number }>> {
  const out: Partial<Record<DeviceRole, { label: string; pieces: number }>> = {};
  for (const role of neededRoles(s)) {
    const p = chosenDevice(role, s);
    if (p) out[role] = { label: `${ROLE_LABEL[role]}: ${productLabel(p)}`, pieces: piecesNeeded(p, s) };
  }
  return out;
}

export interface DeviceTotals {
  kg: number;
  eur: number;
  /** Devices without a known price */
  unpriced: number;
}

/** Weight and guide price of the devices standing in the van */
export function placedTotals(rows: DeviceRow[]): DeviceTotals {
  const t: DeviceTotals = { kg: 0, eur: 0, unpriced: 0 };
  for (const { product, nodeIds } of rows.flatMap((r) => r.placed)) {
    t.kg += product.weightKg * nodeIds.length;
    if (product.priceEur) t.eur += product.priceEur * nodeIds.length;
    else t.unpriced += nodeIds.length;
  }
  return t;
}
