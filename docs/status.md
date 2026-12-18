# Status and roadmap

Current version: see [CHANGELOG.md](../CHANGELOG.md). Project file schema version: 1.

## Done

- **Phase 1 – Foundation:** complete.
- **Phase 2 – Vehicle:** mostly. Data schema with evidence status, Proace City L1/L2, measurement assistant, build layers,
  realistic interior from the owner's photos. Contours are still estimated until measured.
- **Phase 3 – Furniture:** mostly. Parametric cabinets, groups, materials, free panel cuts, fasteners, collision check.
- **Phase 4 – Mechanics:** core. Linear and rotary joints, drawers, motion check, day/night positions.
- **Phase 5 – Manufacturing:** partly. BOM, cut list, weight, power, registration check, build instructions PDF.

## Next steps

1. Measure the real vehicle (list in [vehicle-data.md](vehicle-data.md#4-measurements-to-take-measurement-assistant))
   and enter the values in the measurement assistant.
2. Test save/open (acceptance test A) and calibration (D) in the Windows app UI.
3. Assembly mode (phase 5): `AssemblyStep { parts, from, to, duration, description, fasteners, tools, dependsOn }` in
   `src/core/model.ts`, order suggested by the cabinet generator (bottom → sides → back → top → slides → drawers),
   timeline with play/pause/scrubbing in a new `src/ui/AssemblyPanel.tsx`.

## Open work (not implemented, no placeholder buttons)

| Area | Open |
|---|---|
| Vehicle | Measured contours (the L2 contour is model-based, estimated); import of user STL/OBJ/point clouds as reference incl. registration; measured sliding-door path; seat adjustment ranges |
| Collision | Narrow phase against arbitrary meshes (e.g. three-mesh-bvh); computation in a web worker |
| Placement | Snap to faces/edges/corners, align to furniture/vehicle surfaces, distance dimensions |
| Sketches | Edit dimensions afterwards, move points, arcs, snap to furniture edges, DXF export of sketches |
| Geometry | Cylinders, tubes, profiles, bevel cuts, CSG |
| Mechanics | UI for custom joints (hinges/flaps); mouse drag only for linear slides |
| Groups | Reusable group library across projects; mirroring creates no left/right variants |
| Assembly | Assembly mode, assembly animation, exploded view |
| Material | Editor for custom materials and prices in the UI (data model exists) |
| Export | STL, OBJ, dimensioned views; STEP only with a real CAD kernel |
| Project | Opening a project by double-clicking the file (association registered, start argument not yet read) |

## Known limitations

- Detailed vehicle model: ~1.1 M triangles and ~1,300 draw calls incl. shadows (browser variant ~450–530); no draw
  call merging yet, because doors and component groups must stay separate. Wheels sit ~27 mm below the app ground.
  Presets and older projects keep the nominal box collision (they were designed against it); new projects use the
  model contour. The cladding preset still uses nominal wall fields.
- Collision bodies of the vehicle are simplified boxes (nominal) or stepped boxes from the estimated model contour; many dimensions are ESTIMATED, so "possible conflict" warnings
  near them are intentional until measured.
- Joint values (drawer open/closed) are UI state and create no undo step.
- The motion check runs on the main thread; many drawers with a fine step size can stall the UI briefly.
- Measuring lines (Zollstock) are session-only: they are not saved with the project and are not undoable.
- No in-app auto-update: the repository is private, the Tauri updater would need a public update source and a signing
  key.
- The Gemini chat cannot work inside the claude.ai artifact (external requests are blocked there).
- Software rendering (no GPU): scenery is off by default and the render resolution is reduced. `?hq` forces full quality.
