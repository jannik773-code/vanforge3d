import type { VehicleGeometry } from "../vehicle/geometry";
import { buildVehicleGeometry } from "../vehicle/geometry";
import { getDefinition, resolveMeasurements } from "../vehicle/resolve";
import {
  CRITERIA,
  finalTotal,
  geometryChecks,
  measureConcept,
  metricChecks,
  scoreConcept,
  type BuildRequirements,
  type ConceptCandidate,
  type ConceptMetrics,
  type Criterion,
  type FunctionCheck,
} from "./buildGenerator";
import { computeCostPlan } from "./costs";
import { newId } from "./ids";
import type { Project, ProjectVersion, VersionContent } from "./model";
import { applyMode } from "./modes";

/**
 * Project versions and the build comparison.
 *
 * A version is a named snapshot of everything that makes up the build (vehicle, layers, materials, parts, sketches,
 * conversion animation, planning data). It is stored inside the project file, so alternatives travel with the
 * project. The comparison measures every version with the build generator's engine (storage litres, bed, headroom,
 * free floor, weight, conversion steps, dog places, cooler access, collision and motion checks) and the cost planner,
 * then scores them with the user's weights.
 */

/** Fields of a project that a version captures. */
export const VERSION_FIELDS = ["vehicle", "layers", "materials", "nodes", "sketches", "mode", "modeAnimation", "planning", "counters"] as const;

export function captureContent(p: Project): VersionContent {
  const out: Record<string, unknown> = {};
  for (const k of VERSION_FIELDS) if (p[k] !== undefined) out[k] = structuredClone(p[k]);
  if (p.meta.notes) out.notes = p.meta.notes;
  return out as unknown as VersionContent;
}

/** Saves the current state as a new version (mutates the draft) and returns it. */
export function saveVersion(draft: Project, name: string, note?: string, now = new Date()): ProjectVersion {
  const v: ProjectVersion = { id: newId("v"), name: name.trim() || defaultVersionName(draft), createdAt: now.toISOString(), content: captureContent(draft), ...(note ? { note } : {}) };
  draft.versions = [...(draft.versions ?? []), v];
  return v;
}

export function defaultVersionName(p: Project): string {
  return `V${(p.versions?.length ?? 0) + 1}`;
}

/** Replaces the build with a saved version; the version list itself stays. Returns false if the id is unknown. */
export function restoreVersion(draft: Project, id: string): boolean {
  const v = draft.versions?.find((x) => x.id === id);
  if (!v) return false;
  const content = structuredClone(v.content);
  for (const k of VERSION_FIELDS) {
    if (content[k] === undefined) delete (draft as Partial<Project>)[k];
    else (draft as unknown as Record<string, unknown>)[k] = content[k];
  }
  if (content.notes !== undefined) draft.meta.notes = content.notes;
  return true;
}

export function deleteVersion(draft: Project, id: string): void {
  draft.versions = (draft.versions ?? []).filter((v) => v.id !== id);
  if (draft.versions.length === 0) delete draft.versions;
}

/** A complete project for a version (meta and settings of the current project, without the version list). */
export function versionProject(p: Project, v: ProjectVersion): Project {
  const { versions: _versions, ...rest } = p;
  const { notes, ...content } = structuredClone(v.content);
  const out = { ...structuredClone(rest), ...content } as Project;
  if (notes !== undefined) out.meta.notes = notes;
  return out;
}

/** Vehicle geometry of a project with its own measurements and build layers. */
export function projectGeometry(p: Project): VehicleGeometry {
  const ms = resolveMeasurements(getDefinition(p.vehicle.definitionId), p.vehicle.variant, p.vehicle.overrides);
  return buildVehicleGeometry(ms, p.layers);
}

/** A project as a generator candidate, so the generator's measuring and checks apply unchanged. */
export function projectCandidate(id: string, label: string, p: Project, costEur: number): ConceptCandidate {
  return {
    id,
    label,
    short: label,
    bedSystem: "modular",
    bodyHoles: false,
    roofTent: false,
    costEur,
    build: (mode) => {
      const q = structuredClone(p);
      applyMode(q, mode, true);
      return q;
    },
  };
}

/** Measured once per entry; does not depend on the weights. */
export interface MeasuredBuild {
  id: string;
  label: string;
  metrics: ConceptMetrics;
  geometryChecks: FunctionCheck[];
  /** Target cost from the cost planner (estimate + manual target items). */
  costEur: number;
}

export function measureBuild(id: string, label: string, p: Project): MeasuredBuild {
  const geom = projectGeometry(p);
  const costEur = Math.round(computeCostPlan(p, geom).plannedEur);
  const c = projectCandidate(id, label, p, costEur);
  return { id, label, metrics: measureConcept(c, geom), geometryChecks: geometryChecks(c, geom), costEur };
}

export interface ComparedBuild extends MeasuredBuild {
  scores: Record<Criterion, number>;
  checks: FunctionCheck[];
  total: number;
  rank: number;
  /** Criteria where this build is clearly weaker than the best (≥ 15 points behind or below 50), weakest first. */
  weaknesses: Criterion[];
  /** Criteria where this build is the best of the compared builds. */
  strengths: Criterion[];
}

/** Scores measured builds with the user's weights (cheap; re-run when the weights change). */
export function compareBuilds(builds: readonly MeasuredBuild[], req: BuildRequirements): ComparedBuild[] {
  const scored = builds.map((b) => {
    const scores = scoreConcept(b.metrics, req);
    const checks = [...b.geometryChecks, ...metricChecks(b.metrics, req)];
    return { ...b, scores, checks, total: finalTotal(scores, checks, req) };
  });
  const active = CRITERIA.filter((c) => req.weights[c] > 0 && (c !== "dog" || req.dog.enabled));
  const best = Object.fromEntries(active.map((c) => [c, Math.max(...scored.map((s) => s.scores[c]))])) as Record<Criterion, number>;
  const order = [...scored].sort((a, b) => b.total - a.total);
  return scored.map((s) => ({
    ...s,
    rank: order.indexOf(s) + 1,
    weaknesses: active.filter((c) => s.scores[c] < 50 || best[c] - s.scores[c] >= 15).sort((a, b) => s.scores[a] - s.scores[b]),
    strengths: scored.length > 1 ? active.filter((c) => s.scores[c] === best[c] && scored.some((o) => o !== s && o.scores[c] < best[c])) : [],
  }));
}
