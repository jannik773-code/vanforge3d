import { z } from "zod";
import type { VehicleGeometry } from "../vehicle/geometry";
import { analyzeStatic } from "./analysis";
import { spaceAnalysis, inMode } from "./buildGenerator";
import { profileFrom, runScenario, SCENARIOS, type EverydayProfile } from "./everydayTest";
import { defaultFurniture, DEFAULT_PLACE, FURNITURE_TYPES, furnitureType, kitPlacement, generateFurniture, type FurnitureType } from "./furnitureKit";
import { numberLocale, tr } from "./i18n";
import type { Axis, GroupNode, Project, SceneNode } from "./model";
import { addFurniture, deleteNodes, regenerate, resizePart } from "./project";
import { bedSurface } from "./registration";
import { descendantIds } from "./transforms";
import { buildItems } from "./weight";

/**
 * AI build advisor: the language model proposes changes as a small list of operations; this engine validates and
 * applies them to a copy of the project and measures the result. The model never writes geometry itself – every
 * part comes from the existing project operations (furniture kit regeneration, moves, resizes), so a proposal can be
 * shown as a preview, compared and accepted or discarded.
 */

const num = z.number().finite();

const OpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("move"), id: z.string(), dx: num.optional(), dy: num.optional(), dz: num.optional(), x: num.optional(), y: num.optional(), z: num.optional() }),
  z.object({ op: z.literal("rotate"), id: z.string(), rz: num }),
  z.object({ op: z.literal("resize"), id: z.string(), axis: z.enum(["x", "y", "z"]), value: num.positive() }),
  z.object({ op: z.literal("setParams"), id: z.string(), values: z.record(z.string(), num) }),
  z.object({ op: z.literal("addFurniture"), type: z.enum(FURNITURE_TYPES as unknown as [FurnitureType, ...FurnitureType[]]), name: z.string().optional(), values: z.record(z.string(), num).optional(), x: num.optional(), y: num.optional(), z: num.optional(), rz: num.optional() }),
  z.object({ op: z.literal("delete"), id: z.string() }),
  z.object({ op: z.literal("rename"), id: z.string(), name: z.string().min(1).max(120) }),
  z.object({ op: z.literal("setMaterial"), id: z.string(), materialId: z.string() }),
]);

export type AdvisorOp = z.infer<typeof OpSchema>;

const ProposalSchema = z.object({ title: z.string().max(200).optional(), ops: z.array(OpSchema).min(1).max(40) });

export interface Proposal {
  title: string;
  ops: AdvisorOp[];
}

/** Fenced block the model writes a proposal into. */
export const PROPOSAL_FENCE = "vanforge";

/**
 * Finds the proposal block in a model answer. Returns null when there is none, or the validation error when the
 * block exists but does not follow the format.
 */
export function parseProposal(text: string): { proposal: Proposal | null; error: string | null } {
  const m = new RegExp("```" + PROPOSAL_FENCE + "\\s*\\n([\\s\\S]*?)```").exec(text);
  if (!m) return { proposal: null, error: null };
  let raw: unknown;
  try {
    raw = JSON.parse(m[1]!);
  } catch (e) {
    return { proposal: null, error: tr("Vorschlag ist kein gültiges JSON: {0}", (e as Error).message) };
  }
  const r = ProposalSchema.safeParse(raw);
  if (!r.success) return { proposal: null, error: tr("Vorschlag hat nicht das erwartete Format: {0}", r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")) };
  return { proposal: { title: r.data.title?.trim() || tr("Vorschlag"), ops: r.data.ops }, error: null };
}

/** Text without the proposal block (shown as the chat answer). */
export function stripProposal(text: string): string {
  return text.replace(new RegExp("```" + PROPOSAL_FENCE + "\\s*\\n[\\s\\S]*?(```|$)"), "").trim();
}

export interface OpResult {
  text: string;
  ok: boolean;
}

const fmt = (v: number, d = 0) => v.toLocaleString(numberLocale(), { maximumFractionDigits: d });
const name = (n: SceneNode) => `„${tr(n.name)}“`;

/** The node an operation may change: top-level furniture or a part/group the user can see; never a generated child of a kit. */
function target(p: Project, id: string): SceneNode | string {
  const n = p.nodes.find((x) => x.id === id);
  if (!n) return tr("Teil {0} gibt es nicht.", id);
  if (n.type === "part" && n.fastenerId) return tr("{0} ist ein Befestiger.", name(n));
  return n;
}

/** Applies a proposal to a copy of the project. Invalid operations are skipped and reported. */
export function applyProposal(project: Project, proposal: Proposal, geom: VehicleGeometry | null): { project: Project; results: OpResult[] } {
  const p = structuredClone(project);
  const results: OpResult[] = [];
  const ok = (text: string) => results.push({ text, ok: true });
  const fail = (text: string) => results.push({ text, ok: false });
  for (const op of proposal.ops) {
    if (op.op === "addFurniture") {
      const params = defaultFurniture(op.type);
      const def = furnitureType(op.type);
      const unknown = Object.keys(op.values ?? {}).filter((k) => !def.params.some((s) => s.key === k));
      for (const s of def.params) if (op.values?.[s.key] !== undefined) params.values[s.key] = Math.min(s.max, Math.max(s.min, op.values[s.key]!));
      const env = generateFurniture({ id: "probe" }, params).envelope;
      const place = kitPlacement(DEFAULT_PLACE[op.type], env, geom?.usable);
      const position = { x: op.x ?? place.position.x, y: op.y ?? place.position.y, z: op.z ?? place.position.z };
      const g = addFurniture(p, params, { name: op.name?.trim() || tr(def.name), position, rotationZ: op.rz ?? place.rotationZ });
      ok(tr("Neu: {0} ({1}) bei X {2}, Y {3} mm", name(g), tr(def.label), fmt(position.x), fmt(position.y)) + (unknown.length ? tr(" – unbekannte Parameter ignoriert: {0}", unknown.join(", ")) : ""));
      continue;
    }
    const n = target(p, op.id);
    if (typeof n === "string") {
      fail(n);
      continue;
    }
    switch (op.op) {
      case "move": {
        const t = n.transform.position;
        const to = { x: op.x ?? t.x + (op.dx ?? 0), y: op.y ?? t.y + (op.dy ?? 0), z: op.z ?? t.z + (op.dz ?? 0) };
        const d = { x: to.x - t.x, y: to.y - t.y, z: to.z - t.z };
        n.transform = { ...n.transform, position: to };
        // A remembered day/night position moves along
        for (const m of ["day", "night"] as const) {
          const mt = n.modeTransforms?.[m];
          if (mt) mt.position = { x: mt.position.x + d.x, y: mt.position.y + d.y, z: mt.position.z + d.z };
        }
        ok(tr("{0} verschoben um X {1}, Y {2}, Z {3} mm", name(n), fmt(d.x), fmt(d.y), fmt(d.z)));
        break;
      }
      case "rotate":
        n.transform = { ...n.transform, rotation: { ...n.transform.rotation, z: op.rz } };
        ok(tr("{0} gedreht auf {1}°", name(n), fmt(op.rz)));
        break;
      case "resize":
        if (n.type !== "part") {
          fail(tr("{0} ist eine Baugruppe – Maße über die Parameter ändern.", name(n)));
          break;
        }
        if (isGenerated(p, n)) {
          fail(tr("{0} wird aus Parametern erzeugt – Maße über die Parameter der Baugruppe ändern.", name(n)));
          break;
        }
        resizePart(n, op.axis as Axis, op.value);
        ok(tr("{0}: {1} = {2} mm", name(n), op.axis.toUpperCase(), fmt(op.value)));
        break;
      case "setParams": {
        if (n.type !== "group" || !n.furniture) {
          fail(tr("{0} ist kein Baukasten-Möbel; Parameter gibt es nur dort.", name(n)));
          break;
        }
        const def = furnitureType(n.furniture.type);
        const changed: string[] = [];
        const unknown: string[] = [];
        for (const [k, v] of Object.entries(op.values)) {
          const s = def.params.find((x) => x.key === k);
          if (!s) {
            unknown.push(k);
            continue;
          }
          const c = Math.min(s.max, Math.max(s.min, v));
          n.furniture.values[k] = c;
          changed.push(`${tr(s.label)} ${fmt(c)}${c !== v ? tr(" (begrenzt)") : ""}`);
        }
        if (changed.length) {
          regenerate(p, n.id, { materials: p.materials });
          ok(tr("{0}: {1}", name(n), changed.join(", ")) + (unknown.length ? tr(" – unbekannte Parameter ignoriert: {0}", unknown.join(", ")) : ""));
        } else fail(tr("{0}: keine gültigen Parameter ({1}).", name(n), unknown.join(", ")));
        break;
      }
      case "delete":
        if (isGenerated(p, n)) {
          fail(tr("{0} gehört zu einer erzeugten Baugruppe und kann nicht einzeln gelöscht werden.", name(n)));
          break;
        }
        deleteNodes(p, [n.id]);
        ok(tr("{0} entfernt", name(n)));
        break;
      case "rename":
        ok(tr("{0} heißt jetzt „{1}“", name(n), op.name));
        n.name = op.name;
        break;
      case "setMaterial": {
        const mat = p.materials.find((m) => m.id === op.materialId);
        if (!mat) {
          fail(tr("Material {0} gibt es nicht.", op.materialId));
          break;
        }
        if (n.type === "group" && n.furniture) {
          n.furniture.materialId = mat.id;
          regenerate(p, n.id, { materials: p.materials });
        } else if (n.type === "part") n.materialId = mat.id;
        else for (const id of descendantIds(p.nodes, n.id)) {
          const c = p.nodes.find((x) => x.id === id);
          if (c?.type === "part" && !c.productId && !c.fastenerId) c.materialId = mat.id;
        }
        ok(tr("{0}: Material {1}", name(n), tr(mat.name)));
        break;
      }
    }
  }
  return { project: p, results };
}

/** True for children a parametric group (cabinet, kit) rebuilds from its parameters. */
function isGenerated(p: Project, n: SceneNode): boolean {
  let id = n.parentId;
  while (id) {
    const g = p.nodes.find((x) => x.id === id) as GroupNode | undefined;
    if (!g) return false;
    if (g.furniture || g.generator) return true;
    id = g.parentId;
  }
  return false;
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Measuring a proposal                                                                                         */
/* ------------------------------------------------------------------------------------------------------------ */

export interface BuildFigures {
  conflicts: number;
  storageL: number;
  freeFloorM2: number;
  buildKg: number;
  bed: { length: number; width: number } | null;
  /** Everyday test: failed and tight checks over all four scenarios. */
  everyday: { fail: number; warn: number; failed: string[] };
}

/** Key figures of a build, measured by the deterministic engine (both modes). */
export function measureBuild(project: Project, geom: VehicleGeometry, profile: EverydayProfile): BuildFigures {
  const day = inMode(project, "day");
  const night = inMode(project, "night");
  const conflicts = [day, night].reduce((s, p) => s + analyzeStatic(p, geom).filter((i) => i.severity === "error").length, 0);
  const space = spaceAnalysis(day, geom);
  const bed = bedSurface(night);
  const failed: string[] = [];
  let fail = 0;
  let warn = 0;
  for (const s of SCENARIOS) {
    for (const c of runScenario(project, geom, profile, s).checks) {
      if (c.state === "fail") {
        fail++;
        failed.push(c.title);
      } else if (c.state === "warn") warn++;
    }
  }
  return {
    conflicts,
    storageL: space.storageL,
    freeFloorM2: space.freeFloorM2,
    buildKg: Math.round(buildItems(day).reduce((s, i) => s + i.kg, 0)),
    bed: bed && { length: bed.length, width: bed.width },
    everyday: { fail, warn, failed },
  };
}

export interface FigureDelta {
  id: string;
  label: string;
  before: string;
  after: string;
  /** +1 better, −1 worse, 0 same */
  trend: 1 | 0 | -1;
}

/** Before/after table of a proposal. */
export function compareBuilds(a: BuildFigures, b: BuildFigures): FigureDelta[] {
  const row = (id: string, label: string, x: number, y: number, unit: string, better: "up" | "down", d = 0): FigureDelta => ({
    id,
    label,
    before: `${fmt(x, d)} ${unit}`.trim(),
    after: `${fmt(y, d)} ${unit}`.trim(),
    trend: Math.abs(y - x) < 10 ** -d / 2 ? 0 : (y > x) === (better === "up") ? 1 : -1,
  });
  const bedText = (f: BuildFigures) => (f.bed ? `${fmt(f.bed.length / 10)} × ${fmt(f.bed.width / 10)} cm` : "–");
  const bedArea = (f: BuildFigures) => (f.bed ? f.bed.length * f.bed.width : 0);
  return [
    row("conflicts", tr("Kollisionen (Tag + Nacht)"), a.conflicts, b.conflicts, "", "down"),
    row("storage", tr("Stauraum"), a.storageL, b.storageL, "l", "up"),
    row("floor", tr("Freie Bodenfläche"), a.freeFloorM2, b.freeFloorM2, "m²", "up", 2),
    row("weight", tr("Ausbaugewicht"), a.buildKg, b.buildKg, "kg", "down"),
    { id: "bed", label: tr("Liegefläche"), before: bedText(a), after: bedText(b), trend: bedArea(b) === bedArea(a) ? 0 : bedArea(b) > bedArea(a) ? 1 : -1 },
    row("everydayFail", tr("Alltagstest: geht nicht"), a.everyday.fail, b.everyday.fail, "", "down"),
    row("everydayWarn", tr("Alltagstest: knapp"), a.everyday.warn, b.everyday.warn, "", "down"),
  ];
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Prompt                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------ */

/** Parameters of every kit type for the system prompt (key, label, range, default). */
export function kitCatalogue(): string {
  return FURNITURE_TYPES.map((t) => {
    const d = furnitureType(t);
    return `- ${t} (${d.label}): ${d.params.map((s) => `${s.key} ${s.min}…${s.max}${s.unit && s.unit !== "mm" ? ` ${s.unit}` : ""} (Std. ${s.def})`).join(", ")}`;
  }).join("\n");
}

/** Instructions that let the model propose changes in the machine-readable format. */
export function advisorInstructions(project: Pick<Project, "materials">): string {
  return [
    "ÄNDERUNGEN VORSCHLAGEN: Du kannst den Ausbau ändern, indem du am Ende deiner Antwort GENAU EINEN Block im folgenden Format schreibst. VanForge prüft und rechnet jeden Vorschlag selbst nach (Kollision, Stauraum, Gewicht, Alltagstest) und zeigt ihn als Vorschau; der Nutzer übernimmt oder verwirft ihn. Erfinde keine Geometrie: nutze nur diese Operationen und nur IDs aus der Teileliste.",
    "```" + PROPOSAL_FENCE,
    '{"title": "kurzer Titel", "ops": [',
    '  {"op": "setParams", "id": "<Baukasten-Möbel-ID>", "values": {"<param>": 1350}},',
    '  {"op": "move", "id": "<ID>", "dx": 0, "dy": -100, "dz": 0},',
    '  {"op": "rotate", "id": "<ID>", "rz": 90},',
    '  {"op": "resize", "id": "<Teil-ID>", "axis": "x", "value": 600},',
    '  {"op": "addFurniture", "type": "storageBench", "values": {}, "x": -700, "y": 1200, "z": 28, "rz": 90},',
    '  {"op": "delete", "id": "<ID>"},',
    '  {"op": "rename", "id": "<ID>", "name": "Neuer Name"},',
    '  {"op": "setMaterial", "id": "<ID>", "materialId": "<Material-ID>"}',
    "]}",
    "```",
    "Regeln: move mit dx/dy/dz (relativ) oder x/y/z (absolut, Lage des lokalen Ursprungs). Teile innerhalb von Baukasten-Möbeln und Korpussen werden aus Parametern erzeugt – ändere dort setParams statt resize/delete. Mehrere Varianten: beschreibe sie im Text und schreib den Block nur für die empfohlene (oder frage, welche gewünscht ist). Ohne Änderungswunsch keinen Block schreiben.",
    "Baukasten-Typen und Parameter (mm, wenn nicht anders angegeben):",
    kitCatalogue(),
    `Material-IDs: ${project.materials.map((m) => `${m.id} (${m.name})`).join(", ")}`,
  ].join("\n");
}

/** Prompt suggestions for the advisor (J's examples). */
export const ADVISOR_PROMPTS = [
  "Optimiere den Stauraum unter meinem Bett.",
  "Vergrößere Mikas Liegeplatz, ohne die Bettbreite zu reduzieren.",
  "Reduziere das Gesamtgewicht um 10 kg.",
  "Ersetze diese Konstruktion durch eine einfacher zu bauende Variante.",
  "Nutze die noch ungenutzten Hohlräume sinnvoll.",
];

/* ------------------------------------------------------------------------------------------------------------ */
/* Offline planning review                                                                                      */
/* ------------------------------------------------------------------------------------------------------------ */

/**
 * "Check my whole build for planning errors" without a language model: collisions, the everyday test in all four
 * scenarios and the key figures, as Markdown for the chat.
 */
export function planningReview(project: Project, geom: VehicleGeometry, profile: EverydayProfile): string {
  const L: string[] = [];
  const day = inMode(project, "day");
  const night = inMode(project, "night");
  const issues = [...analyzeStatic(day, geom), ...analyzeStatic(night, geom)].filter((i) => i.severity === "error");
  const f = measureBuild(project, geom, profile);
  L.push(tr("**Planungsprüfung** (gerechnet von VanForge, ohne KI)"), "");
  L.push(
    tr("Stauraum {0} l · freie Bodenfläche {1} m² · Ausbaugewicht {2} kg · Liegefläche {3}", fmt(f.storageL), fmt(f.freeFloorM2, 2), fmt(f.buildKg), f.bed ? `${fmt(f.bed.length / 10)} × ${fmt(f.bed.width / 10)} cm` : "–"),
    "",
  );
  if (issues.length) {
    L.push(tr("**Kollisionen ({0})**", issues.length));
    for (const i of [...new Set(issues.map((i) => i.message))].slice(0, 8)) L.push(`- ${i}`);
    L.push("");
  } else L.push(tr("Keine Kollisionen, weder tagsüber noch nachts."), "");
  const label: Record<string, string> = { day: tr("Tag"), night: tr("Nacht"), cooking: tr("Kochen"), dog: tr("Hund") };
  for (const s of SCENARIOS) {
    const bad = runScenario(project, geom, profile, s).checks.filter((c) => c.state !== "ok");
    if (!bad.length) {
      L.push(tr("**{0}:** alles in Ordnung.", label[s]!));
      continue;
    }
    L.push(tr("**{0}:**", label[s]!));
    for (const c of bad) L.push(`- ${c.state === "fail" ? "✕" : "!"} ${c.title}: ${c.detail}`);
  }
  return L.join("\n");
}

export { profileFrom };
