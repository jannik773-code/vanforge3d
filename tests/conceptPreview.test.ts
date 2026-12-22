import { beforeEach, describe, expect, it } from "vitest";
import { restoreVersion } from "../src/core/versions";
import { buildPresetProject } from "../src/examples/presets";
import { prepareProject, useStore } from "../src/state/store";

const st = () => useStore.getState();
const own = () => buildPresetProject("festbett", "day");
const proposal = () => prepareProject(buildPresetProject("klappsofa", "day"));

describe("Viewing a proposal before keeping it", () => {
  beforeEach(() => {
    st().replaceProject(own(), "van.vanforge");
    st().setUi({ theme: "light" });
  });

  it("discarding brings back the own build, its saved state and the theme", () => {
    const before = st().project;
    st().startPreview(proposal(), { title: "Klappsofa", results: [] });
    st().setLivingMode("night");
    expect(st().ui.theme).toBe("dark");
    st().discardPreview();
    expect(st().project).toBe(before);
    expect(st().dirty).toBe(false);
    expect(st().ui.theme).toBe("light");
    expect(st().past).toHaveLength(0);
  });

  it("keeping stores the proposal as a version and leaves the own build alone, as one undo step", () => {
    const before = st().project;
    const shown = proposal();
    st().startPreview(shown, { title: "Klappsofa", results: [] });
    st().setLivingMode("night");
    const v = st().keepPreviewAsVersion("  ")!;
    expect(v.name).toBe("Klappsofa");
    expect(st().preview).toBeNull();
    expect(st().project.nodes).toEqual(before.nodes);
    expect(st().filePath).toBe("van.vanforge");
    expect(st().dirty).toBe(true);
    // kept as proposed, not in the state it was left in while looking at it
    expect(v.content.nodes).toEqual(shown.nodes);
    const restored = structuredClone(st().project);
    restoreVersion(restored, v.id);
    expect(restored.nodes).toEqual(shown.nodes);
    st().undo();
    expect(st().project).toBe(before);
  });

  it("switching to another proposal still returns to the own build", () => {
    const before = st().project;
    st().startPreview(proposal(), { title: "A", results: [] });
    st().startPreview(prepareProject(buildPresetProject("boxen", "day")), { title: "B", results: [] });
    st().discardPreview();
    expect(st().project).toBe(before);
    expect(st().keepPreviewAsVersion("x")).toBeNull();
  });
});
