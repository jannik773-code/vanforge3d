import { describe, expect, it } from "vitest";
import { defaultRequirements } from "../src/core/buildGenerator";
import { defaultEverydaySettings, normalizeEverydaySettings, profileFrom, runScenario, scenarioSummary, SCENARIOS } from "../src/core/everydayTest";
import { conceptGeometry } from "../src/examples/concepts";
import { buildPresetProject } from "../src/examples/presets";

const geom = conceptGeometry();
const profile = profileFrom({ ...defaultRequirements(), dog: { enabled: true, name: "Mika", lengthCm: 80 } }, defaultEverydaySettings());
const state = (r: ReturnType<typeof runScenario>, id: string) => r.checks.find((c) => c.id === id)?.state;

describe("everyday test", () => {
  it("profile: owner from the generator, companion and dog shoulder from the settings", () => {
    expect(profile.persons.map((p) => p.heightCm)).toEqual([178, 165]);
    expect(profile.dog).toEqual({ name: "Mika", lengthCm: 80, shoulderCm: 58 });
    const solo = profileFrom({ ...defaultRequirements(), persons: 1, dog: { enabled: false, name: "Mika", lengthCm: 80 } }, defaultEverydaySettings());
    expect(solo.persons).toHaveLength(1);
    expect(solo.dog).toBeNull();
    expect(normalizeEverydaySettings({ companionHeightCm: 400, dogShoulderCm: "x" })).toMatchObject({ companionHeightCm: 210, dogShoulderCm: 58 });
  });

  it("night: both sleepers lie on the mattress, head forward; 178 cm needs 188 cm of bed", () => {
    const r = runScenario(buildPresetProject("querstau", "day"), geom, profile, "night");
    expect(r.mode).toBe("night");
    const people = r.figures.filter((f) => f.kind === "person");
    expect(people.map((f) => f.pose)).toEqual(["lie", "lie"]);
    expect(people[0]!.headingDeg).toBe(0);
    // side by side
    expect(Math.abs(people[0]!.position.x - people[1]!.position.x)).toBeGreaterThan(500);
    expect(state(r, "lieLength-0")).toBe("warn"); // 181 cm bed for 178 cm
    expect(state(r, "lieLength-1")).toBe("ok");
    expect(state(r, "exit")).toBe("ok");
    // the roof locker over the bed limits sitting up and is named
    expect(r.checks.find((c) => c.id === "sitUp")?.detail).toContain("Dachkantenschrank");
    expect(r.figures.some((f) => f.kind === "dog" && f.position.z > 400)).toBe(true); // Mika on the bridge
  });

  it("day: two seated figures face the table, dog place and doors are checked", () => {
    const r = runScenario(buildPresetProject("klappsofa", "day"), geom, profile, "day");
    const people = r.figures.filter((f) => f.kind === "person");
    expect(people.map((f) => f.pose)).toEqual(["sit", "sit"]);
    expect(state(r, "seats")).toBe("ok");
    expect(state(r, "table")).toBe("ok");
    expect(state(r, "doors")).toBe("ok");
    // the Proace City is 1.25 m high inside: 178 cm cannot sit fully upright
    expect(state(r, "sitHead")).toBe("warn");
  });

  it("cooking: the rear kitchen is pulled out, the cook stands behind the van at a good height", () => {
    const r = runScenario(buildPresetProject("klappsofa", "day"), geom, profile, "cooking");
    expect(Object.keys(r.joints).length).toBeGreaterThan(0);
    expect(r.doors).toEqual({ slide: false, rear: true });
    const cook = r.figures.find((f) => f.id === "p0")!;
    expect(cook.pose).toBe("stand");
    expect(cook.position.y).toBeLessThan(0);
    expect(cook.position.z).toBe(-560);
    expect(state(r, "workHeight")).toBe("ok");
    expect(state(r, "hobFree")).toBe("ok");
    // grey water is not drinking water
    expect(r.checks.find((c) => c.id === "water")?.detail).not.toContain("Grauwasser");
  });

  it("cooking at the sliding door opens the sliding door", () => {
    const r = runScenario(buildPresetProject("tuerkueche", "day"), geom, profile, "cooking");
    expect(r.doors).toEqual({ slide: true, rear: false });
    expect(r.figures.find((f) => f.id === "p0")?.headingDeg).toBe(90);
    expect(state(r, "workHeight")).toBe("ok");
  });

  it("dog: lying, standing, turning, getting in and air for Mika", () => {
    const r = runScenario(buildPresetProject("boxenstau", "day"), geom, profile, "dog");
    expect(["dogDay", "dogNight", "dogStand", "dogTurn", "dogDoor", "dogAir", "dogGear"].every((id) => state(r, id))).toBe(true);
    expect(state(r, "dogDay")).toBe("ok");
    expect(state(r, "dogTurn")).toBe("ok");
    const noDog = runScenario(buildPresetProject("boxenstau", "day"), geom, { ...profile, dog: null }, "dog");
    expect(noDog.figures).toHaveLength(0);
    expect(scenarioSummary(noDog).state).toBe("ok");
  });

  it("an empty van fails where it must: no bed, no seats, no kitchen", () => {
    const empty = buildPresetProject("klappsofa", "day");
    empty.nodes = [];
    const results = SCENARIOS.map((s) => runScenario(empty, geom, profile, s));
    expect(state(results[1]!, "bed")).toBe("fail");
    expect(state(results[0]!, "seats")).toBe("fail");
    expect(state(results[2]!, "hob")).toBe("fail");
    for (const r of results) expect(scenarioSummary(r).state).toBe("fail");
  });
});
