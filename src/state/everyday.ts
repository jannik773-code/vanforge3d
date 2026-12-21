import { create } from "zustand";
import { normalizeRequirements } from "../core/buildGenerator";
import { defaultEverydaySettings, normalizeEverydaySettings, type EverydaySettings, type Scenario, type ScenarioResult } from "../core/everydayTest";

/** UI state of the everyday test (panel, chosen scenario, figure settings). Not part of the project file. */

const LS_SETTINGS = "vanforge.everyday";
/** Same key as the generator dialog: the travellers come from the build requirements. */
export const LS_REQUIREMENTS = "vanforge.buildRequirements";

function readJson(key: string): unknown {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function readRequirements() {
  return normalizeRequirements(readJson(LS_REQUIREMENTS));
}

interface EverydayState {
  /** Panel open with this scenario; null = closed (no figures). */
  scenario: Scenario | null;
  settings: EverydaySettings;
  showFigures: boolean;
  result: ScenarioResult | null;
  busy: boolean;
  /** Joint values before the scenario moved them (restored when it ends). */
  movedJoints: Record<string, number>;
  /** Scenario whose view state (mode, doors, pull-outs) has been applied. */
  entered: Scenario | null;
  setEntered: (s: Scenario | null) => void;
  setScenario: (s: Scenario | null) => void;
  setSettings: (patch: Partial<EverydaySettings>) => void;
  /** Dog travels along: a build requirement shared with the generator. */
  setDogTravels: (enabled: boolean) => void;
  setShowFigures: (v: boolean) => void;
  setResult: (r: ScenarioResult | null, busy?: boolean) => void;
  setMovedJoints: (m: Record<string, number>) => void;
}

export const useEveryday = create<EverydayState>((set, get) => ({
  scenario: null,
  settings: typeof localStorage === "undefined" ? defaultEverydaySettings() : normalizeEverydaySettings(readJson(LS_SETTINGS)),
  showFigures: true,
  result: null,
  busy: false,
  movedJoints: {},
  entered: null,
  setEntered: (entered) => set({ entered }),
  setScenario: (scenario) => set({ scenario, result: scenario === get().scenario ? get().result : null, busy: scenario !== null }),
  setSettings: (patch) => {
    const settings = normalizeEverydaySettings({ ...get().settings, ...patch });
    try {
      localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    } catch {
      /* storage not available */
    }
    set({ settings });
  },
  setDogTravels: (enabled) => {
    const req = readRequirements();
    try {
      localStorage.setItem(LS_REQUIREMENTS, JSON.stringify({ ...req, dog: { ...req.dog, enabled } }));
    } catch {
      /* storage not available */
    }
    // A new settings object makes the panel read the requirements again and re-run the scenario
    set({ settings: { ...get().settings } });
  },
  setShowFigures: (showFigures) => set({ showFigures }),
  setResult: (result, busy = false) => set({ result, busy }),
  setMovedJoints: (movedJoints) => set({ movedJoints }),
}));
