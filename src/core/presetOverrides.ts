import { create } from "zustand";
import { z } from "zod";

/**
 * User changes to the built-in build-out presets: hidden ("deleted") presets and own titles/descriptions.
 * Presets themselves are code, so nothing is really removed; the overrides live in the app's localStorage
 * (not in a project file) and can be undone with "restore".
 */
export interface PresetText {
  label?: string;
  short?: string;
}

export interface PresetOverrides {
  hidden: string[];
  texts: Record<string, PresetText>;
}

const STORAGE_KEY = "vanforge.presetOverrides";
const EMPTY: PresetOverrides = { hidden: [], texts: {} };

const schema = z.object({
  hidden: z.array(z.string()).catch([]),
  texts: z.record(z.string(), z.object({ label: z.string().optional(), short: z.string().optional() }).catch({})).catch({}),
});

export function parseOverrides(text: string | null | undefined): PresetOverrides {
  if (!text) return { hidden: [], texts: {} };
  try {
    const r = schema.safeParse(JSON.parse(text));
    return r.success ? { hidden: [...new Set(r.data.hidden)], texts: r.data.texts } : { hidden: [], texts: {} };
  } catch {
    return { hidden: [], texts: {} };
  }
}

/** Hides a preset (idempotent). */
export function hidePreset(o: PresetOverrides, id: string): PresetOverrides {
  return o.hidden.includes(id) ? o : { ...o, hidden: [...o.hidden, id] };
}

/** Shows all hidden presets again; own texts stay. */
export function restoreHidden(o: PresetOverrides): PresetOverrides {
  return { ...o, hidden: [] };
}

/**
 * Sets an own title/description. A value that is empty or equal to the built-in default removes the override,
 * so the preset falls back to the (translated) built-in text.
 */
export function setPresetText(o: PresetOverrides, id: string, text: PresetText, defaults: { label: string; short: string }): PresetOverrides {
  const clean = (v: string | undefined, def: string) => {
    const t = v?.trim();
    return t && t !== def ? t : undefined;
  };
  const label = clean(text.label, defaults.label);
  const short = clean(text.short, defaults.short);
  const texts = { ...o.texts };
  if (label === undefined && short === undefined) delete texts[id];
  else texts[id] = { ...(label !== undefined && { label }), ...(short !== undefined && { short }) };
  return { ...o, texts };
}

/** Removes the own title/description of a preset. */
export function resetPresetText(o: PresetOverrides, id: string): PresetOverrides {
  if (!(id in o.texts)) return o;
  const texts = { ...o.texts };
  delete texts[id];
  return { ...o, texts };
}

function load(): PresetOverrides {
  try {
    return parseOverrides(globalThis.localStorage?.getItem(STORAGE_KEY));
  } catch {
    return { ...EMPTY };
  }
}

function persist(o: PresetOverrides) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(o));
  } catch {
    /* storage full or unavailable: the change only lasts for this session */
  }
}

interface OverrideStore {
  overrides: PresetOverrides;
  update: (fn: (o: PresetOverrides) => PresetOverrides) => void;
}

export const usePresetOverrides = create<OverrideStore>((set, get) => ({
  overrides: load(),
  update: (fn) => {
    const next = fn(get().overrides);
    if (next === get().overrides) return;
    persist(next);
    set({ overrides: next });
  },
}));
