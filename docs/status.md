# Status and roadmap

Current version: see [CHANGELOG.md](../CHANGELOG.md). Project file schema version: 1.

## Done

- **Phase 1 – Foundation:** complete.
- **Phase 2 – Vehicle:** mostly. Data schema with evidence status, Proace City L1/L2 and a template for any panel van,
  measurement assistant, build-ups per zone with a curved ceiling,
  realistic interior from the owner's photos. Contours are still estimated until measured.
- **Phase 3 – Furniture:** mostly. Parametric cabinets, groups, materials, free panel cuts, fasteners, collision check.
- **Phase 4 – Mechanics:** core. Linear and rotary joints, drawers, motion check, day/night positions.
- **Phase 5 – Manufacturing:** mostly. BOM, optimised cut list with offcuts, weight and axle loads, costs (target vs
  actual), power, registration check, build manual PDF with exploded views and assembly steps, screws and fittings
  list.

## Next steps

1. Measure the real vehicle (list in [vehicle-data.md](vehicle-data.md#4-measurements-to-take-measurement-assistant))
   and enter the values in the measurement assistant.
2. Test save/open (acceptance test A) and calibration (D) in the Windows app UI.
3. Assembly mode (phase 5): the order per piece of furniture, exploded views and a 2D step player exist
   (`core/assembly.ts`, `ui/AssemblyViewer.tsx`, PDF manual). Next: the same stages as an animation in the 3D
   viewport, and custom order/notes per stage stored in the project.

4. More vehicle types ([adding-a-vehicle.md](adding-a-vehicle.md)): sliding door on the left or on both sides, sourced
   data for common vans, layouts that adapt to the vehicle (today only the Proace City has any).

## Smart build assistant (roadmap)

The build generator (`core/buildGenerator.ts`, dialog "Generator") is step 1: requirements → three measured, scored
and checked concepts. It ranks the presets together with layouts the composer (`examples/composer.ts`) builds from kit
furniture for the requirements: three floor plans (comb pull-out over the rear kitchen, rear bed + cross bench, rear
bed + longitudinal bench) × sofa depth × equipment package ("fest"/"mobil"), sizes derived from body height and dog.
A concept is viewed in 3D first (store `preview`, `ui/ConceptPreview.tsx`), then kept as a project version, applied or
dropped; the proposals of the session live in `state/generator.ts`.
The engine stays deterministic; an AI may later propose changes, but geometry and checks always come from the engine.
Planned next steps, in this order:

1. **Parametric furniture kit:** done (`core/furnitureKit.ts`, dialog "Werkbank"). Six types (pull-out slatted
   bed, storage bench, wheel-arch cabinet, cooler pull-out, rear kitchen, camping module); parameters regenerate all
   parts, the bed computes beams from load and slat section and checks pull-out deflection and bearing. The generator
   composes layouts from kit types (done). Next: more floor plans (raised bed with a garage of camping modules,
   wheel-arch cabinets, cooler pull-out under a higher bed) and a value for windows/ventilation in the scoring, so
   the "fest" package is not judged by its cost alone.
2. **Storage analysis:** done: `core/storage.ts`, panel "Stauraum" (heat map, compartments, reach by day and
   night, unused cavities with suggestions).
3. **Dynamic function check:** also check the day ↔ night conversion animation (moved parts, not only joints) along
   its path; access to the cab at night; service openings.
4. **Inventory planning:** done: `core/inventory.ts`, tab "Inventar" (items saved in `planning.inventory`,
   packed into the reachable storage, reasons for items that fit nowhere). Next: feed the packed items into the
   weight and axle-load calculation instead of the fixed load entries; let the generator score concepts by how much
   of the inventory they take.
5. **AI build advisor:** done (`core/advisor.ts`, chat option "Ausbauberater", `ui/AdvisorPreview.tsx`). The model
   answers with a fenced `vanforge` JSON block of operations (move, rotate, resize, setParams, addFurniture, delete,
   rename, setMaterial); the engine validates them, applies them to a copy and measures before/after (collisions,
   storage, floor, weight, bed, everyday test). Preview in the store (`preview`), accept = one undo step; saving and
   autosave keep the pre-preview project. Offline planning review without AI. Next: several variants side by side,
   ops for joints/modes and drawers of cabinets, letting the advisor read the storage analysis.
6. **Everyday simulation:** done (`core/everydayTest.ts`, panel "Alltagstest", figures in `viewport/EverydayFigures.tsx`).
   Day, night, cooking and dog scenarios place scale figures by rules (seat cushions facing the table, sleepers side by
   side on the mattress, cook outside at the kitchen, dog on its place) and check seats, headroom, bed length and
   width per person, getting out at night, the way to the cab, working height, water and cooler reach, and the dog's
   lying, standing, turning and getting in. Figures are display only; they never take part in collision. Next: walk
   paths (moving figures through the van), a seated figure at the hob for inside kitchens.
7. **Build comparison:** done (`core/versions.ts`, Planning → "⇄ Varianten"): named versions in the project file,
   measured with the generator engine and the cost planner, weighted scores, strengths/weaknesses.
   **Cut optimisation and step-by-step build manual:** done (multi-strategy packing with offcuts in
   `core/cutlist.ts`; `core/assembly.ts` for stages, exploded offsets and isometric drawings; screws and fittings list
   in `core/instructions.ts`; manual pages in `io/pdf.ts`). Next: drilling templates 1:1 for placed fasteners and
   hinge/slide positions, exploded view in the 3D viewport.
8. **Cost planner and weight manager:** done (`core/costs.ts`, Planning → "€ Kosten"; `lateralBalance`/`savingIdeas`
   in `core/weight.ts`). Next: own prices per material in the UI (data model exists), receipts as attachments.
9. **Electrics planner:** first version done (`core/wiring.ts`, `core/electrics.ts`, `core/schematic.ts`, Planning →
   "⚡ Elektrik"). Batteries, inverters and chargers are placeable products linked to the plan
   (`core/electricDevices.ts`). Solar modules go onto the roof
   (`core/roofMount.ts`). Next: cable lengths from routes in the 3D model, free extra
   circuits (several fuse boxes, second solar array), 48 V, 230 V circuit details.
10. Later: product library with real dimensions and prices, insulation planner.
   A community library is not planned (no server; the repository is private).

## Open work (not implemented, no placeholder buttons)

| Area | Open |
|---|---|
| Vehicle | Measured contours (the L2 contour is model-based, estimated); import of user STL/OBJ/point clouds as reference incl. registration; measured sliding-door path; seat adjustment ranges |
| Collision | Narrow phase against arbitrary meshes (e.g. three-mesh-bvh); computation in a web worker |
| Placement | Snap to faces/edges/corners, align to furniture/vehicle surfaces, distance dimensions |
| Sketches | Edit dimensions afterwards, move points, arcs, snap to furniture edges, DXF export of sketches |
| Geometry | Cylinders, tubes, profiles, bevel cuts, CSG |
| Mechanics | UI for custom joints (flaps open up or down; side-hinged doors are missing); mouse drag only for linear slides |
| Groups | Reusable group library across projects; mirroring creates no left/right variants |
| Assembly | Exploded view and assembly animation in the 3D viewport (2D isometric player and PDF exist), drilling templates |
| Material | Editor for custom materials and prices in the UI (data model exists) |
| Export | STL, OBJ, dimensioned views; STEP only with a real CAD kernel |
| Project | Opening a project by double-clicking the file (association registered, start argument not yet read) |

## Known limitations

- Detailed vehicle model: ~1.1 M triangles and ~1,300 draw calls incl. shadows (browser variant ~450–530); no draw
  call merging yet, because doors and component groups must stay separate. Wheels sit ~27 mm below the app ground.
  Presets and older projects keep the nominal box collision (they were designed against it); new projects use the
  model contour. Wall cladding follows the model contour in both cases (recesses detected, pieces stepped where the
  wall steps, felt as flat strips rather than one stretched sheet).
- Collision bodies of the vehicle are simplified boxes (nominal) or stepped boxes from the estimated model contour; many dimensions are ESTIMATED, so "possible conflict" warnings
  near them are intentional until measured.
- Joint values (drawer open/closed) are UI state and create no undo step.
- The motion check runs on the main thread; many drawers with a fine step size can stall the UI briefly.
- Measuring lines (Zollstock) are session-only: they are not saved with the project and are not undoable.
- No in-app auto-update: the repository is private, the Tauri updater would need a public update source and a signing
  key.
- The Gemini chat cannot work inside the claude.ai artifact (external requests are blocked there).
- Software rendering (no GPU): the workshop is off by default and the render resolution is reduced. `?hq` forces full quality.
