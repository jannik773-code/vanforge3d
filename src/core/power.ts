import type { PowerConsumer, PowerSettings, Project } from "./model";
import { findProduct } from "./products";
import { numberLocale, tr } from "./i18n";

/**
 * Stromplaner: Tagesbedarf, Autarkie und Leitungsdimensionierung.
 *
 * Querschnitt nach Spannungsfall: A = 2 · L · I / (κ · ΔU), κ = 56 m/(Ω·mm²) (Kupfer, 20 °C), ΔU = 3 % von 12 V.
 * Danach Strombelastbarkeit (einzeln verlegte Fahrzeugleitung, Richtwerte) und Sicherung: kleinste Normsicherung
 * ≥ 1,25 × Betriebsstrom, die die Leitung noch schützt (Sicherung ≤ Belastbarkeit). Alle Werte sind Richtwerte –
 * die Installation gehört geprüft (VDE 0100-721 bzw. Herstellerangaben).
 */

export const KAPPA_CU = 56;
export const DROP_PCT = 3;
export const CABLE_SIZES = [0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50] as const;
/** Belastbarkeit in A (Richtwerte für einzeln verlegte Fahrzeugleitungen bei bis zu 50 °C Umgebung) */
export const CABLE_AMPACITY: Record<number, number> = { 0.75: 8, 1: 11, 1.5: 15, 2.5: 22, 4: 30, 6: 38, 10: 55, 16: 75, 25: 100, 35: 125, 50: 160 };
export const FUSES = [1, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150] as const;
export const INVERTER_EFF = 0.88;

export const SEASONS = {
  sommer: { label: tr("Sommer (Juni–Aug.)"), sunHours: 4.5 },
  uebergang: { label: tr("Frühling/Herbst"), sunHours: 2.5 },
  winter: { label: tr("Winter (Nov.–Feb.)"), sunHours: 0.7 },
} as const;

export function defaultConsumers(): PowerConsumer[] {
  return [
    { id: "kuehlbox", label: tr("Kompressor-Kühlbox (ca. 45 W, taktet)"), watts: 45, hoursPerDay: 24, duty: 0.35, voltage: 12, cableM: 2, enabled: true },
    { id: "induktion", label: tr("Induktion 1 Zone (auf 1.000 W begrenzt)"), watts: 1000, hoursPerDay: 0.5, duty: 1, voltage: 230, cableM: 0, enabled: true },
    { id: "licht", label: tr("LED-Bänder + Leselampen"), watts: 12, hoursPerDay: 4, duty: 1, voltage: 12, cableM: 4, enabled: true },
    { id: "luefter", label: tr("Dachhaube Lüfter (max. 20 W)"), watts: 15, hoursPerDay: 6, duty: 1, voltage: 12, cableM: 3, enabled: true },
    { id: "pumpe", label: tr("Wasserpumpe 12 V"), watts: 40, hoursPerDay: 0.1, duty: 1, voltage: 12, cableM: 2, enabled: true },
    { id: "usb", label: tr("Handys/Laptop laden (USB-C PD)"), watts: 45, hoursPerDay: 2, duty: 1, voltage: 12, cableM: 2, enabled: true },
    { id: "wasserkocher", label: tr("Wasserkocher 800 W"), watts: 800, hoursPerDay: 0.1, duty: 1, voltage: 230, cableM: 0, enabled: false },
  ];
}

export interface ResolvedPowerSettings {
  batteryWh: number;
  inverterW: number;
  usablePct: number;
  solarW: number;
  sunHours: number;
  driveWhPerDay: number;
  dc12MaxA: number;
  consumers: PowerConsumer[];
  /** Herkunft der Batteriedaten */
  batterySource: string;
}

/** Standardwerte; Batterie/Wechselrichter aus der im Projekt eingebauten Powerstation, falls vorhanden. */
export function resolvePower(project: Project): ResolvedPowerSettings {
  const ps: PowerSettings = project.planning?.power ?? {};
  const station = project.nodes.find((n) => n.type === "part" && findProduct(n.productId)?.kind === "power");
  const pr = station && station.type === "part" ? findProduct(station.productId) : undefined;
  const fromProduct = pr ? parseStation(pr.spec) : null;
  return {
    batteryWh: ps.batteryWh ?? fromProduct?.wh ?? 1024,
    inverterW: ps.inverterW ?? fromProduct?.w ?? 1200,
    usablePct: ps.usablePct ?? 90,
    solarW: ps.solarW ?? 200,
    sunHours: ps.sunHours ?? SEASONS.uebergang.sunHours,
    driveWhPerDay: ps.driveWhPerDay ?? 0,
    dc12MaxA: ps.dc12MaxA ?? 10,
    consumers: ps.consumers ?? defaultConsumers(),
    batterySource: ps.batteryWh != null ? tr("eigene Angabe") : pr ? tr("{0} {1} (aus dem Ausbau)", tr(pr.manufacturer), tr(pr.model)) : tr("Standardwert 1.024 Wh / 1.200 W"),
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

export interface CableResult {
  id: string;
  label: string;
  currentA: number;
  lengthM: number;
  /** rechnerisch nötiger Querschnitt nach Spannungsfall */
  minAreaMm2: number;
  areaMm2: number;
  fuseA: number;
  dropPct: number;
  note?: string;
}

export function sizeCable(id: string, label: string, currentA: number, lengthM: number, voltage = 12, dropPct = DROP_PCT): CableResult {
  const du = (voltage * dropPct) / 100;
  const minArea = lengthM > 0 ? (2 * lengthM * currentA) / (KAPPA_CU * du) : 0;
  let idx = CABLE_SIZES.findIndex((a) => a >= minArea && CABLE_AMPACITY[a]! >= currentA * 1.25);
  if (idx < 0) idx = CABLE_SIZES.length - 1;
  let area: number = CABLE_SIZES[idx]!;
  let fuse: number = FUSES.find((f) => f >= currentA * 1.25) ?? FUSES[FUSES.length - 1]!;
  // Sicherung muss die Leitung schützen
  while (fuse > CABLE_AMPACITY[area]! && idx < CABLE_SIZES.length - 1) {
    idx += 1;
    area = CABLE_SIZES[idx]!;
  }
  if (currentA === 0) fuse = 0;
  const dropReal = lengthM > 0 ? ((2 * lengthM * currentA) / (KAPPA_CU * area) / voltage) * 100 : 0;
  return { id, label, currentA, lengthM, minAreaMm2: minArea, areaMm2: area, fuseA: fuse, dropPct: dropReal };
}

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
  /** Tage bis leer; Infinity = Solar/Fahrt decken den Bedarf */
  autonomyDays: number;
  /** ohne Nachladen */
  autonomyDaysNoCharge: number;
  peak230W: number;
  total12A: number;
  cables: CableResult[];
  issues: { level: PowerIssueLevel; text: string }[];
}

export function computePower(project: Project): PowerResult {
  const s = resolvePower(project);
  const on = s.consumers.filter((c) => c.enabled);
  const daily12Wh = on.filter((c) => c.voltage === 12).reduce((t, c) => t + consumerWhPerDay(c), 0);
  const daily230Wh = on.filter((c) => c.voltage === 230).reduce((t, c) => t + consumerWhPerDay(c), 0);
  const dailyWh = daily12Wh + daily230Wh;
  const usableWh = (s.batteryWh * s.usablePct) / 100;
  // 75 % Systemwirkungsgrad Solar (Temperatur, Laderegler, Ausrichtung flach)
  const solarWhPerDay = s.solarW * s.sunHours * 0.75;
  const gainWhPerDay = solarWhPerDay + s.driveWhPerDay;
  const netWhPerDay = dailyWh - gainWhPerDay;
  const autonomyDays = netWhPerDay <= 0 ? Infinity : usableWh / netWhPerDay;
  const autonomyDaysNoCharge = dailyWh > 0 ? usableWh / dailyWh : Infinity;
  const ac = on.filter((c) => c.voltage === 230);
  const peak230W = ac.reduce((t, c) => t + c.watts, 0);
  const dc = on.filter((c) => c.voltage === 12);
  const total12A = dc.reduce((t, c) => t + c.watts / 12, 0);

  const cables: CableResult[] = dc.map((c) => sizeCable(c.id, c.label, c.watts / 12, c.cableM));
  if (dc.length) cables.unshift({ ...sizeCable("haupt", tr("Zuleitung Powerstation → 12-V-Sicherungsverteiler"), total12A, 1), note: tr("Am Verteiler jeden Abgang einzeln absichern.") });
  if (s.solarW > 0) {
    // Modul-MPP ca. 18–20 V bei 12-V-Modulen; Zuleitung Dach → Powerstation ca. 5 m
    const ia = s.solarW / 18;
    cables.push({ ...sizeCable("solar", tr("Solarleitung Dach → Powerstation ({0} W, ca. 18 V)", s.solarW), ia, 5, 18), note: tr("Solarleitung (H1Z2Z2-K, UV-beständig); Sicherung bzw. Trenner nach Herstellerangabe.") });
  }

  const issues: PowerResult["issues"] = [];
  for (const c of ac) if (c.watts > s.inverterW) issues.push({ level: "err", text: tr("„{0}“ braucht {1} W – der Wechselrichter liefert nur {2} W.", tr(c.label), c.watts, s.inverterW) });
  if (peak230W > s.inverterW && ac.every((c) => c.watts <= s.inverterW)) issues.push({ level: "warn", text: tr("Alle 230-V-Geräte zusammen {0} W > {1} W: nicht gleichzeitig betreiben.", peak230W, s.inverterW) });
  if (total12A > s.dc12MaxA) issues.push({ level: "warn", text: tr("Alle 12-V-Verbraucher zusammen {0} A > {1} A am 12-V-Ausgang der Powerstation. Nicht alle gleichzeitig betreiben oder Verteiler direkt an den Akku (falls möglich).", fmt(total12A), fmt(s.dc12MaxA)) });
  if (autonomyDaysNoCharge < 1) issues.push({ level: "err", text: tr("Ohne Nachladen ist der Akku nach {0} Stunden leer.", fmt(autonomyDaysNoCharge * 24)) });
  else if (autonomyDays < 2) issues.push({ level: "warn", text: tr("Autarkie nur {0} Tage – mehr Solar, Laden während der Fahrt oder Landstrom einplanen.", fmt(autonomyDays)) });
  if (!issues.length) issues.push({ level: "ok", text: tr("Keine Überlastung erkannt.") });
  return { settings: s, dailyWh, daily12Wh, daily230Wh, usableWh, solarWhPerDay, gainWhPerDay, netWhPerDay, autonomyDays, autonomyDaysNoCharge, peak230W, total12A, cables, issues };
}

const fmt = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1 });
