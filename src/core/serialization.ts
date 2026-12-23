import { z } from "zod";
import { SCHEMA_VERSION } from "./project";
import type { Project } from "./model";
import { VEHICLE_DEFINITIONS } from "../vehicle/resolve";
import { tr } from "./i18n";

const vec3 = z.object({ x: z.number().finite(), y: z.number().finite(), z: z.number().finite() });
const transform = z.object({ position: vec3, rotation: vec3 });
const status = z.enum(["BESTAETIGT", "GEMESSEN", "ABGELEITET", "GESCHAETZT", "UNBEKANNT"]);
const joint = z.object({
  type: z.enum(["prismatic", "revolute"]),
  axis: vec3,
  pivot: vec3,
  min: z.number(),
  max: z.number(),
  value: z.number(),
  label: z.string().optional(),
  modes: z.object({ day: z.number(), night: z.number() }).optional(),
});
export const cabinetParamsSchema = z.object({
  kind: z.literal("cabinet"),
  width: z.number().positive(),
  depth: z.number().positive(),
  height: z.number().positive(),
  thickness: z.number().positive(),
  backThickness: z.number().positive(),
  materialId: z.string(),
  drawerCount: z.number().int().min(0).max(8),
  drawerSideThickness: z.number().positive(),
  drawerBottomThickness: z.number().positive(),
  drawerMaterialId: z.string(),
  drawerDepth: z.number().positive(),
  drawerBoxHeight: z.number().min(0),
  extension: z.number().min(0),
  runnerClearance: z.number().min(0),
  frontGap: z.number().min(0),
  frontThickness: z.number().positive(),
  slideType: z.enum(["telescopic-side", "heavy-duty", "undermount"]),
  drawerColumns: z.number().int().min(1).max(3).optional(),
  drawerRatios: z.array(z.number().positive()).max(8).optional(),
  frontStyle: z.enum(["inset", "overlay"]).optional(),
  handleStyle: z.enum(["bar", "knob", "pushlock", "recess", "none"]).optional(),
  slideLength: z.number().min(0).optional(),
  topPanel: z.boolean().optional(),
  flap: z.enum(["up", "down"]).optional(),
  frontMaterialId: z.string().optional(),
});
const base = {
  id: z.string().min(1),
  name: z.string(),
  parentId: z.string().nullable(),
  transform,
  visible: z.boolean(),
  locked: z.boolean(),
  modeOnly: z.enum(["day", "night"]).optional(),
  modeTransforms: z.object({ day: transform.optional(), night: transform.optional() }).optional(),
};
const part = z.object({
  ...base,
  type: z.literal("part"),
  partNo: z.string(),
  category: z.enum(["panel", "solid", "hardware"]),
  size: vec3,
  thicknessAxis: z.enum(["x", "y", "z"]),
  materialId: z.string(),
  grain: z.enum(["length", "width", "none"]),
  edges: z.object({ front: z.boolean(), back: z.boolean(), left: z.boolean(), right: z.boolean() }),
  role: z.string().optional(),
  isHandle: z.boolean().optional(),
  productId: z.string().optional(),
  cut: z
    .object({
      outline: z.array(z.object({ u: z.number().finite(), v: z.number().finite(), r: z.number().min(0).finite().optional() })).min(3),
      holes: z
        .array(z.object({ id: z.string(), kind: z.enum(["rect", "circle"]), u: z.number().finite(), v: z.number().finite(), w: z.number().positive().finite(), h: z.number().positive().finite(), r: z.number().min(0).finite().optional() }))
        .optional(),
    })
    .optional(),
  mount: z.literal("body").optional(),
  fastenerId: z.string().optional(),
});
export const furnitureParamsSchema = z.object({
  kind: z.literal("furniture"),
  type: z.enum(["slatBed", "wheelArchCabinet", "coolerPullout", "storageBench", "rearKitchen", "campBox"]),
  values: z.record(z.string(), z.number().finite()),
  materialId: z.string(),
  accentMaterialId: z.string().optional(),
  productId: z.string().optional(),
});
const group = z.object({ ...base, type: z.literal("group"), generator: cabinetParamsSchema.optional(), furniture: furnitureParamsSchema.optional(), joint: joint.optional(), role: z.string().optional() });

const sketch = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["line", "free", "rect"]),
  plane: z.object({ kind: z.enum(["floor", "height", "wallLeft", "wallRight"]), offset: z.number().finite() }),
  points: z.array(vec3),
  closed: z.boolean(),
  color: z.string(),
  visible: z.boolean(),
});

const loadItem = z.object({ id: z.string(), label: z.string(), kg: z.number().finite(), y: z.number().finite(), enabled: z.boolean() });
const consumer = z.object({
  id: z.string(),
  label: z.string(),
  watts: z.number().min(0),
  hoursPerDay: z.number().min(0).max(24),
  duty: z.number().min(0).max(1),
  voltage: z.union([z.literal(12), z.literal(230)]),
  cableM: z.number().min(0),
  enabled: z.boolean(),
  time: z.enum(["always", "day", "evening", "night", "meals"]).optional(),
});
const amount = z.number().finite().min(0);
const electricSystem = z.object({
  systemVoltage: z.union([z.literal(12), z.literal(24)]),
  battery: z.object({
    chemistry: z.enum(["lifepo4", "agm", "gel"]),
    ah: z.number().finite().positive(),
    count: z.number().int().min(1).max(16),
    maxDischargeA: z.number().finite().positive().optional(),
    maxChargeA: z.number().finite().positive().optional(),
  }),
  inverter: z.object({ watts: amount, combi: z.boolean(), idleW: amount, hoursOn: amount.max(24) }).optional(),
  solar: z.object({ moduleWp: amount, vocV: amount, iscA: amount, series: z.number().int().min(1).max(10), parallel: z.number().int().min(1).max(10), mpptMaxV: amount, mpptMaxA: amount }).optional(),
  booster: z.object({ amps: amount, hoursPerDay: amount.max(24) }).optional(),
  shore: z.object({ chargerA: amount, hoursPerDay: amount.max(24) }).optional(),
  ambientC: z.number().min(0).max(65).optional(),
  bundled: z.boolean().optional(),
  devices: z.object({ battery: z.string(), inverter: z.string(), solar: z.string(), mppt: z.string(), booster: z.string(), charger: z.string() }).partial().optional(),
  circuits: z.record(z.string(), z.object({ lengthM: amount.optional(), areaMm2: z.number().finite().positive().optional(), fuseA: amount.optional() })).optional(),
});
const schematicLayout = z.record(z.string(), z.object({ x: z.number().finite(), y: z.number().finite() }));
const costEntry = z.object({
  id: z.string(),
  label: z.string(),
  category: z.enum(["panels", "materials", "products", "hardware", "layers", "electrics", "other"]),
  eur: z.number().finite(),
  date: z.string().optional(),
  note: z.string().optional(),
});
const inventoryItem = z.object({
  id: z.string(),
  name: z.string(),
  w: z.number().positive(),
  d: z.number().positive(),
  h: z.number().positive(),
  kg: z.number().min(0),
  count: z.number().int().min(1).max(50).optional(),
  frequency: z.enum(["daily", "often", "rare"]),
  night: z.boolean().optional(),
  upright: z.boolean().optional(),
  soft: z.boolean().optional(),
  productKind: z.enum(["fridge", "power", "water"]).optional(),
  enabled: z.boolean().optional(),
});
const planningSchema = z.object({
  weight: z
    .object({
      axleFrontMaxKg: z.number().positive().optional(),
      axleRearMaxKg: z.number().positive().optional(),
      emptyFrontKg: z.number().positive().optional(),
      seats: z.number().int().min(1).max(9).optional(),
      loads: z.array(loadItem).optional(),
    })
    .optional(),
  power: z
    .object({
      kind: z.enum(["station", "fixed"]).optional(),
      system: electricSystem.optional(),
      layout: z.object({ station: schematicLayout.optional(), fixed: schematicLayout.optional() }).optional(),
      targetDays: z.number().min(0).max(60).optional(),
      shadePct: z.number().min(0).max(100).optional(),
      batteryWh: z.number().min(0).optional(),
      inverterW: z.number().min(0).optional(),
      usablePct: z.number().min(0).max(100).optional(),
      solarW: z.number().min(0).optional(),
      sunHours: z.number().min(0).max(24).optional(),
      driveWhPerDay: z.number().min(0).optional(),
      dc12MaxA: z.number().min(0).optional(),
      consumers: z.array(consumer).optional(),
    })
    .optional(),
  cut: z.object({ kerf: z.number().min(0).optional(), trim: z.number().min(0).optional(), respectGrain: z.boolean().optional() }).optional(),
  registration: z.record(z.string(), z.boolean()).optional(),
  costs: z
    .object({
      budgetEur: z.number().min(0).optional(),
      planned: z.array(costEntry).optional(),
      expenses: z.array(costEntry).optional(),
    })
    .optional(),
  inventory: z.array(inventoryItem).optional(),
});

const modeStep = z.object({
  nodeId: z.string(),
  kind: z.enum(["out", "in", "move", "joint"]),
  start: z.number().finite().min(0),
  duration: z.number().finite().positive(),
  lift: z.number().finite().min(0).optional(),
});

const baseProjectSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  meta: z.object({ name: z.string(), createdAt: z.string(), modifiedAt: z.string(), appVersion: z.string(), notes: z.string() }),
  vehicle: z.object({
    definitionId: z.string(),
    definitionVersion: z.string(),
    variant: z.string().min(1),
    name: z.string().optional(),
    overrides: z.record(z.string(), z.object({ value: z.number().finite(), status, note: z.string().optional(), verifiedAt: z.string(), tolerance: z.number().min(0) })),
    bodyModel: z.enum(["nominal", "contour"]).optional(),
  }),
  layers: z.array(
    z.object({ id: z.string(), label: z.string(), zone: z.enum(["floor", "wall", "ceiling", "wheelarch"]), thickness: z.number().min(0), materialId: z.string(), enabled: z.boolean(), visible: z.boolean(), direction: z.enum(["length", "cross"]).optional(), upperMaterialId: z.string().optional(), splitHeight: z.number().min(0).optional(), battens: z.object({ width: z.number().positive(), spacing: z.number().positive(), materialId: z.string() }).nullable().optional(), curved: z.boolean().optional() }),
  ),
  materials: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      density: z.number().min(0),
      color: z.string(),
      kind: z.enum(["wood", "metal", "plastic", "textile", "foam", "other"]),
      pricePerM2: z.number().nullable(),
      defaultThickness: z.number().optional(),
      sheetFormat: z.object({ length: z.number(), width: z.number() }).nullable().optional(),
      builtin: z.boolean(),
      finish: z.string().optional(),
      category: z.string().optional(),
    }),
  ),
  settings: z.object({
    minClearanceBody: z.number().min(0),
    minClearanceMoving: z.number().min(0),
    gridMm: z.number().min(0),
    snapEnabled: z.boolean(),
    rotationSnapDeg: z.number().min(0),
    motionStep: z.number().positive(),
    manufacturingTolerance: z.number().min(0),
  }),
  nodes: z.array(z.discriminatedUnion("type", [part, group])),
  sketches: z.array(sketch).optional(),
  mode: z.enum(["day", "night"]).optional(),
  modeAnimation: z
    .object({
      dayToNight: z.array(modeStep),
      nightToDay: z.array(modeStep),
      generatedAt: z.string().optional(),
    })
    .optional(),
  planning: planningSchema.optional(),
  counters: z.object({ part: z.number().int().min(0) }),
});

const versionSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  note: z.string().optional(),
  content: baseProjectSchema.pick({ vehicle: true, layers: true, materials: true, nodes: true, sketches: true, mode: true, modeAnimation: true, planning: true, counters: true }).extend({ notes: z.string().optional() }),
});

export const projectSchema = baseProjectSchema.extend({ versions: z.array(versionSchema).optional() });

export const FILE_MAGIC = "vanforge3d-project";

export interface ProjectFile {
  format: typeof FILE_MAGIC;
  schemaVersion: number;
  savedAt: string;
  project: Project;
}

export function serializeProject(project: Project): string {
  const p = structuredClone(project);
  p.meta.modifiedAt = new Date().toISOString();
  const file: ProjectFile = { format: FILE_MAGIC, schemaVersion: SCHEMA_VERSION, savedAt: p.meta.modifiedAt, project: p };
  return JSON.stringify(file, null, 2);
}

export class ProjectFileError extends Error {}

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migrationen: Schlüssel = Ausgangsversion. Version 0 = Vorabformat ohne Hülle (nur Projektobjekt, ohne counters).
 */
const MIGRATIONS: Record<number, Migration> = {
  0: (raw) => {
    const nodes = (raw.nodes as { type: string; partNo?: string }[] | undefined) ?? [];
    const maxNo = nodes.reduce((m, n) => Math.max(m, Number(/P-(\d+)/.exec(n.partNo ?? "")?.[1] ?? 0)), 0);
    return { ...raw, schemaVersion: 1, counters: raw.counters ?? { part: maxNo } };
  },
};

export function migrate(raw: Record<string, unknown>): Record<string, unknown> {
  let cur = raw;
  let v = typeof cur.schemaVersion === "number" ? cur.schemaVersion : 0;
  if (v > SCHEMA_VERSION) throw new ProjectFileError(tr("Die Datei stammt aus einer neueren VanForge-Version (Schema {0}). Bitte VanForge aktualisieren.", v));
  while (v < SCHEMA_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new ProjectFileError(tr("Keine Migration von Schema {0} verfügbar.", v));
    cur = m(cur);
    v = cur.schemaVersion as number;
  }
  return cur;
}

export function parseProjectFile(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new ProjectFileError(tr("Die Datei ist kein gültiges JSON: {0}", (e as Error).message));
  }
  if (!data || typeof data !== "object") throw new ProjectFileError(tr("Leere oder ungültige Projektdatei."));
  const obj = data as Record<string, unknown>;
  let raw: Record<string, unknown>;
  if (obj.format === FILE_MAGIC && obj.project && typeof obj.project === "object") raw = obj.project as Record<string, unknown>;
  else if ("nodes" in obj && "vehicle" in obj) raw = obj;
  else throw new ProjectFileError(tr("Die Datei ist keine VanForge-Projektdatei."));
  const migrated = migrate(raw);
  const res = projectSchema.safeParse(migrated);
  if (!res.success) {
    const first = res.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new ProjectFileError(tr("Projektdatei ist beschädigt oder unvollständig ({0}).", first));
  }
  const project = res.data as Project;
  for (const v of [project.vehicle, ...(project.versions ?? []).map((x) => x.content.vehicle)])
    if (!VEHICLE_DEFINITIONS[v.definitionId]) throw new ProjectFileError(tr("Diese VanForge-Version kennt den Fahrzeugtyp „{0}“ nicht. Bitte VanForge aktualisieren.", v.definitionId));
  // Referenzielle Integrität
  const ids = new Set(project.nodes.map((n) => n.id));
  if (ids.size !== project.nodes.length) throw new ProjectFileError(tr("Projektdatei enthält doppelte Bauteil-IDs."));
  for (const n of project.nodes) if (n.parentId && !ids.has(n.parentId)) throw new ProjectFileError(tr("Bauteil {0} verweist auf eine fehlende Baugruppe.", tr(n.name)));
  return project;
}
