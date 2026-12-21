import { describe, expect, it } from "vitest";
import { estimateCosts } from "../src/core/costs";
import { adoptPlaced, applyDevice, chosenDevice, chosenDevices, deviceRows, matchesPlan, neededRoles, piecesNeeded, placedDevices, placedTotals, productsForRole, suggestDevice, type ElectricProduct } from "../src/core/electricDevices";
import { ELECTRIC_PRODUCTS } from "../src/core/electricProducts";
import { computeElectrics, defaultSystem, electricsParts, SYSTEM_TEMPLATES } from "../src/core/electrics";
import { freeFloorSpot } from "../src/core/freeSpot";
import type { ElectricSystem, Project } from "../src/core/model";
import { findProduct, productName } from "../src/core/products";
import { addSolid, createProject } from "../src/core/project";
import { parseProjectFile, serializeProject } from "../src/core/serialization";
import { partMass } from "../src/core/weight";
import { buildVehicleGeometry } from "../src/vehicle/geometry";
import { getDefinition, resolveMeasurements } from "../src/vehicle/resolve";

const dev = (id: string) => findProduct(id) as ElectricProduct;
const place = (p: Project, id: string, n = 1) => {
  for (let i = 0; i < n; i++) addSolid(p, { name: productName(dev(id)), size: { ...dev(id).size }, productId: id });
};
const status = (p: Project, s: ElectricSystem) => Object.fromEntries(deviceRows(p, s).map((r) => [r.role, r.status]));

describe("electric devices", () => {
  it("every product fills the plan so that exactly this product is recognised again", () => {
    for (const p of ELECTRIC_PRODUCTS as ElectricProduct[]) {
      const s = defaultSystem();
      const e = p.electric;
      if (e.role !== "mppt") s.systemVoltage = e.volts;
      applyDevice(s, p);
      expect(matchesPlan(p, s), p.id).toBe(true);
      expect(chosenDevice(e.role, s)?.id).toBe(p.id);
      expect(neededRoles(s)).toContain(e.role);
    }
  });

  it("offers only devices for the system voltage and pairs 12 V batteries on 24 V", () => {
    const s = SYSTEM_TEMPLATES.find((t) => t.id === "offgrid")!.build();
    expect(productsForRole("inverter", s).every((p) => p.electric.role === "inverter" && p.electric.volts === 24)).toBe(true);
    expect(productsForRole("battery", defaultSystem()).some((p) => p.id === "victron-lfp-smart-24-200")).toBe(false);
    expect(piecesNeeded(dev("victron-lfp-smart-12-200"), s)).toBe(4);
    expect(piecesNeeded(dev("victron-lfp-smart-24-200"), s)).toBe(2);
  });

  it("suggests the smallest device that is strong enough, and nothing when the library has none", () => {
    const s = defaultSystem();
    expect(suggestDevice("battery", s)?.id).toBe("victron-lfp-smart-12-200");
    expect(suggestDevice("inverter", s)?.id).toBe("victron-inverter-smart-12-2000");
    expect(suggestDevice("mppt", s)?.id).toBe("victron-mppt-100-30");
    s.inverter!.watts = 5000;
    expect(suggestDevice("inverter", s)).toBeUndefined();
  });

  it("a combined unit brings its own charger", () => {
    const s = defaultSystem();
    applyDevice(s, dev("victron-multiplus-12-1600"));
    expect(neededRoles(s)).not.toContain("charger");
    expect(s.shore?.chargerA).toBe(70);
    expect(computeElectrics(s, []).circuits.some((c) => c.id === "charger")).toBe(false);
    applyDevice(s, dev("victron-inverter-smart-12-2000"));
    expect(s.shore?.chargerA).toBe(20);
  });

  it("compares plan and van", () => {
    const p = createProject();
    const s = defaultSystem();
    applyDevice(s, dev("victron-lfp-smart-12-100"));
    s.battery.count = 2;
    s.inverter = undefined;
    expect(status(p, s).battery).toBe("unplaced");
    place(p, "victron-lfp-smart-12-100");
    expect(status(p, s).battery).toBe("differs");
    place(p, "victron-lfp-smart-12-100");
    expect(status(p, s).battery).toBe("ok");
    place(p, "victron-inverter-smart-12-2000");
    expect(status(p, s).inverter).toBe("extra");
    adoptPlaced(s, placedDevices(p).inverter);
    expect(status(p, s).inverter).toBe("ok");
    place(p, "victron-lfp-smart-12-100");
    adoptPlaced(s, placedDevices(p).battery);
    expect(s.battery.count).toBe(3);
    expect(placedTotals(deviceRows(p, s))).toEqual({ kg: 55, eur: 2150, unpriced: 0 });
  });

  it("counts placed devices in weight and in the electrics budget", () => {
    const p = createProject();
    place(p, "victron-lfp-smart-12-200", 2);
    const kg = p.nodes.reduce((t, n) => t + (n.type === "part" ? partMass(n, new Map()) : 0), 0);
    expect(kg).toBe(40);
    const line = estimateCosts(p, null).lines.find((l) => l.label.includes("12,8 V / 200 Ah"));
    expect(line).toMatchObject({ category: "electrics", eur: 1640 });
  });

  it("keeps the chosen device when a project is saved and loaded", () => {
    const p = createProject();
    const system = SYSTEM_TEMPLATES.find((t) => t.id === "offgrid")!.build();
    applyDevice(system, dev("victron-lfp-smart-24-200"));
    p.planning = { power: { kind: "fixed", system } };
    const back = parseProjectFile(serializeProject(p));
    expect(chosenDevice("battery", back.planning!.power!.system!)?.id).toBe("victron-lfp-smart-24-200");
  });

  it("names chosen devices with their real number in the parts list", () => {
    const s = SYSTEM_TEMPLATES.find((t) => t.id === "offgrid")!.build();
    applyDevice(s, dev("victron-lfp-smart-12-200"));
    const parts = electricsParts(computeElectrics(s, []), chosenDevices(s));
    expect(parts.find((x) => x.label.includes("Lithium Smart 12,8 V / 200 Ah"))?.qty).toBe("4");
  });

  it("puts devices on free floor spots without overlap", () => {
    const p = createProject();
    const geom = buildVehicleGeometry(resolveMeasurements(getDefinition(p.vehicle.definitionId), p.vehicle.variant, p.vehicle.overrides), p.layers);
    const boxes = ["victron-lfp-smart-12-200", "victron-lfp-smart-12-200", "victron-multiplus-12-3000", "victron-mppt-100-30"].map((id) => {
      const size = dev(id).size;
      const at = freeFloorSpot(p, geom, size);
      addSolid(p, { size: { ...size }, position: at, productId: id });
      return { at, size };
    });
    for (const [i, a] of boxes.entries()) {
      expect(Math.abs(a.at.x + a.size.x / 2) + a.size.x / 2).toBeLessThanOrEqual(geom.usable.clearWidthBetweenArches / 2);
      for (const b of boxes.slice(i + 1)) expect(a.at.x + a.size.x <= b.at.x || b.at.x + b.size.x <= a.at.x || a.at.y + a.size.y <= b.at.y || b.at.y + b.size.y <= a.at.y).toBe(true);
    }
  });
});
