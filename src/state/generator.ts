import { create } from "zustand";
import type { BuildRequirements, GeneratorResult } from "../core/buildGenerator";

/**
 * Proposals of the build generator for this session. They outlive the dialog, so the user can look at one in the 3D
 * view and come back to the others.
 */
interface GeneratorState {
  result: GeneratorResult | null;
  /** Requirements the result was computed for. */
  requirements: BuildRequirements | null;
  /** Candidate id → id of the project version it was kept as. */
  kept: Record<string, string>;
  setResult: (result: GeneratorResult, requirements: BuildRequirements) => void;
  markKept: (candidateId: string, versionId: string) => void;
}

export const useGenerator = create<GeneratorState>((set) => ({
  result: null,
  requirements: null,
  kept: {},
  setResult: (result, requirements) =>
    // The same candidate id can stand for other dimensions once the requirements change
    set((s) => ({ result, requirements, kept: JSON.stringify(s.requirements) === JSON.stringify(requirements) ? s.kept : {} })),
  markKept: (candidateId, versionId) => set((s) => ({ kept: { ...s.kept, [candidateId]: versionId } })),
}));
