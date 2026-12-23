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
    flaps.ts, flapJoint.ts  Cabinet flaps: hinge at the top or bottom edge, fixed front ↔ flap, stop before an obstacle
    furnitureKit.ts    Furniture kit types (slatted bed, bench, wheel-arch cabinet, cooler pull-out, kitchen, box):
                       parameters → parts, metrics, dimension lines; slat deflection; cut list of one piece
    bom.ts, cutlist.ts, weight.ts, registration.ts, instructions.ts   Planning
    wiring.ts          One DC circuit: ampacity (heat, bundling), cross-section, fuse, voltage drop, manual choices
    electrics.ts       Fixed installation: battery, inverter, solar, DC-DC, shore → circuits, checks, parts, safety rules
    power.ts           Demand, charging sources, hourly battery simulation, recommendations (station or fixed system)
    schematic.ts       Circuit diagram: layout from the circuits, movable symbols, SVG markup
    panelCut.ts, wallCladding.ts, claddingPresets.ts, glue.ts, floorBuild.ts,
    insulation.ts                                                              Build-up and panels
    fasteners.ts, products.ts, materials.ts                                     Catalogues
    modes.ts, modeAnimation.ts   Day/night layouts and conversion animation
    buildGenerator.ts  Requirements → measured, scored and checked layout concepts (storage voxels, function checks)
    buildUps.ts        Layer recipes per zone, sized from the vehicle data; switching the vehicle type
    storage.ts         Storage analysis: voxel classes (storage / open space / pockets), access and reach by day and
                       night, compartments with packing boxes, unused cavities, heat map
    inventory.ts       Inventory (things to take along) and packing them into the reachable storage
    everydayTest.ts    Everyday test: day/night/cooking/dog scenarios with rule-placed scale figures and checks
    advisor.ts         AI advisor: proposal format (operations), validation, apply to a copy, before/after figures
    touch.ts           Touch rules: long press vs. swipe, compact (phone) layout, render budget per device
    legal.ts           Operator details for legal notice and privacy policy, legal tabs (texts in ui/legal, docs/legal.md)
    sketch.ts, share.ts, aiContext.ts, drawerTemplates.ts, units.ts, ids.ts
  vehicle/     Vehicle definition (data/*.json), resolution incl. calibration, collision geometry
    contour.ts         Body contour of the L2 model (data/proace-city-l2-contour.json): widths per height,
                       calibration by measured widths, conservative stepped wall/roof cells, lining bands
    roof.ts            Roof curve (contour or crown) and curved "sweep" sections for ceiling layers
    modelParts.ts      Component groups, door nodes and clip times of the glTF vehicle asset
  assets/vehicle/      Runtime GLBs (meshopt) built from assets/vehicles/<id>/<version> + manifest.json
  examples/    Example project, build presets, presets as generator candidates (concepts.ts), layout composer from kit furniture (composer.ts)
  state/       zustand store, undo/redo, derived analysis, animation playback, device.ts (touch, compact layout, sheets)
  viewport/    React Three Fiber scene: vehicle and interior rendering, interaction, workshop/ (hall around the van)
    render/            HDRI lighting, post-processing (quality levels), path-traced photo render
    materialLook.ts    Procedural finishes; photoTextures.ts adds photographed CC0 scans (src/assets/textures)
  ui/          Toolbar, side panels, dialogs, editors; MobileShell.tsx = phone layout (app bar, bottom sheets, nav)
    legal/             "Rechtliches" dialog: legal notice, privacy policy, terms, third-party licenses (DE + EN)
  io/          File access (Tauri commands or browser APIs), PDF, Gemini client
src-tauri/     Rust shell: atomic save with backup, autosave rotation, file dialogs
tests/         Vitest unit tests (one file per core module or feature)
e2e/           Playwright acceptance tests (A, C, D, F, G and feature tests)
scripts/       Build scripts (browser build + vehicle packs, Windows, vehicle asset + contour extraction, license notices)
assets/        Versioned source assets, kept unchanged (vehicles/proace-city-l2/v1.0: GLB, .blend, spec)
docs/          Documentation; docs/images holds screenshots written by the e2e tests
```

## Rules

- Parametric groups (`generator` = cabinet, `furniture` = kit type) own their children: ids are `groupId:role`, and
  `regenerate()` in `project.ts` rebuilds them, keeping part numbers, joint values and placed fasteners.
- `src/core` must not import from `ui`, `viewport`, `state` or `io`.
- Rendering-only geometry (`viewport/VanModel.tsx`, `CargoInterior.tsx`, `vanShape.ts`) never feeds collision.
  Collision uses `src/vehicle/geometry.ts` only.
- The glTF vehicle (`viewport/VehicleModel.tsx`) is rendering only. Its body shape reaches collision solely through
  the extracted contour file (`scripts/extract-vehicle-contour.mjs` → `src/vehicle/data/proace-city-l2-contour.json`),
  turned into conservative boxes by `vehicle/contour.ts`. Never use the glTF bounding box or raw meshes as a collider.
  Re-run both scripts when the source asset version changes; `tests/vehicleModel.test.ts` checks hashes and datums.
- Only one vehicle variant (browser or detailed) is loaded at a time; switching disposes the previous one. Animated
  doors, component groups and node names must stay separate meshes (no merging).
- `vehicle.bodyModel` (optional) selects `nominal` (old boxes, default for existing files and presets) or `contour`
  (new projects). Closed doors collide; a door counts as open only at 100 % (deliberate state).
- Wall lining never assumes a flat wall: cladding builders ask `core/wallSurface.ts` (via `wallSurfaceFor`). With a
  body contour it detects the stamped recesses (cells ≥ 45 mm deeper than the steel within 400 mm) and rests every
  flat piece on the innermost steel of its area (contour samples and collision walls); without one it falls back to
  the flat nominal wall with the estimated `wallFields`. A new vehicle gets fitted cladding by shipping a contour grid
  and naming it in its variant (`contour`).
- No vehicle dimension, name or owner detail in code: a vehicle type is one JSON file
  ([adding-a-vehicle.md](adding-a-vehicle.md)).
- Curved ceiling layers consist of a "sweep" solid (drawn and weighed, `collides: false`) and straight tilted strips
  (`proxy: true`, collision only). Volume and area always come from `solidVolume` / `solidArea`, never from the size box.
- New project-file fields must be **optional** so older files stay valid without a schema bump. A breaking change needs
  a new schema version and a migration in `serialization.ts`.
- Devices: `core/electricProducts.ts` holds the products with their electrical values (`ProductSpec.electric`),
  `core/electricDevices.ts` compares plan and van. The link follows from the values; `system.devices` only settles ties.
- The circuit diagram is derived from `computeElectrics()`; it never holds data of its own except symbol positions.
  Cable and fuse rules live only in `core/wiring.ts`: current × 1.25 ≤ fuse ≤ ampacity. Manual choices are checked and
  reported, never corrected silently. Name the source when a guide value changes.
- UI text is written in German and wrapped in `tr()` from `src/core/i18n`; the English text goes into
  `src/core/i18n/en.ts`, keyed by the German string (placeholders `{0}`, `{1}` …). Node names in project files stay
  German because planning checks match them (e.g. "Tisch", "Matratze"): create them in German and call `tr(name)`
  where they are displayed. The language is fixed at startup (`?lang=`, else `localStorage` `vanforge.lang`);
  switching reloads the app. `tests/i18n.test.ts` fails when a German literal has no English entry.
- UI state that is not part of the design (toggles, view preferences) goes to `localStorage` under `vanforge.*`,
  not into the project file.
- Render quality "high" (default with a GPU) uses post-processing and soft shadows; software renderers fall back to
  "low". The photo render copies only MeshStandard/MeshPhysical meshes into its own scene; anything that needs a
  custom shader (sky, grids, labels) does not appear in it, so keep visible surfaces on PBR materials.
- Texture scans are CC0 only; add them with `scripts/import-textures.py` and list them in
  `src/assets/textures/README.md`.
- Every vehicle dimension has a status and a source in `src/vehicle/data/*.json`; estimated values are shown in orange.
- Touch screens: a finger never needs a key. Every keyboard or right-button action needs a touch path (long press,
  the selection bar or the menu sheet). The phone layout (`useDevice().compact`) renders the same panels inside bottom
  sheets instead of a second set of editors.
