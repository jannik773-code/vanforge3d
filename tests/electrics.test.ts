import { describe, expect, it } from "vitest";
import { batteryWh, computeElectrics, defaultSystem, electricsParts, safetyNotes, SYSTEM_TEMPLATES } from "../src/core/electrics";
import { buildInstructions } from "../src/core/instructions";
import type { ElectricSystem, PowerConsumer, Project } from "../src/core/model";
import { autonomy, computePower, defaultConsumers, resolvePower, simulateBattery } from "../src/core/power";
import { createProject } from "../src/core/project";
import { buildSchematic, schematicMarkup, schematicSvg, wrapLabel } from "../src/core/schematic";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { ampacity, CABLE_SIZES, FUSE_FACTOR, sizeCircuit } from "../src/core/wiring";
import { electricsPdf } from "../src/io/pdf";

const fixed = (system: ElectricSystem = defaultSystem(), power: Partial<NonNullable<NonNullable<Project["planning"]>["power"]>> = {}): Project => {
  const p = createProject();
  p.planning = { power: { kind: "fixed", system, ...power } };
  return p;
};
const consumer = (o: Partial<PowerConsumer>): PowerConsumer => ({ id: "x", label: "Gerät", watts: 60, hoursPerDay: 2, duty: 1, voltage: 12, cableM: 3, enabled: true, ...o });

describe("Circuit sizing", () => {
  it("reduces the ampacity for heat and bundling", () => {
    expect(ampacity(2.5, 30)).toBeCloseTo(32, 5);
    expect(ampacity(2.5, 50)).toBeCloseTo(32 * Math.SQRT1_2, 5);
    expect(ampacity(2.5, 50, true)).toBeCloseTo(32 * Math.SQRT1_2 * 0.7, 5);
    // In-between sizes count as the next smaller standard size
    expect(ampacity(3, 30)).toBe(ampacity(2.5, 30));
  });

  it("every suggestion keeps current × 1.25 ≤ fuse ≤ ampacity and the voltage drop", () => {
    for (const voltage of [12, 24]) {
      for (const ambientC of [30, 50, 60]) {
        for (const bundled of [false, true]) {
          for (const lengthM of [0, 0.5, 2, 6, 12]) {
            for (let i = 0.2; i < 420; i *= 1.17) {
              const c = sizeCircuit({ id: "a", label: "a", currentA: i, lengthM, voltage, ambientC, bundled, allowParallel: true });
              const where = `${voltage} V ${ambientC} °C ${i.toFixed(1)} A ${lengthM} m`;
              expect(c.fuseA, where).toBeLessThanOrEqual(c.ampacityA + 1e-9);
              if (c.problems.includes("infeasible")) continue;
              expect(c.fuseA * c.parallel, where).toBeGreaterThanOrEqual(i * FUSE_FACTOR - 1e-6);
              expect(c.dropPct, where).toBeLessThanOrEqual(3 + 1e-6);
              expect(c.areaMm2, where).toBeGreaterThanOrEqual(1.5);
            }
          }
        }
      }
    }
  });

  it("reports a circuit that no cable can carry instead of rounding down silently", () => {
    const c = sizeCircuit({ id: "a", label: "a", currentA: 600, lengthM: 1, allowParallel: true });
    expect(c.problems).toContain("infeasible");
    expect(c.areaMm2).toBe(CABLE_SIZES[CABLE_SIZES.length - 1]);
    expect(sizeCircuit({ id: "a", label: "a", currentA: 230, lengthM: 1 }).problems).toContain("infeasible");
  });

  it("checks manual choices", () => {
    const base = { id: "a", label: "a", currentA: 20, lengthM: 4 };
    expect(sizeCircuit({ ...base, areaMm2: 1.5 }).problems).toEqual(expect.arrayContaining(["fuseTooBig", "cableTooThin", "drop"]));
    expect(sizeCircuit({ ...base, fuseA: 100 }).problems).toEqual(["fuseTooBig"]);
    expect(sizeCircuit({ ...base, fuseA: 15 }).problems).toEqual(["fuseTooSmall"]);
    expect(sizeCircuit({ ...base, areaMm2: 25, fuseA: 30 }).problems).toEqual([]);
  });
});

describe("Fixed installation", () => {
  it("templates have no errors of their own", () => {
    for (const t of SYSTEM_TEMPLATES) {
      const r = computeElectrics(t.build(), defaultConsumers());
      expect(r.issues.filter((i) => i.level === "err"), t.id).toEqual([]);
    }
  });

  it("inverter current at low battery voltage, half of it on 24 V", () => {
    const s = defaultSystem();
    const i = (q: ElectricSystem) => computeElectrics(q, []).circuits.find((c) => c.id === "inverter")!.currentA;
    expect(i(s)).toBeCloseTo(1500 / (0.88 * 12), 5);
    expect(i({ ...s, systemVoltage: 24 })).toBeCloseTo(i(s) / 2, 5);
  });

  it("DC-DC charger 12/30 gets the 60 A fuse its maker asks for", () => {
    const r = computeElectrics(defaultSystem(), []);
    expect(r.circuits.find((c) => c.id === "start")!.fuseA).toBe(60);
  });

  it("checks battery limits and the cold voltage of the solar array", () => {
    const s = defaultSystem();
    s.battery.ah = 100;
    expect(computeElectrics(s, []).issues.some((i) => i.level === "err" && i.circuit === "battery")).toBe(true);
    const q = defaultSystem();
    q.solar = { ...q.solar!, series: 4, parallel: 1 };
    // 4 × 24 V × 1.14 = 109 V > 100 V
    expect(computeElectrics(q, []).issues.some((i) => i.level === "err" && i.circuit === "pv")).toBe(true);
    q.solar.series = 3;
    expect(computeElectrics(q, []).issues.some((i) => i.circuit === "pv")).toBe(false);
  });

  it("24 V feeds the 12 V side through a converter; a combi has no separate charger", () => {
    const r = computeElectrics(SYSTEM_TEMPLATES.find((t) => t.id === "offgrid")!.build(), defaultConsumers());
    const ids = r.circuits.map((c) => c.id);
    expect(ids).toContain("converter");
    expect(ids).not.toContain("charger");
  });

  it("overrides change length, cable and fuse", () => {
    const s = { ...defaultSystem(), circuits: { inverter: { lengthM: 2, areaMm2: 16 } } };
    const c = computeElectrics(s, []).circuits.find((x) => x.id === "inverter")!;
    expect(c.lengthM).toBe(2);
    expect(c.areaMm2).toBe(16);
    expect(c.problems).toContain("fuseTooBig");
  });

  it("parts list counts batteries, modules, fuses and cable", () => {
    const s = SYSTEM_TEMPLATES.find((t) => t.id === "offgrid")!.build();
    const r = computeElectrics(s, defaultConsumers());
    const parts = electricsParts(r);
    const qty = (re: RegExp) => parts.find((p) => re.test(p.label))?.qty;
    expect(qty(/^Batterie LiFePO/)).toBe("2");
    expect(qty(/^Solarmodul/)).toBe("4");
    const fuses = parts.filter((p) => /-Sicherung|Flachsicherung/.test(p.label)).reduce((t, p) => t + Number(p.qty), 0);
    expect(fuses).toBe(r.circuits.filter((c) => c.fuseA > 0).reduce((t, c) => t + c.parallel, 0));
    expect(safetyNotes(s).some((t) => /Klasse-T/.test(t))).toBe(true);
  });
});

describe("Demand and charging", () => {
  it("fixed battery feeds the power planner", () => {
    const p = fixed();
    const r = computePower(p);
    expect(r.settings.batteryWh).toBeCloseTo(200 * 12.8, 5);
    expect(batteryWh(p.planning!.power!.system!)).toBe(r.settings.batteryWh);
    expect(r.settings.inverterW).toBe(1500);
    expect(r.sources.map((s) => s.id)).toEqual(["solar", "drive", "shore"]);
    expect(r.cables).toBe(r.electrics!.circuits);
  });

  it("230 V devices without an inverter are an error", () => {
    const s = defaultSystem();
    delete s.inverter;
    expect(computePower(fixed(s)).issues.some((i) => i.level === "err" && /keinen Wechselrichter/.test(i.text))).toBe(true);
  });

  it("the simulation conserves energy and stays between empty and full", () => {
    const s = resolvePower(fixed());
    const usable = (s.batteryWh * s.usablePct) / 100;
    const sim = simulateBattery(s, 5);
    for (const p of sim.points) {
      expect(p.soc).toBeGreaterThanOrEqual(0);
      expect(p.soc).toBeLessThanOrEqual(1);
    }
    const day = sim.points.slice(1, 25);
    const r = computePower(fixed());
    expect(day.reduce((t, p) => t + p.demandWh, 0)).toBeCloseTo(r.dailyWh, 3);
    expect(day.reduce((t, p) => t + p.gainWh, 0)).toBeCloseTo(r.gainWhPerDay, 3);
    expect(sim.points[0]!.soc * usable).toBeCloseTo(usable, 5);
  });

  it("a battery too small for one night is not self-sufficient, even with enough sun", () => {
    const s = defaultSystem();
    s.battery.ah = 20;
    s.booster = undefined;
    const p = fixed(s, { sunHours: 8, consumers: [consumer({ watts: 100, hoursPerDay: 8, time: "night" })] });
    const r = computePower(p);
    expect(r.netWhPerDay).toBeLessThan(0);
    expect(r.autonomyDays).toBeLessThan(1);
    s.battery.ah = 200;
    expect(computePower(fixed(s, { ...p.planning!.power, system: s })).autonomyDays).toBe(Infinity);
  });

  it("without charging the simulation agrees with the simple division", () => {
    const s = { ...resolvePower(fixed()), solarW: 0, driveWhPerDay: 0, driveHours: 0, shoreHours: 0, inverterIdleWh: 0, consumers: [consumer({ watts: 50, hoursPerDay: 24, time: "always" })] };
    expect(autonomy(s, 1200)).toBeCloseTo((s.batteryWh * s.usablePct) / 100 / 1200, 1);
  });

  it("recommended solar power covers the demand", () => {
    const p = fixed();
    const need = computePower(p).recommend.solarW!;
    const s = p.planning!.power!.system!;
    s.solar = { ...s.solar!, moduleWp: need, series: 1, parallel: 1, mpptMaxA: 100 };
    expect(computePower(p).netWhPerDay).toBeCloseTo(0, 3);
  });
});

describe("Circuit diagram", () => {
  const projects = [...SYSTEM_TEMPLATES.map((t) => fixed(t.build())), createProject(), fixed({ systemVoltage: 12, battery: { chemistry: "agm", ah: 100, count: 1 } }, { consumers: [] })];

  it("draws every circuit, once each symbol, without overlaps", () => {
    for (const p of projects) {
      const r = computePower(p);
      const sc = buildSchematic(r);
      const drawn = new Set(sc.wires.map((w) => w.circuit));
      for (const c of r.cables) expect(drawn.has(c.id), c.id).toBe(true);
      expect(new Set(sc.symbols.map((s) => s.id)).size).toBe(sc.symbols.length);
      const boxes = sc.symbols.filter((s) => s.movable);
      for (const a of boxes)
        for (const b of boxes) {
          if (a === b) continue;
          const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
          expect(apart, `${a.id} / ${b.id}`).toBe(true);
        }
    }
  });

  it("wires are horizontal or vertical and stay on the sheet, also after moving symbols", () => {
    const r = computePower(projects[1]!);
    const moved = Object.fromEntries(buildSchematic(r).symbols.map((s, i) => [s.id, { x: s.x + 37 * (i % 3), y: s.y + 400 * ((i % 3) - 1) }]));
    for (const sc of [buildSchematic(r), buildSchematic(r, moved)]) {
      for (const w of sc.wires)
        w.points.forEach(([x, y], i) => {
          expect(x).toBeLessThanOrEqual(sc.width);
          expect(y).toBeLessThanOrEqual(sc.height);
          const q = w.points[i - 1];
          if (q) expect(Math.min(Math.abs(q[0] - x), Math.abs(q[1] - y))).toBeLessThan(0.6);
        });
      // Sources stay above the busbars, the battery below
      const y = (id: string) => sc.symbols.find((s) => s.id === id)!.y;
      expect(y("mppt")).toBeLessThan(y("plusbar"));
      expect(y("battery")).toBeGreaterThan(y("minusbar"));
    }
  });

  it("escapes names and shortens labels", () => {
    const p = fixed(defaultSystem(), { consumers: [consumer({ label: '<img src=x onerror="1">' })] });
    const svg = schematicSvg(buildSchematic(computePower(p)), "A & B <c>");
    expect(svg).not.toContain("<img");
    expect(svg).toContain("A &amp; B &lt;c&gt;");
    expect(schematicMarkup(buildSchematic(computePower(p)))).not.toContain("<img");
    expect(wrapLabel("Kompressor-Kühlbox (ca. 45 W, taktet)")).toEqual(["Kompressor-", "Kühlbox"]);
  });
});

describe("Project file, manual and PDF", () => {
  it("round trip keeps the installation", () => {
    const p = fixed({ ...defaultSystem(), circuits: { inverter: { lengthM: 2 } }, bundled: true, ambientC: 40 }, { targetDays: 3, shadePct: 10, layout: { fixed: { battery: { x: 100, y: 600 } } } });
    const back = parseProjectFile(serializeProject(p));
    expect(back.planning).toEqual(p.planning);
  });

  it("the manual lists the parts of the fixed installation", () => {
    const steps = buildInstructions(fixed());
    const wiring = steps.filter((s) => s.phase === "Elektrik");
    expect(wiring.flatMap((s) => s.hardware).some((h) => /Batterie-Hauptschalter/.test(h.label))).toBe(true);
    expect(wiring.flatMap((s) => s.text).some((t) => /XT60/.test(t))).toBe(false);
  });

  it("PDF is generated", async () => {
    const blob = electricsPdf({ projectName: "Test", power: computePower(fixed()), diagram: null });
    expect(new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(0, 5))).toBe("%PDF-");
  });
});
