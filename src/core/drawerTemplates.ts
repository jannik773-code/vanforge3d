import { create } from "zustand";
import { z } from "zod";
import { defaultCabinetParams } from "./generators";
import { newId } from "./ids";
import type { CabinetParams, HandleStyle, SlideType } from "./model";
import { cabinetParamsSchema } from "./serialization";
import { tr } from "./i18n";

/**
 * Eigene Auszüge („Meine Auszüge“): Vorlagen aus dem Auszug-Editor, projektübergreifend wiederverwendbar.
 * Gespeichert lokal (localStorage der App), nicht in der Projektdatei – eingefügte Auszüge tragen ihre
 * vollständigen Parameter ohnehin selbst im Projekt.
 */
export interface DrawerTemplate {
  id: string;
  name: string;
  params: CabinetParams;
  createdAt: string;
}

const STORAGE_KEY = "vanforge.drawerTemplates";
const templateSchema = z.object({ id: z.string().min(1), name: z.string(), params: cabinetParamsSchema, createdAt: z.string() });

export function parseTemplates(text: string | null | undefined): DrawerTemplate[] {
  if (!text) return [];
  try {
    const raw: unknown = JSON.parse(text);
    const list = Array.isArray(raw) ? raw : [];
    // Ungültige Einträge einzeln überspringen statt alle zu verwerfen
    return list.flatMap((t) => {
      const r = templateSchema.safeParse(t);
      return r.success ? [r.data as DrawerTemplate] : [];
    });
  } catch {
    return [];
  }
}

function load(): DrawerTemplate[] {
  try {
    return parseTemplates(globalThis.localStorage?.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function persist(list: DrawerTemplate[]) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    /* Speicher voll oder nicht verfügbar – Vorlage gilt nur für diese Sitzung */
  }
}

interface TemplateStore {
  templates: DrawerTemplate[];
  /** Speichert eine Vorlage. Gleicher Name überschreibt die vorhandene Vorlage. */
  save: (name: string, params: CabinetParams) => DrawerTemplate;
  remove: (id: string) => void;
}

export const useDrawerTemplates = create<TemplateStore>((set, get) => ({
  templates: load(),
  save: (name, params) => {
    const clean = name.trim() || tr("Eigener Auszug");
    const existing = get().templates.find((t) => t.name === clean);
    const tpl: DrawerTemplate = { id: existing?.id ?? newId("tpl"), name: clean, params: structuredClone(params), createdAt: new Date().toISOString() };
    const list = existing ? get().templates.map((t) => (t.id === existing.id ? tpl : t)) : [...get().templates, tpl];
    persist(list);
    set({ templates: list });
    return tpl;
  },
  remove: (id) => {
    const list = get().templates.filter((t) => t.id !== id);
    persist(list);
    set({ templates: list });
  },
}));

export function findTemplate(id: string | null | undefined): DrawerTemplate | undefined {
  return id ? useDrawerTemplates.getState().templates.find((t) => t.id === id) : undefined;
}

export const SLIDE_TYPES: { id: SlideType; label: string; clearance: number; hint: string }[] = [
  { id: "telescopic-side", label: tr("Teleskopauszug seitlich"), clearance: 12.5, hint: tr("Standard-Kugelführung, ca. 12,5 mm je Seite, Richtwert 30–45 kg.") },
  { id: "heavy-duty", label: tr("Schwerlastauszug seitlich"), clearance: 19, hint: tr("Für Heckauszüge, oft mit Verriegelung, ca. 19 mm je Seite, Richtwert 70–200 kg.") },
  { id: "undermount", label: tr("Unterflurführung (verdeckt)"), clearance: 5, hint: tr("Liegt unter dem Kasten, ca. 5 mm Luft je Seite.") },
];

export const HANDLE_STYLES: { id: HandleStyle; label: string }[] = [
  { id: "bar", label: tr("Stangengriff") },
  { id: "knob", label: tr("Knopf") },
  { id: "pushlock", label: tr("Push-Lock (Druckknopfschloss)") },
  { id: "recess", label: tr("Griffloch / Griffmulde") },
  { id: "none", label: tr("Ohne Griff (Push-to-open)") },
];

/** Typische Schienenlängen (Raster 50 mm) */
export const SLIDE_LENGTHS = [250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 900, 1000, 1100, 1200, 1300, 1400, 1500];

/** Startpunkte im Auszug-Editor (keine festen Bibliotheksteile – alles danach frei änderbar). */
export const DRAWER_STARTERS: { id: string; label: string; name: string; params: CabinetParams }[] = (() => {
  const d = defaultCabinetParams();
  return [
    { id: "single", label: tr("Einzelauszug"), name: "Auszug", params: { ...d } },
    { id: "double", label: tr("Doppelt nebeneinander"), name: "Doppelauszug", params: { ...d, width: 900, drawerColumns: 2 } },
    { id: "stack", label: tr("3 übereinander"), name: "Schubladenturm", params: { ...d, width: 450, height: 700, drawerCount: 3, drawerRatios: [1, 1, 2], extension: 420 } },
    {
      id: "rear",
      label: tr("Heckauszug Schwerlast"),
      name: "Heckauszug",
      params: { ...d, width: 1000, depth: 1000, height: 300, drawerCount: 1, drawerDepth: 900, extension: 800, slideType: "heavy-duty", runnerClearance: 19, slideLength: 900, frontStyle: "overlay", handleStyle: "pushlock" },
    },
    { id: "underbed", label: tr("Unterbett ohne Deckel"), name: "Unterbett-Auszug", params: { ...d, width: 600, depth: 800, height: 250, drawerDepth: 700, extension: 600, topPanel: false, frontStyle: "overlay", handleStyle: "recess" } },
  ];
})();
