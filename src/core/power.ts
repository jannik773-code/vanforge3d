import type { ConsumerTime, ElectricSystem, PowerConsumer, PowerSettings, Project, SchematicLayout } from "./model";
import { batteryWh, chargeVoltage, CHEMISTRY, computeElectrics, defaultSystem, INVERTER_EFF, nominalVoltage, solarWp, type ElectricsResult } from "./electrics";
import { findProduct } from "./products";
import { sizeCable, type CableResult } from "./wiring";
import { numberLocale, tr } from "./i18n";

export { sizeCable, type CableResult } from "./wiring";
export { INVERTER_EFF } from "./electrics";

/**
 * Power planner: daily demand, charging sources, hour-by-hour battery level and, for a portable power station, the
 * cables of the small 12 V side. A fixed installation (`planning.power.kind === "fixed"`) takes its battery, inverter,
 * chargers and circuits from core/electrics.ts. All values are guide values.
 */

/** Losses of a flat module: heat, controller, dirt, angle */
export const SOLAR_EFF = 0.75;

export const SEASONS = {
  sommer: { label: tr("Sommer (Juni–Aug.)"), sunHours: 4.5 },
  uebergang: { label: tr("Frühling/Herbst"), sunHours: 2.5 },
  winter: { label: tr("Winter (Nov.–Feb.)"), sunHours: 0.7 },
} as const;
export type SeasonId = keyof typeof SEASONS;

export function defaultConsumers(): PowerConsumer[] {
  return [
    { id: "kuehlbox", label: tr("Kompressor-Kühlbox (ca. 45 W, taktet)"), watts: 45, hoursPerDay: 24, duty: 0.35, voltage: 12, cableM: 2, enabled: true, time: "always" },
    { id: "induktion", label: tr("Induktion 1 Zone (auf 1.000 W begrenzt)"), watts: 1000, hoursPerDay: 0.5, duty: 1, voltage: 230, cableM: 0, enabled: true, time: "meals" },
    { id: "licht", label: tr("LED-Bänder + Leselampen"), watts: 12, hoursPerDay: 4, duty: 1, voltage: 12, cableM: 4, enabled: true, time: "evening" },
    { id: "luefter", label: tr("Dachhaube Lüfter (max. 20 W)"), watts: 15, hoursPerDay: 6, duty: 1, voltage: 12, cableM: 3, enabled: true, time: "night" },
    { id: "pumpe", label: tr("Wasserpumpe 12 V"), watts: 40, hoursPerDay: 0.1, duty: 1, voltage: 12, cableM: 2, enabled: true, time: "meals" },
    { id: "usb", label: tr("Handys/Laptop laden (USB-C PD)"), watts: 45, hoursPerDay: 2, duty: 1, voltage: 12, cableM: 2, enabled: true, time: "evening" },
    { id: "wasserkocher", label: tr("Wasserkocher 800 W"), watts: 800, hoursPerDay: 0.1, duty: 1, voltage: 230, cableM: 0, enabled: false, time: "meals" },
  ];
}

/** Common appliances to add with one click. Typical values; the label of the device counts. */
export const CONSUMER_TEMPLATES: Omit<PowerConsumer, "id" | "enabled">[] = [
  { label: tr("Kompressor-Kühlschrank 80–100 l"), watts: 55, hoursPerDay: 24, duty: 0.4, voltage: 12, cableM: 3, time: "always" },
  { label: tr("Diesel-Standheizung (Gebläse, im Betrieb)"), watts: 25, hoursPerDay: 8, duty: 1, voltage: 12, cableM: 3, time: "night" },
  { label: tr("Laptop 65 W (USB-C)"), watts: 65, hoursPerDay: 4, duty: 0.7, voltage: 12, cableM: 3, time: "day" },
  { label: tr("Router/LTE-Antenne"), watts: 10, hoursPerDay: 24, duty: 1, voltage: 12, cableM: 3, time: "always" },
  { label: tr("Satelliten-Internet (Mini-Antenne)"), watts: 35, hoursPerDay: 6, duty: 1, voltage: 12, cableM: 4, time: "day" },
  { label: tr("Fernseher 12 V"), watts: 30, hoursPerDay: 2, duty: 1, voltage: 12, cableM: 3, time: "evening" },
  { label: tr("CPAP-Gerät (ohne Befeuchter)"), watts: 30, hoursPerDay: 8, duty: 1, voltage: 12, cableM: 3, time: "night" },
  { label: tr("Kaffeemaschine"), watts: 1400, hoursPerDay: 0.15, duty: 1, voltage: 230, cableM: 0, time: "meals" },
  { label: tr("Föhn"), watts: 1200, hoursPerDay: 0.1, duty: 1, voltage: 230, cableM: 0, time: "day" },
  { label: tr("E-Bike-Ladegerät"), watts: 150, hoursPerDay: 4, duty: 1, voltage: 230, cableM: 0, time: "day" },
  { label: tr("Warmwasserboiler 230 V"), watts: 600, hoursPerDay: 0.6, duty: 1, voltage: 230, cableM: 0, time: "evening" },
];

export const TIME_LABEL: Record<ConsumerTime, string> = {
  always: tr("rund um die Uhr"),
  day: tr("tagsüber"),
  evening: tr("abends"),
  night: tr("nachts"),
  meals: tr("zu den Mahlzeiten"),
};

const TIME_HOURS: Record<ConsumerTime, number[]> = {
  always: Array.from({ length: 24 }, (_, h) => h),
  day: [9, 10, 11, 12, 13, 14, 15, 16, 17],
  evening: [18, 19, 20, 21, 22],
  night: [22, 23, 0, 1, 2, 3, 4, 5, 6],
  meals: [7, 12, 18, 19],
};

export function consumerTime(c: PowerConsumer): ConsumerTime {
  return c.time ?? (c.hoursPerDay >= 12 ? "always" : "evening");
}

export interface ResolvedPowerSettings {
  kind: "station" | "fixed";
  /** Only for a fixed installation */
  system?: ElectricSystem;
  batteryWh: number;
  inverterW: number;
  usablePct: number;
  solarW: number;
  sunHours: number;
  shadePct: number;
  /** Energy from charging while driving, per day */
  driveWhPerDay: number;
  driveHours: number;
  shoreW: number;
  shoreHours: number;
  /** The solar controller cannot deliver more than this */
  solarMaxW: number;
  /** Own consumption of the inverter per day */
  inverterIdleWh: number;
  chargeEff: number;
  targetDays: number;
  dc12MaxA: number;
  consumers: PowerConsumer[];
  /** Moved symbols of the circuit diagram for this kind of system */
  layout: SchematicLayout;
  /** Where the battery data comes from */
  batterySource: string;
}

/** Fills in the defaults; battery and inverter come from the fixed system or from a power station in the project. */
export function resolvePower(project: Project): ResolvedPowerSettings {
  const ps: PowerSettings = project.planning?.power ?? {};
  const common = {
    sunHours: ps.sunHours ?? SEASONS.uebergang.sunHours,
    shadePct: ps.shadePct ?? 0,
    targetDays: ps.targetDays ?? 2,
    consumers: ps.consumers ?? defaultConsumers(),
    layout: ps.layout?.[ps.kind ?? "station"] ?? {},
  };
  if (ps.kind === "fixed") {
    const s = ps.system ?? defaultSystem();
    const chem = CHEMISTRY[s.battery.chemistry];
    const v = chargeVoltage(s);
    return {
      ...common,
      kind: "fixed",
      system: s,
      batteryWh: batteryWh(s),
      inverterW: s.inverter?.watts ?? 0,
      usablePct: ps.usablePct ?? chem.usablePct,
      solarW: solarWp(s),
      solarMaxW: s.solar ? s.solar.mpptMaxA * v : 0,
      driveWhPerDay: s.booster ? s.booster.amps * v * s.booster.hoursPerDay * chem.chargeEff : 0,
      driveHours: s.booster?.hoursPerDay ?? 0,
      shoreW: s.shore ? s.shore.chargerA * v : 0,
      shoreHours: s.shore?.hoursPerDay ?? 0,
      inverterIdleWh: s.inverter ? s.inverter.idleW * s.inverter.hoursOn : 0,
      chargeEff: chem.chargeEff,
      dc12MaxA: Infinity,
      batterySource: tr("Feste Batterie: {0} × {1} Ah {2}, {3} V", s.battery.count, fmt(s.battery.ah), chem.label, fmt(nominalVoltage(s))),
    };
  }
  const station = project.nodes.find((n) => n.type === "part" && findProduct(n.productId)?.kind === "power");
  const pr = station && station.type === "part" ? findProduct(station.productId) : undefined;
  const fromProduct = pr ? parseStation(pr.spec) : null;
  return {
    ...common,
    kind: "station",
    batteryWh: ps.batteryWh ?? fromProduct?.wh ?? 1024,
    inverterW: ps.inverterW ?? fromProduct?.w ?? 1200,
    usablePct: ps.usablePct ?? 90,
    solarW: ps.solarW ?? 200,
    solarMaxW: Infinity,
    driveWhPerDay: ps.driveWhPerDay ?? 0,
    driveHours: ps.driveWhPerDay ? 2 : 0,
    shoreW: 0,
    shoreHours: 0,
    inverterIdleWh: 0,
    chargeEff: 1,
    dc12MaxA: ps.dc12MaxA ?? 10,
    batterySource: ps.batteryWh != null ? tr("eigene Angabe") : pr ? tr("{0} (aus dem Ausbau)", `${tr(pr.manufacturer)} ${tr(pr.model)}`.trim()) : tr("Standardwert 1.024 Wh / 1.200 W"),
  };
}

/** "1.024 Wh LiFePO₄, 1.200 W" → { wh: 1024, w: 1200 } */
export function parseStation(spec: string): { wh: number; w: number } | null {
  const wh = /([\d.]+)\s*Wh/.exec(spec);
  const w = /([\d.]+)\s*W(?!h)/.exec(spec.replace(/([\d.]+)\s*Wh/, ""));
  if (!wh || !w) return null;
  return { wh: Number(wh[1]!.replace(/\./g, "")), w: Number(w[1]!.replace(/\./g, "")) };
}

export function consumerWhPerDay(c: PowerConsumer): number {
  const wh = c.watts * c.hoursPerDay * c.duty;
  return c.voltage === 230 ? wh / INVERTER_EFF : wh;
}

/* ---------- charging ---------- */

export const solarWhPerDay = (s: ResolvedPowerSettings, sunHours = s.sunHours) => s.solarW * sunHours * SOLAR_EFF * (1 - s.shadePct / 100) * s.chargeEff;

export interface ChargeSource {
  id: "solar" | "drive" | "shore";
  label: string;
  whPerDay: number;
  /** Hours (sun, driving, plugged in) from empty to full; null = this source does not charge */
  hoursToFull: number | null;
}

function chargeSources(s: ResolvedPowerSettings, usableWh: number): ChargeSource[] {
  const out: ChargeSource[] = [];
  const add = (id: ChargeSource["id"], label: string, wh: number, w: number) => out.push({ id, label, whPerDay: wh, hoursToFull: w > 0 ? usableWh / w : null });
  if (s.solarW > 0) add("solar", tr("Solar"), solarWhPerDay(s), Math.min(s.solarW * SOLAR_EFF * (1 - s.shadePct / 100), s.solarMaxW) * s.chargeEff);
  if (s.driveWhPerDay > 0) add("drive", tr("Fahrt"), s.driveWhPerDay, s.driveWhPerDay / Math.max(0.1, s.driveHours));
  if (s.shoreW > 0) add("shore", tr("Landstrom"), s.shoreW * s.shoreHours * s.chargeEff, s.shoreW * s.chargeEff);
  return out;
}

/* ---------- battery level over time ---------- */

export const SIM_START_HOUR = 8;

export interface BatteryPoint {
  /** Hours since the start (day 1, 08:00) */
  h: number;
  /** Charge as a share of the usable capacity, 0–1 */
  soc: number;
  demandWh: number;
  gainWh: number;
}

export interface BatteryCurve {
  points: BatteryPoint[];
  /** Hour in which the battery first runs empty; null = lasts the whole time */
  emptyAtH: number | null;
  /** Energy per day the full battery could not take */
  wastedWhPerDay: number;
}

/** Day length follows the season roughly: 8 h in winter, 16 h in summer. */
const dayLength = (sunHours: number) => Math.min(16, Math.max(8, 8 + ((sunHours - 0.7) / 3.8) * 8));

/** Hours of a charging session as fractions per clock hour, starting at `from` */
function session(hours: number, from: number): number[] {
  const out = new Array<number>(24).fill(0);
  for (let i = 0; i < Math.min(24, hours); i++) out[(from + i) % 24] = Math.min(1, hours - i);
  return out;
}

/** Steps through the days hour by hour, starting with a full battery in the morning. */
export function simulateBattery(s: ResolvedPowerSettings, days = 7, sunHours = s.sunHours): BatteryCurve {
  const usable = (s.batteryWh * s.usablePct) / 100;
  const demand = new Array<number>(24).fill(s.inverterIdleWh / 24);
  for (const c of s.consumers) {
    if (!c.enabled) continue;
    const slots = TIME_HOURS[consumerTime(c)];
    // More hours than the slot has: spread over the whole day
    const hrs = c.hoursPerDay > slots.length ? TIME_HOURS.always : slots;
    for (const h of hrs) demand[h]! += consumerWhPerDay(c) / hrs.length;
  }
  const len = dayLength(sunHours);
  const shape = Array.from({ length: 24 }, (_, h) => {
    const x = (h + 0.5 - (13 - len / 2)) / len;
    return x > 0 && x < 1 ? Math.sin(Math.PI * x) ** 1.5 : 0;
  });
  const sum = shape.reduce((a, b) => a + b, 0);
  const solarDay = solarWhPerDay(s, sunHours);
  const drive = session(s.driveHours, 10);
  const shore = session(s.shoreHours, 18);
  const driveW = s.driveHours > 0 ? s.driveWhPerDay / s.driveHours : 0;

  let wh = usable;
  let emptyAtH: number | null = null;
  let wasted = 0;
  const points: BatteryPoint[] = [{ h: 0, soc: usable > 0 ? 1 : 0, demandWh: 0, gainWh: 0 }];
  for (let i = 0; i < days * 24; i++) {
    const h = (SIM_START_HOUR + i) % 24;
    const gainWh = Math.min((solarDay * shape[h]!) / sum, s.solarMaxW * s.chargeEff) + driveW * drive[h]! + s.shoreW * s.chargeEff * shore[h]!;
    wh += gainWh - demand[h]!;
    if (wh < -1e-6 && emptyAtH === null) emptyAtH = i;
    if (wh > usable) wasted += wh - usable;
    wh = Math.min(usable, Math.max(0, wh));
    points.push({ h: i + 1, soc: usable > 0 ? wh / usable : 0, demandWh: demand[h]!, gainWh });
  }
  return { points, emptyAtH, wastedWhPerDay: days > 0 ? wasted / days : 0 };
}

const LONG_RUN_DAYS = 14;

/** Days until empty; Infinity = the charging sources cover the demand, nights included. */
export function autonomy(s: ResolvedPowerSettings, netWhPerDay: number, sunHours = s.sunHours): number {
  const sim = simulateBattery(s, LONG_RUN_DAYS, sunHours);
  if (sim.emptyAtH !== null) return sim.emptyAtH / 24;
  if (netWhPerDay <= 1e-6) return Infinity;
  return Math.max(LONG_RUN_DAYS, (s.batteryWh * s.usablePct) / 100 / netWhPerDay);
}

/* ---------- result ---------- */

export type PowerIssueLevel = "ok" | "warn" | "err";

export interface PowerResult {
  settings: ResolvedPowerSettings;
  dailyWh: number;
  daily12Wh: number;
  daily230Wh: number;
  usableWh: number;
  solarWhPerDay: number;
  gainWhPerDay: number;
  netWhPerDay: number;
  /** Days until empty; Infinity = charging covers the demand */
  autonomyDays: number;
  autonomyDaysNoCharge: number;
  sources: ChargeSource[];
  seasons: { id: SeasonId; solarWhPerDay: number; autonomyDays: number }[];
  recommend: {
    /** Battery that lasts `targetDays` without any charging */
    batteryWh: number;
    /** Solar power that covers the demand in the chosen season after the other sources; null = no sun entered */
    solarW: number | null;
  };
  peak230W: number;
  total12A: number;
  cables: CableResult[];
  /** Only for a fixed installation */
  electrics?: ElectricsResult;
  issues: { level: PowerIssueLevel; text: string }[];
}

/** Cables of the small 12 V side behind a portable power station */
function stationCables(s: ResolvedPowerSettings, dc: PowerConsumer[], total12A: number): CableResult[] {
  const cables: CableResult[] = dc.map((c) => sizeCable(c.id, c.label, c.watts / 12, c.cableM));
  if (dc.length) cables.unshift({ ...sizeCable("haupt", tr("Zuleitung Powerstation → 12-V-Sicherungsverteiler"), total12A, 1), note: tr("Am Verteiler jeden Abgang einzeln absichern.") });
  if (s.solarW > 0) {
    // 12 V class modules deliver about 18–20 V at maximum power; roof → power station about 5 m
    cables.push({ ...sizeCable("solar", tr("Solarleitung Dach → Powerstation ({0} W, ca. 18 V)", s.solarW), s.solarW / 18, 5, 18), note: tr("Solarleitung (H1Z2Z2-K, UV-beständig); Sicherung bzw. Trenner nach Herstellerangabe.") });
  }
  return cables;
}

export function computePower(project: Project): PowerResult {
  const s = resolvePower(project);
  const on = s.consumers.filter((c) => c.enabled);
  const ac = on.filter((c) => c.voltage === 230);
  const dc = on.filter((c) => c.voltage === 12);
  const daily12Wh = dc.reduce((t, c) => t + consumerWhPerDay(c), 0);
  const daily230Wh = ac.reduce((t, c) => t + consumerWhPerDay(c), 0) + s.inverterIdleWh;
  const dailyWh = daily12Wh + daily230Wh;
  const usableWh = (s.batteryWh * s.usablePct) / 100;
  const sources = chargeSources(s, usableWh);
  const solarWh = solarWhPerDay(s);
  const gainWhPerDay = sources.reduce((t, x) => t + x.whPerDay, 0);
  const netWhPerDay = dailyWh - gainWhPerDay;
  const autonomyDays = autonomy(s, netWhPerDay);
  const autonomyDaysNoCharge = dailyWh > 0 ? usableWh / dailyWh : Infinity;
  const peak230W = ac.reduce((t, c) => t + c.watts, 0);
  const total12A = dc.reduce((t, c) => t + c.watts / 12, 0);
  const seasons = (Object.keys(SEASONS) as SeasonId[]).map((id) => {
    const wh = solarWhPerDay(s, SEASONS[id].sunHours);
    return { id, solarWhPerDay: wh, autonomyDays: autonomy(s, dailyWh - (gainWhPerDay - solarWh + wh), SEASONS[id].sunHours) };
  });
  const perWatt = s.sunHours * SOLAR_EFF * (1 - s.shadePct / 100) * s.chargeEff;
  const recommend = {
    batteryWh: s.usablePct > 0 ? (dailyWh * s.targetDays) / (s.usablePct / 100) : 0,
    solarW: perWatt > 0 ? Math.max(0, dailyWh - (gainWhPerDay - solarWh)) / perWatt : null,
  };

  const electrics = s.system ? computeElectrics(s.system, s.consumers) : undefined;
  const cables = electrics ? electrics.circuits : stationCables(s, dc, total12A);

  const issues: PowerResult["issues"] = [];
  if (ac.length && s.inverterW <= 0) issues.push({ level: "err", text: tr("230-V-Geräte sind geplant, aber die Anlage hat keinen Wechselrichter. Wechselrichter ergänzen oder die Geräte abwählen.") });
  else {
    for (const c of ac) if (c.watts > s.inverterW) issues.push({ level: "err", text: tr("„{0}“ braucht {1} W – der Wechselrichter liefert nur {2} W.", tr(c.label), c.watts, s.inverterW) });
    if (peak230W > s.inverterW && ac.every((c) => c.watts <= s.inverterW)) issues.push({ level: "warn", text: tr("Alle 230-V-Geräte zusammen {0} W > {1} W: nicht gleichzeitig betreiben.", peak230W, s.inverterW) });
  }
  if (total12A > s.dc12MaxA) issues.push({ level: "warn", text: tr("Alle 12-V-Verbraucher zusammen {0} A > {1} A am 12-V-Ausgang der Powerstation. Nicht alle gleichzeitig betreiben oder Verteiler direkt an den Akku (falls möglich).", fmt(total12A), fmt(s.dc12MaxA)) });
  if (autonomyDaysNoCharge < 1) issues.push({ level: "err", text: tr("Ohne Nachladen ist der Akku nach {0} Stunden leer.", fmt(autonomyDaysNoCharge * 24)) });
  else if (autonomyDays < 2) issues.push({ level: "warn", text: tr("Autarkie nur {0} Tage – mehr Solar, Laden während der Fahrt oder Landstrom einplanen.", fmt(autonomyDays)) });
  if (electrics) issues.push(...electrics.issues.map((i) => ({ level: i.level, text: i.text })));
  if (!issues.length) issues.push({ level: "ok", text: tr("Keine Überlastung erkannt.") });
  return { settings: s, dailyWh, daily12Wh, daily230Wh, usableWh, solarWhPerDay: solarWh, gainWhPerDay, netWhPerDay, autonomyDays, autonomyDaysNoCharge, sources, seasons, recommend, peak230W, total12A, cables, electrics, issues };
}

const fmt = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1 });
