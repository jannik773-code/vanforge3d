import { useMemo } from "react";
import { analyzeStatic, motionIssues, type CollisionIssue, type MotionResult } from "../core/analysis";
import type { Project } from "../core/model";
import { projectMode } from "../core/modes";
import { geometryOptionsOf, buildVehicleGeometry, projectGeometry, type VehicleGeometry } from "../vehicle/geometry";
import { getDefinition, measurementsOf } from "../vehicle/resolve";
import type { ResolvedMeasurement } from "../vehicle/types";
import { useStore } from "./store";

export interface Derived {
  measurements: Map<string, ResolvedMeasurement>;
  geometry: VehicleGeometry | null;
  geometryError: string | null;
  issues: CollisionIssue[];
  motion: MotionResult[];
}

export function computeDerived(project: Project): Derived {
  const measurements = measurementsOf(project);
  let geometry: VehicleGeometry | null = null;
  let geometryError: string | null = null;
  try {
    geometry = projectGeometry(project);
  } catch (e) {
    geometryError = (e as Error).message;
  }
  if (!geometry) return { measurements, geometry, geometryError, issues: [], motion: [] };
  const stat = analyzeStatic(project, geometry);
  const mot = motionIssues(project, geometry);
  return { measurements, geometry, geometryError, issues: [...stat, ...mot.issues], motion: mot.results };
}

/** Vehicle + Analyse; Bewegungsprüfung hängt NICHT vom aktuellen Gelenkwert ab, daher wird sie mit "Ruhelage" gerechnet. */
export function useVehicle() {
  const project = useStore((s) => s.project);
  const vehicle = project.vehicle;
  // Door leaves count as open only when the door is fully open (deliberately chosen state)
  const slideOpen = useStore((s) => s.ui.doors.slide >= 1);
  const rearOpen = useStore((s) => s.ui.doors.rearLeft >= 1 && s.ui.doors.rearRight >= 1);
  const def = getDefinition(project.vehicle.definitionId);
  const measurements = useMemo(() => measurementsOf({ vehicle }), [vehicle]);
  const geo = useMemo(() => {
    try {
      return { geometry: buildVehicleGeometry(measurements, project.layers, { ...geometryOptionsOf({ vehicle }), doors: { slideOpen, rearOpen } }), error: null as string | null };
    } catch (e) {
      return { geometry: null, error: (e as Error).message };
    }
  }, [measurements, project.layers, vehicle, slideOpen, rearOpen]);
  return { def, measurements, geometry: geo.geometry, geometryError: geo.error };
}

export function useAnalysis() {
  const project = useStore((s) => s.project);
  const enabled = useStore((s) => s.ui.collisionEnabled);
  const { geometry: vehicleGeometry } = useVehicle();
  // Kollisionsprüfung ausgeschaltet: keine Berechnung, keine Konflikte/Markierungen
  const geometry = enabled ? vehicleGeometry : null;
  // Statische Prüfung im aktuellen Zustand (inkl. geöffneter Schubladen = Prüfung im ausgezogenen Zustand)
  const issues = useMemo(() => (geometry ? analyzeStatic(project, geometry) : []), [project, geometry]);
  // Bewegungsprüfung nur bei konstruktiven Änderungen neu rechnen: Schlüssel ohne Gelenkwerte
  const structureKey = useMemo(
    () => JSON.stringify(project.nodes.map((n) => (n.type === "group" && n.joint ? { ...n, joint: { ...n.joint, value: 0 } } : n))) + JSON.stringify(project.settings) + projectMode(project),
    [project.nodes, project.settings, project.mode],
  );
  const motion = useMemo(() => {
    if (!geometry) return { results: [], issues: [] };
    // Ruhelage: Gelenke mit Tag-/Nachtwerten in der Stellung des aktuellen Modus, alle anderen geschlossen
    const mode = projectMode(project);
    const neutral: Project = { ...project, nodes: project.nodes.map((n) => (n.type === "group" && n.joint ? { ...n, joint: { ...n.joint, value: n.joint.modes ? n.joint.modes[mode] : n.joint.min } } : n)) };
    return motionIssues(neutral, geometry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey, geometry]);
  return { issues: [...issues, ...motion.issues], motion: motion.results, enabled };
}
