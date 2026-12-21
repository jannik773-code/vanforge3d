import type { BatteryChemistry, CircuitOverride, ElectricSystem, PowerConsumer } from "./model";
import type { ElectricData } from "./electricProducts";
import { numberLocale, tr } from "./i18n";
import { fuseType, sizeCircuit, type CableResult, type CircuitInput, type FuseType } from "./wiring";

/**
 * Fixed electrical installation: battery bank, inverter, solar, DC-DC charger and shore power. From a few inputs it
 * derives every circuit (current, cross-section, fuse, voltage drop), checks the devices against each other and lists
 * the parts to buy. The circuit diagram (core/schematic.ts) draws the same circuits.
 *
 * Rules and their sources (looked up December 2026):
 * - fuse at the source of every branch, battery main fuse next to the positive terminal; a lithium battery needs a main
 *   fuse with a high breaking capacity; inverters above 3 kVA belong on 24 V; RCD after the inverter; metal body bonded:
 *   Victron "Wiring Unlimited" (DC wiring; ground, earth and electrical safety)
 * - DC-DC charger 12/12-30 with 60 A at the starter battery: Victron Orion-Tr Smart manual, installation
 * - shore power: H07RN-F 3G2.5, 25 m at most (VDE 0100-721, quoted by promobil.de)
 */

export const INVERTER_EFF = 0.88;
/** Efficiency assumed for DC-DC chargers and 24→12 V converters (sizes their input current) */
export const DCDC_EFF = 0.87;
/** Open-circuit voltage of a module at about −20 °C compared with the label (25 °C): −0.3 %/K */
export const VOC_COLD = 1.14;
/** Voltage at maximum power relative to open circuit, typical for crystalline modules */
const VMP_RATIO = 0.82;
const MAX_INVERTER_12V = 3000;

export interface ChemistryData {
  label: string;
  /** Nominal voltage of a 12 V battery */
  nominalV: number;
  /** Voltage under load that sizes the discharge currents */
  lowV: number;
  usablePct: number;
  /** Share of the charged energy that comes out again */
  chargeEff: number;
  /** Guide values relative to the capacity (A per Ah) */
  dischargeC: number;
  chargeC: number;
}

export const CHEMISTRY: Record<BatteryChemistry, ChemistryData> = {
  lifepo4: { label: tr("LiFePO₄ (Lithium)"), nominalV: 12.8, lowV: 12, usablePct: 90, chargeEff: 0.95, dischargeC: 1, chargeC: 0.5 },
  agm: { label: tr("AGM (Blei)"), nominalV: 12, lowV: 11, usablePct: 50, chargeEff: 0.85, dischargeC: 0.5, chargeC: 0.2 },
  gel: { label: tr("Gel (Blei)"), nominalV: 12, lowV: 11, usablePct: 50, chargeEff: 0.85, dischargeC: 0.3, chargeC: 0.2 },
};

export const DEFAULT_INVERTER: NonNullable<ElectricSystem["inverter"]> = { watts: 1500, combi: false, idleW: 10, hoursOn: 3 };
export const DEFAULT_SOLAR: NonNullable<ElectricSystem["solar"]> = { moduleWp: 200, vocV: 24, iscA: 10.5, series: 1, parallel: 2, mpptMaxV: 100, mpptMaxA: 30 };
export const DEFAULT_BOOSTER: NonNullable<ElectricSystem["booster"]> = { amps: 30, hoursPerDay: 1 };
export const DEFAULT_SHORE: NonNullable<ElectricSystem["shore"]> = { chargerA: 20, hoursPerDay: 0 };

export function defaultSystem(): ElectricSystem {
  return {
    systemVoltage: 12,
    battery: { chemistry: "lifepo4", ah: 200, count: 1 },
    inverter: { ...DEFAULT_INVERTER },
    solar: { ...DEFAULT_SOLAR },
    booster: { ...DEFAULT_BOOSTER },
    shore: { ...DEFAULT_SHORE },
  };
}

/** Starting points for the setup; everything stays editable afterwards. */
export const SYSTEM_TEMPLATES: { id: string; label: string; text: string; build: () => ElectricSystem }[] = [
  {
    id: "weekend",
    label: tr("Wochenende"),
    text: tr("100 Ah LiFePO₄, 200 W Solar, Ladebooster – Licht, Kühlbox, Handys"),
    build: () => ({
      systemVoltage: 12,
      battery: { chemistry: "lifepo4", ah: 100, count: 1 },
      solar: { ...DEFAULT_SOLAR, parallel: 1, mpptMaxA: 20 },
      booster: { ...DEFAULT_BOOSTER },
    }),
  },
  {
    id: "allround",
    label: tr("Allround"),
    text: tr("200 Ah LiFePO₄, 400 W Solar, Booster, Landstrom, 1.500-W-Wechselrichter"),
    build: defaultSystem,
  },
  {
    id: "offgrid",
    label: tr("Autark mit 24 V"),
    text: tr("24 V, 2 × 200 Ah LiFePO₄, 800 W Solar, 3.000-W-Kombigerät – kochen und arbeiten ohne Landstrom"),
    build: () => ({
      systemVoltage: 24,
      battery: { chemistry: "lifepo4", ah: 200, count: 2 },
      inverter: { watts: 3000, combi: true, idleW: 15, hoursOn: 24 },
      solar: { ...DEFAULT_SOLAR, series: 2, parallel: 2, mpptMaxA: 35 },
      booster: { amps: 20, hoursPerDay: 1 },
      shore: { chargerA: 50, hoursPerDay: 0 },
    }),
  },
];

export const solarWp = (s: ElectricSystem) => (s.solar ? s.solar.moduleWp * s.solar.series * s.solar.parallel : 0);
const factor = (s: ElectricSystem) => s.systemVoltage / 12;
export const nominalVoltage = (s: ElectricSystem) => CHEMISTRY[s.battery.chemistry].nominalV * factor(s);
export const batteryWh = (s: ElectricSystem) => s.battery.ah * s.battery.count * nominalVoltage(s);
/** Voltage of the bus while charging, for the power of a charger given in A */
export const chargeVoltage = (s: ElectricSystem) => 13.5 * factor(s);

/** Devices of the plan that can be chosen from the parts library */
export type DeviceRole = ElectricData["role"];

/** Voltage a module string needs at least so that an MPPT controller charges the battery */
export const mpptNeedV = (s: ElectricSystem) => 14.4 * factor(s) + 5;

export type ElectricLevel = "err" | "warn";
export interface ElectricIssue {
  level: ElectricLevel;
  text: string;
  /** Circuit or symbol the message is about */
  circuit?: string;
}

export interface ElectricsResult {
  system: ElectricSystem;
  circuits: CableResult[];
  issues: ElectricIssue[];
  /** Highest continuous currents at the battery */
  dischargeA: number;
  chargeA: number;
  maxDischargeA: number;
  maxChargeA: number;
  dc12A: number;
}

const n1 = (v: number) => v.toLocaleString(numberLocale(), { maximumFractionDigits: 1 });

/** Default one-way lengths in m; the user corrects them per circuit. */
const DEFAULT_LENGTH: Record<string, number> = { battery: 0.5, inverter: 1, converter: 1, dist: 1, pv: 5, mppt: 1.5, start: 5, booster: 1, charger: 1 };

export const consumerCircuitId = (id: string) => `c:${id}`;

export function computeElectrics(s: ElectricSystem, consumers: PowerConsumer[]): ElectricsResult {
  const chem = CHEMISTRY[s.battery.chemistry];
  const f = factor(s);
  const lowV = chem.lowV * f;
  const cond = { ambientC: s.ambientC, bundled: s.bundled };
  const issues: ElectricIssue[] = [];
  const circuits: CableResult[] = [];

  const add = (c: Omit<CircuitInput, "lengthM"> & { lengthM?: number }) => {
    const o: CircuitOverride = s.circuits?.[c.id] ?? {};
    const r = sizeCircuit({ ...cond, ...c, lengthM: o.lengthM ?? c.lengthM ?? DEFAULT_LENGTH[c.id] ?? 1, areaMm2: o.areaMm2, fuseA: o.fuseA });
    circuits.push(r);
    return r;
  };

  const dc = consumers.filter((c) => c.enabled && c.voltage === 12);
  const dc12A = dc.reduce((t, c) => t + c.watts / 12, 0);
  const inverterA = s.inverter ? s.inverter.watts / (INVERTER_EFF * lowV) : 0;
  const converterA = f > 1 ? (dc12A * 12) / (DCDC_EFF * lowV) : 0;
  const dischargeA = inverterA + (f > 1 ? converterA : dc12A);
  const chargeA = (s.solar?.mpptMaxA ?? 0) + (s.booster?.amps ?? 0) + (s.shore?.chargerA ?? 0);

  add({
    id: "battery",
    label: tr("Batterie → Plus-Sammelschiene"),
    currentA: Math.max(dischargeA, chargeA),
    voltage: 12 * f,
    dropPct: 1,
    allowParallel: true,
    note: tr("Hauptsicherung direkt am Pluspol der Batterie, danach der Hauptschalter."),
  });
  if (s.inverter)
    add({
      id: "inverter",
      label: s.inverter.combi ? tr("Sammelschiene → Wechselrichter/Ladegerät") : tr("Sammelschiene → Wechselrichter"),
      currentA: Math.max(inverterA, s.inverter.combi ? (s.shore?.chargerA ?? 0) : 0),
      voltage: 12 * f,
      dropPct: 2,
      allowParallel: true,
      note: tr("Anlaufspitzen und Sicherungsgröße laut Handbuch des Wechselrichters gehen vor."),
    });
  if (dc.length) {
    if (f > 1) add({ id: "converter", label: tr("Sammelschiene → Wandler 24 → 12 V"), currentA: converterA, voltage: 24, dropPct: 2 });
    add({
      id: "dist",
      label: f > 1 ? tr("Wandler → 12-V-Sicherungsverteiler") : tr("Sammelschiene → 12-V-Sicherungsverteiler"),
      currentA: dc12A,
      dropPct: 1,
      note: tr("Alle 12-V-Verbraucher gleichzeitig gerechnet."),
    });
    for (const c of dc) add({ id: consumerCircuitId(c.id), label: c.label, currentA: c.watts / 12, lengthM: c.cableM });
  }
  if (s.solar && solarWp(s) > 0) {
    add({
      id: "pv",
      label: tr("Solarmodule → Laderegler"),
      currentA: s.solar.iscA * s.solar.parallel,
      voltage: Math.max(1, s.solar.vocV * s.solar.series * VMP_RATIO),
      unfused: true,
      note: tr("Solarleitung H1Z2Z2-K (UV-beständig) mit Trennschalter vor dem Laderegler."),
    });
    add({ id: "mppt", label: tr("Laderegler → Sammelschiene"), currentA: s.solar.mpptMaxA, voltage: 12 * f, dropPct: 1, note: tr("Sicherung an der Sammelschiene. Erst die Batterie, dann die Module anschließen.") });
  }
  if (s.booster && s.booster.amps > 0) {
    add({
      id: "start",
      label: tr("Starterbatterie → Ladebooster"),
      currentA: (s.booster.amps * 14.2 * f) / (DCDC_EFF * 12),
      note: tr("Sicherung direkt an der Starterbatterie. Eingangsstrom ist höher als der Ladestrom."),
    });
    add({ id: "booster", label: tr("Ladebooster → Sammelschiene"), currentA: s.booster.amps, voltage: 12 * f, dropPct: 2 });
  }
  if (s.shore && !s.inverter?.combi && s.shore.chargerA > 0) add({ id: "charger", label: tr("Landstrom-Ladegerät → Sammelschiene"), currentA: s.shore.chargerA, voltage: 12 * f, dropPct: 2 });

  for (const c of circuits) {
    const name = tr(c.label);
    for (const p of c.problems) {
      if (p === "infeasible" && !c.manual)
        issues.push({ level: "err", circuit: c.id, text: tr("„{0}“: {1} A sind mit üblichen Kabeln nicht sicher lösbar. Strecke kürzen, Leistung senken oder 24 V wählen.", name, n1(c.currentA)) });
      if (p === "fuseTooBig") issues.push({ level: "err", circuit: c.id, text: tr("„{0}“: Die Sicherung {1} A schützt das Kabel nicht, {2} mm² trägt hier nur {3} A. Brandgefahr.", name, n1(c.fuseA), n1(c.areaMm2), n1(c.ampacityA)) });
      if (p === "cableTooThin") issues.push({ level: "err", circuit: c.id, text: tr("„{0}“: {1} mm² ist zu dünn für {2} A. Vorschlag: {3} mm².", name, n1(c.areaMm2), n1(c.currentA), n1(c.suggestedAreaMm2)) });
      if (p === "fuseTooSmall") issues.push({ level: "warn", circuit: c.id, text: tr("„{0}“: Die Sicherung {1} A löst im Dauerbetrieb aus. Vorschlag: {2} A.", name, n1(c.fuseA), n1(c.suggestedFuseA)) });
      if (p === "drop") issues.push({ level: "warn", circuit: c.id, text: tr("„{0}“: Spannungsfall {1} % statt höchstens {2} %. Dickeres oder kürzeres Kabel wählen.", name, n1(c.dropPct), n1(c.maxDropPct)) });
    }
  }

  const maxDischargeA = (s.battery.maxDischargeA ?? s.battery.ah * chem.dischargeC) * s.battery.count;
  const maxChargeA = (s.battery.maxChargeA ?? s.battery.ah * chem.chargeC) * s.battery.count;
  if (dischargeA > maxDischargeA)
    issues.push({ level: "err", circuit: "battery", text: tr("Alles zusammen zieht bis {0} A, die Batterie darf dauerhaft nur {1} A liefern. Größere oder zweite Batterie, kleinerer Wechselrichter oder 24 V.", n1(dischargeA), n1(maxDischargeA)) });
  if (chargeA > maxChargeA)
    issues.push({ level: "warn", circuit: "battery", text: tr("Alle Ladequellen zusammen liefern bis {0} A, die Batterie verträgt etwa {1} A. Ladestrom begrenzen oder Quellen nicht gleichzeitig nutzen.", n1(chargeA), n1(maxChargeA)) });
  if (s.battery.count > 4) issues.push({ level: "warn", circuit: "battery", text: tr("Mehr als vier Batterien parallel altern ungleich. Besser größere Batterien oder 24 V.") });
  if (s.inverter && s.systemVoltage === 12 && s.inverter.watts > MAX_INVERTER_12V)
    issues.push({ level: "warn", circuit: "inverter", text: tr("Wechselrichter über 3.000 W gehören an 24 V: halber Strom, dünnere Kabel.") });

  if (s.solar && solarWp(s) > 0) {
    const vCold = s.solar.vocV * s.solar.series * VOC_COLD;
    if (vCold > s.solar.mpptMaxV)
      issues.push({ level: "err", circuit: "pv", text: tr("Bei Frost liefern die Module bis {0} V, der Laderegler verträgt nur {1} V. Weniger Module in Reihe oder anderer Regler.", n1(vCold), n1(s.solar.mpptMaxV)) });
    const need = mpptNeedV(s);
    if (s.solar.vocV * s.solar.series * 0.9 < need)
      issues.push({ level: "warn", circuit: "pv", text: tr("Die Modulspannung reicht kaum zum Laden (MPPT-Regler brauchen etwa {0} V). Module in Reihe schalten.", n1(need)) });
    if (s.solar.parallel > 2) issues.push({ level: "warn", circuit: "pv", text: tr("Ab drei parallelen Modulsträngen braucht jeder Strang eine eigene Sicherung (Wert auf dem Modul-Typenschild).") });
    const out = solarWp(s) / nominalVoltage(s);
    if (out > s.solar.mpptMaxA * 1.3) issues.push({ level: "warn", circuit: "mppt", text: tr("Der Laderegler begrenzt: Die Module könnten {0} A liefern, der Regler schafft {1} A.", n1(out), n1(s.solar.mpptMaxA)) });
  }
  return { system: s, circuits, issues, dischargeA, chargeA, maxDischargeA, maxChargeA, dc12A };
}

/** Rules that always apply to the chosen equipment, shown next to the diagram. */
export function safetyNotes(s: ElectricSystem): string[] {
  const out = [
    tr("Jede Leitung am Anfang absichern, also dort, wo der Strom herkommt. Die Hauptsicherung sitzt direkt am Pluspol."),
    s.battery.chemistry === "lifepo4"
      ? tr("Lithium-Batterien liefern im Kurzschluss mehrere tausend Ampere: Als Hauptsicherung eine Klasse-T-Sicherung (oder NH) mit hohem Ausschaltvermögen nehmen, keine einfache Streifensicherung.")
      : tr("Blei-Batterien gasen beim Laden: Batteriekasten nach außen entlüften, auch bei AGM und Gel laut Herstellerangabe."),
    tr("Minus an genau einem Punkt mit der Karosserie verbinden, mindestens so dick wie der Querschnitt, den die Hauptsicherung verlangt."),
  ];
  if (s.battery.chemistry === "lifepo4") out.push(tr("LiFePO₄ nicht unter 0 °C laden: BMS mit Kälteschutz oder Batterieheizung einplanen."));
  if (s.battery.count > 1) out.push(tr("Parallele Batterien: gleicher Typ, gleiches Alter, gleich lange Kabel, jede mit eigener Sicherung; Plus an der ersten, Minus an der letzten abgreifen."));
  if (s.inverter || s.shore) out.push(tr("230 V: FI-Schutzschalter 30 mA mit zweipoligem Leitungsschutz, auch hinter dem Wechselrichter, und alle Metallteile am Schutzleiter. Diesen Teil baut und prüft eine Elektrofachkraft."));
  if (s.shore && s.inverter && !s.inverter.combi) out.push(tr("Landstrom und Wechselrichter dürfen nie gleichzeitig auf dieselben Steckdosen: Netzvorrangschaltung einbauen."));
  if (s.shore) out.push(tr("Landstromkabel: H07RN-F 3G2,5 mm², höchstens 25 m, CEE-Stecker, Kabeltrommel ganz abrollen."));
  return out;
}

export const FUSE_TYPE_LABEL: Record<FuseType, string> = {
  ato: tr("Flachsicherung (ATO)"),
  midi: tr("MIDI-Sicherung"),
  mega: tr("MEGA-Sicherung"),
  classT: tr("Klasse-T- oder NH-Sicherung"),
};

export const circuitFuseType = (s: ElectricSystem, c: CableResult): FuseType => fuseType(c.fuseA, c.id === "battery" && s.battery.chemistry === "lifepo4");

export interface ElectricPart {
  group: "devices" | "protection" | "cables";
  label: string;
  qty: string;
}

/** Shopping list of the fixed installation (electrical material only, without the appliances); chosen products by name. */
export function electricsParts(r: ElectricsResult, chosen: Partial<Record<DeviceRole, { label: string; pieces: number }>> = {}): ElectricPart[] {
  const s = r.system;
  const chem = CHEMISTRY[s.battery.chemistry];
  const out: ElectricPart[] = [];
  const push = (group: ElectricPart["group"], label: string, qty: string | number = 1) => void out.push({ group, label, qty: String(qty) });

  const device = (role: DeviceRole, label: string, qty = 1) => push("devices", chosen[role]?.label ?? label, chosen[role]?.pieces ?? qty);
  device("battery", tr("Batterie {0}, {1} V, {2} Ah", chem.label, s.systemVoltage, n1(s.battery.ah)), s.battery.count);
  if (s.inverter) device("inverter", s.inverter.combi ? tr("Wechselrichter/Ladegerät {0} V, {1} W, reiner Sinus", s.systemVoltage, n1(s.inverter.watts)) : tr("Wechselrichter {0} V, {1} W, reiner Sinus", s.systemVoltage, n1(s.inverter.watts)));
  if (s.solar && solarWp(s) > 0) {
    device("solar", tr("Solarmodul {0} Wp", n1(s.solar.moduleWp)), s.solar.series * s.solar.parallel);
    device("mppt", tr("MPPT-Laderegler {0} V / {1} A", n1(s.solar.mpptMaxV), n1(s.solar.mpptMaxA)));
  }
  if (s.booster && s.booster.amps > 0) device("booster", tr("Ladebooster 12 → {0} V, {1} A", s.systemVoltage, n1(s.booster.amps)));
  if (s.shore) {
    push("devices", tr("CEE-Einspeisesteckdose (außen)"));
    if (!s.inverter?.combi && s.shore.chargerA > 0) device("charger", tr("Landstrom-Ladegerät {0} V, {1} A", s.systemVoltage, n1(s.shore.chargerA)));
  }
  if (s.systemVoltage === 24 && r.dc12A > 0) push("devices", tr("Wandler 24 → 12 V, mindestens {0} A", Math.ceil(r.dc12A)));
  push("devices", tr("Batteriecomputer mit Shunt, mindestens {0} A", Math.ceil(Math.max(r.dischargeA, r.chargeA) / 50) * 50));

  const branches = r.circuits.filter((c) => c.id.startsWith("c:")).length;
  push("protection", tr("Batterie-Hauptschalter, mindestens {0} A Dauerstrom", Math.ceil(Math.max(r.dischargeA, r.chargeA) / 25) * 25));
  push("protection", tr("Sammelschiene Plus und Minus mit Abdeckung"), 2);
  if (branches) push("protection", tr("Sicherungsverteiler 12 V für mindestens {0} Abgänge", branches));
  const fuses = new Map<string, number>();
  for (const c of r.circuits) {
    if (!c.fuseA) continue;
    const key = tr("{0} {1} A", FUSE_TYPE_LABEL[circuitFuseType(s, c)], n1(c.fuseA));
    fuses.set(key, (fuses.get(key) ?? 0) + c.parallel);
  }
  for (const [k, n] of fuses) push("protection", k, n);
  if (s.battery.count > 1) push("protection", tr("Eigene Sicherung je Batterie (Wert laut Batteriehandbuch)"), s.battery.count);
  if (r.circuits.some((c) => c.id === "pv")) push("protection", tr("Trennschalter für die Solarleitung (Gleichstrom)"));
  if (s.shore) push("protection", tr("FI/LS 30 mA zweipolig für den Landstromeingang"));
  if (s.inverter) push("protection", tr("FI/LS 30 mA zweipolig hinter dem Wechselrichter"));
  if (s.shore && s.inverter && !s.inverter.combi) push("protection", tr("Netzvorrangschaltung"));

  const meters = new Map<number, number>();
  let pv: CableResult | undefined;
  for (const c of r.circuits) {
    if (c.id === "pv") pv = c;
    else meters.set(c.areaMm2, (meters.get(c.areaMm2) ?? 0) + c.lengthM * c.parallel);
  }
  // 10 % spare for routing, rounded up to full metres
  for (const [a, m] of [...meters].sort((x, y) => x[0] - y[0])) push("cables", tr("Kabel {0} mm², rot und schwarz", n1(a)), tr("je {0} m", Math.ceil(m * 1.1)));
  if (pv) push("cables", tr("Solarleitung H1Z2Z2-K {0} mm², rot und schwarz", n1(pv.areaMm2)), tr("je {0} m", Math.ceil(pv.lengthM * 1.1)));
  push("cables", tr("Rohrkabelschuhe, Aderendhülsen, Schrumpfschlauch"), tr("1 Set"));
  return out;
}
