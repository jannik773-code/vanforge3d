import type { PlanningData, Project } from "../core/model";
import { useStore } from "../state/store";

/** Changes the planning data of the project as one undo step. */
export function usePlanningCommit() {
  const commit = useStore((s) => s.commit);
  return (label: string, fn: (pl: PlanningData, d: Project) => void) =>
    commit(label, (d) => {
      d.planning ??= {};
      fn(d.planning, d);
    });
}
