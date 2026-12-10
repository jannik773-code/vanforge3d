import type { LivingMode, Project, SceneNode } from "./model";
import type { NodeIndex } from "./transforms";

/** Aktueller Wohnmodus des Projekts (Standard: Tag). */
export function projectMode(project: Pick<Project, "mode">): LivingMode {
  return project.mode ?? "day";
}

/** Ist der Knoten (inkl. aller Vorfahren) im angegebenen Modus vorhanden? */
export function isActiveInMode(node: SceneNode, index: NodeIndex | ReadonlyMap<string, SceneNode>, mode: LivingMode): boolean {
  let cur: SceneNode | undefined = node;
  while (cur) {
    if (cur.modeOnly && cur.modeOnly !== mode) return false;
    cur = cur.parentId ? index.get(cur.parentId) : undefined;
  }
  return true;
}

/** Hat das Projekt einen Tag-/Nachtumbau (Gelenke mit Moduswerten, Lagen je Modus oder modusabhängige Teile)? */
export function hasLivingModes(project: Project): boolean {
  return project.nodes.some((n) => !!n.modeOnly || !!n.modeTransforms || (n.type === "group" && !!n.joint?.modes));
}

/** Nimmt die aktuelle Lage/Stellung aller umbaubaren Elemente als Stand des aktuellen Modus auf (Mutation). */
export function rememberCurrentMode(project: Project): void {
  const cur = projectMode(project);
  for (const n of project.nodes) {
    if (n.modeTransforms) n.modeTransforms[cur] = structuredClone(n.transform);
    if (n.type === "group" && n.joint?.modes) n.joint.modes[cur] = n.joint.value;
  }
}

/**
 * Wechselt den Modus (Mutation): merkt sich vorher den aktuellen Stand, übernimmt dann die Lagen des Zielmodus.
 * Gelenke werden nur gesetzt, wenn setJoints true ist (in der App fahren sie animiert).
 */
export function applyMode(project: Project, mode: LivingMode, setJoints = true): void {
  if (project.mode !== mode) rememberCurrentMode(project);
  project.mode = mode;
  for (const n of project.nodes) {
    const t = n.modeTransforms?.[mode];
    if (t) n.transform = structuredClone(t);
    if (setJoints && n.type === "group" && n.joint?.modes) n.joint.value = Math.min(n.joint.max, Math.max(n.joint.min, n.joint.modes[mode]));
  }
}
