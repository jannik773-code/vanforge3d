# Architecture

## Coordinate system

Unit **mm**, angles in degrees. X = width (+ right, sliding-door side, 0 = vehicle centre line), Y = length (+ forward,
0 = rear load sill), Z = height (+ up, 0 = cargo floor sheet metal). Three.js (metres, Y up) is reached only through
one root node (`src/core/units.ts`); construction data is never stored in scene units.

## Layout

```
src/
  core/        Pure logic, no React/DOM. Fully unit tested. Everything that computes something lives here.
    model.ts           Data model (project, parts, groups, joints, layers, materials)
    serialization.ts   Project file, zod schema, migrations (schema version 1)
    project.ts         Project operations (add, group, duplicate, mirror, regenerate, fasteners, cuts)
    transforms.ts      Transforms, hierarchy, joint matrices
    collision.ts       OBB/AABB, separating axis test (penetration depth / gap)
    analysis.ts        Static check and motion check
    generators.ts      Parametric cabinet with drawers
    bom.ts, cutlist.ts, weight.ts, power.ts, registration.ts, instructions.ts   Planning
    panelCut.ts, wallCladding.ts, claddingPresets.ts, glue.ts, floorBuild.ts,
    insulation.ts                                                              Build-up and panels
    fasteners.ts, products.ts, materials.ts                                     Catalogues
    modes.ts, modeAnimation.ts   Day/night layouts and conversion animation
    sketch.ts, share.ts, aiContext.ts, drawerTemplates.ts, units.ts, ids.ts
  vehicle/     Vehicle definition (data/*.json), resolution incl. calibration, collision geometry
  examples/    Example project and build presets
  state/       zustand store, undo/redo, derived analysis, animation playback
  viewport/    React Three Fiber scene: vehicle and interior rendering, interaction, scenery/
  ui/          Toolbar, side panels, dialogs, editors
  io/          File access (Tauri commands or browser APIs), PDF, Gemini client
src-tauri/     Rust shell: atomic save with backup, autosave rotation, file dialogs
tests/         Vitest unit tests (one file per core module or feature)
e2e/           Playwright acceptance tests (A, C, D, F, G and feature tests)
scripts/       Build scripts (browser single file, Windows)
docs/          Documentation; docs/images holds screenshots written by the e2e tests
```

## Rules

- `src/core` must not import from `ui`, `viewport`, `state` or `io`.
- Rendering-only geometry (`viewport/VanModel.tsx`, `CargoInterior.tsx`, `vanShape.ts`) never feeds collision.
  Collision uses `src/vehicle/geometry.ts` only.
- `core/wallCladding.ts` (`wallFields`) and `viewport/CargoInterior.tsx` use the same wall-field formula: keep them in
  sync.
- New project-file fields must be **optional** so older files stay valid without a schema bump. A breaking change needs
  a new schema version and a migration in `serialization.ts`.
- UI text is written in German and wrapped in `tr()` from `src/core/i18n`; the English text goes into
  `src/core/i18n/en.ts`, keyed by the German string (placeholders `{0}`, `{1}` …). Node names in project files stay
  German because planning checks match them (e.g. "Tisch", "Matratze"): create them in German and call `tr(name)`
  where they are displayed. The language is fixed at startup (`?lang=`, else `localStorage` `vanforge.lang`);
  switching reloads the app. `tests/i18n.test.ts` fails when a German literal has no English entry.
- UI state that is not part of the design (toggles, view preferences) goes to `localStorage` under `vanforge.*`,
  not into the project file.
- Every vehicle dimension has a status and a source in `src/vehicle/data/*.json`; estimated values are shown in orange.
