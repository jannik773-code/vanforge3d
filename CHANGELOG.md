# Changelog

All notable changes to VanForge 3D are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). While the version is `0.x`, minor versions may change the UI freely,
but project files (`.vanforge`, schema version 1) stay backward compatible.

## [Unreleased]

### Added
- **Legal notice, privacy policy, terms and licenses.** A new *Rechtliches* dialog (links in the status bar, the
  info dialog and the phone menu; direct links `#impressum`, `#datenschutz`, `#nutzung`, `#lizenzen`) in German and
  English. The licenses of all bundled libraries are generated from the installed packages on every build. The
  AI chat now says what is sent to Google and links to the privacy policy. VanForge is freeware (`LICENSE`).

### Changed
- **Dropdowns in the parts library.** Long lists no longer stretch the panel: power stations, batteries, inverters,
  furniture, screws and all other groups open as compact floating menus. Parts can still be clicked or dragged into the
  3D view, and search results are listed directly.
- **Softer light in the planning view.** Floor, walls and wheel arches of the empty van no longer wash out to plain
  white, so ribs and edges are readable again. The view stays bright and shadow-free; the photo view is unchanged.
- **Look at generator proposals before keeping them.** "View in 3D" shows a proposal in the van, by day and by night,
  while your own build stays untouched. Only then do you keep it as a variant (Planning → Variants), apply it, or go
  back to the other proposals, which now stay available after the generator is closed.
- **More cautious cable sizes.** Fixed wiring starts at 1.5 mm², cables from 10 mm² are rated lower (50 °C ambient), and
  a circuit no common cable can carry is reported instead of getting a fuse that is too small. Autonomy now follows the
  hourly battery level, so a battery that is too small for one night no longer counts as self-sufficient.
- **Tidied parts library.** Categories sit under three areas (furniture & wood, appliances & equipment, cladding &
  fastening). Bought parts are split into electrics, cooling, cooking & washing up, water, windows & roof hatches, sorted
  by capacity, and show capacity, size, weight and price in one line. "Other device" opens the "New part" dialog, which
  uses the same categories instead of one long list.
- **The "Ausbau" tab is now freely editable.** Floor, walls, ceiling and wheel arches each offer ready-made build-ups
  sized for the vehicle; layers can be added, renamed, moved, deleted and given any material.
- **Nothing is preset for one owner any more.** New projects contain no personal measurements or weights, the
  generator starts without a dog, and the weights of the Proace City are marked as examples to replace.
- **Vehicle models load separately in the browser version.** `VanForge3D.html` shrinks from about 16 MiB to 8 MiB;
  the models sit in a `vehicles` folder next to it and load only when shown. Releases ship both as
  `VanForge3D-Browser.zip`. Without the folder the simplified van is shown with a hint.

### Removed
- **Build-out presets in the library.** The ready-made layouts are no longer offered as presets. The generator still
  uses them as candidates, and saved projects open unchanged. Their names and descriptions no longer carry preset
  numbers or details of one owner's dog.

### Added
- **Cabinet flaps open upwards or downwards.** Click the handle of an overhead cabinet to open and close it, also in
  existing projects. The properties panel sets the direction per flap or for the whole cabinet; a flap stops before it
  hits the roof. Plain cabinets can get a flap as front, and the wheel-arch cabinet has the same choice.
- **Electrics planner for fixed installations** (Planning → Electrics). Switch from "power station" to "fixed system" and
  set battery bank (LiFePO₄/AGM/gel, 12 or 24 V), inverter or combi, solar array with MPPT controller, DC-DC charger
  and shore power, or start from one of three templates. VanForge calculates current, cable cross-section, fuse and
  voltage drop of every circuit, warns about unsafe manual choices and mismatched devices, and lists the parts to buy.
- **Batteries, inverters and chargers as parts.** 25 devices with manufacturer data in the library, recognisable in 3D.
  Planning → Electrics → System links them to the plan: choose or let VanForge suggest a device, put it in the van, or
  adapt the plan to what is already there. Devices in the van count towards weight, axle loads and cost.
- **Solar modules on the roof.** Five modules in the library; VanForge arranges them on the roof of the chosen vehicle
  around roof vents and other modules, says when they do not fit, and shows roof weight and new vehicle height. They
  count towards weight, axle loads and cost and get a step in the build manual.
- **Circuit diagram**, drawn from the calculated circuits: click a cable or device to change length, cross-section and
  fuse, drag symbols to rearrange them, export as PDF (with cable list, parts and safety rules) or SVG.
- **Refined power calculator:** battery level over a week hour by hour, comparison of the seasons, charging sources
  with time to full, shade losses, time of use per device, appliance suggestions, and the battery and solar size needed.
- **Curved ceiling.** Ceiling layers follow the shape of the roof instead of hanging flat below it, in the 3D view, in
  the collision check, in weight and in the build manual. Headroom is shown for the middle and the roof edge.
- **Roof substructure like the floor's:** battens with Armaflex in between, lengthwise or across, with cut pieces in
  the bill of materials and a step in the build manual.
- **Vehicle types.** Besides the Toyota Proace City there is a template for any panel van in three sizes (rounded
  starting values, to be measured). A vehicle can be named and remembered as the start of new projects.
- **Website build for Cloudflare (Pages or Workers static assets).** `npm run build:pages` produces the site (`index.html` plus headers); a
  `release` branch, moved by stable tags or the *Publish website* workflow, decides what goes live, so changes on
  `main` don't reach the website before a release. See `docs/website.md`.
- **Wall cladding fits the wall.** The felt + wood inlay preset, "clad wall fields" and "clad whole side walls" now
  follow the actual wall of the van model instead of a flat wall: the inlays sit in the detected recesses, felt and
  Armaflex hug pillars, rims and the roof taper, nothing floats in front of the wall or reaches into the body.
  Service covers grow over vents and connectors behind them. Vans without a model contour keep the estimated fields.
- **Detailed Toyota Proace City L2 model** (reconstruction from photos/video, not a scan or OEM CAD) replaces the
  simplified van: browser quality by default, "Detail" with outer skin as option, simple model as fallback.
  Component groups (walls, roof, rear, sliding door, rear doors, arches, cab, wiring, roof rack, outer skin) can be
  hidden one by one; floor and wheel arches stay visible. Doors open with their animation (sliders 0–100 %).
  Datum markers check the scale (1,229 mm between the arches, 2,167 mm floor length), a slice shows the space at a
  chosen height, a table lists the narrowest/typical/widest width per height, and the selection panel shows the
  distance to the walls and the roof. New projects collide against the model contour (pillars, pressed wall fields,
  roof bows, arches); wiring and vent zones give warnings; pull-outs that only open with the doors open are flagged.
  Measured widths per height correct the contour. All model values are marked as estimated.
- **Phone and tablet use (touch).** On a phone the browser version switches to a compact layout: the 3D view fills
  the screen, library, properties and a menu with all tools open as bottom sheets, and a bar for the selection offers
  rotate 90°, duplicate, focus, delete and a height switch. Gestures: one finger turns the view, two fingers zoom and
  pan, a tap selects, press and hold then drag moves furniture or pulls a drawer (with the height switch: up and
  down). Phones render at a lower pixel ratio without post-processing and contact shadow, start without the workshop
  hall and the dimension labels, and the portrait view steps back so the whole van fits. Added to the home screen
  (Safari: Share → Add to Home Screen) the app opens full screen with its own icon.
- **Build manual with step-by-step assembly** (Planning → "Bauanleitung"). Every piece of furniture gets numbered
  positions and an assembly order in stages (base, frame, sides, dividers, back, shelves, top, fittings, drawers,
  fronts, handles, cushions, appliances). A player shows the exploded view with position balloons and then each
  stage as an isometric drawing: earlier stages assembled, the new parts highlighted and flying in, later ones pale;
  play/pause or step through. Parts list per piece with positions, part numbers, dimensions and material. A screws
  and fittings list collects placed fasteners (exact count, pack size), modelled fittings (slides, hinges, handles)
  and the estimated consumables of every build step. The PDF is now a build manual: per piece an exploded drawing,
  the parts table and every stage with its drawing, plus the screws and fittings list.
- **Better cut optimisation:** the cut plan tries twelve combinations of piece order and placement rule and keeps
  the one with the fewest sheets and the largest reusable rest piece. Offcuts (from 10 cm wide) are drawn dashed with
  their size on the plans, in the app and in the PDF.
- **Project versions and build comparison** (Planning → "⇄ Varianten"). Save the current build as a named version
  (stored in the project file, loading a preset keeps them), load a version back (Ctrl+Z undoes it) and compare any
  versions with the current state side by side: top view by day and night, weighted scores (same criteria and
  weights as the generator), key figures (storage litres, bed, headroom, free floor, weight, target cost, conversion
  steps, panels), collision/motion/function checks, and per build its strengths and weaknesses. Best values are
  highlighted; changing a weight re-ranks instantly. Share links leave the versions out.
- **Storage & inventory panel** ("Stauraum" in the toolbar, key H). The storage analysis measures the build on a
  4 cm grid in day and night mode: storage in litres per compartment, how it is reached (drawer, flap, lid, open
  side), what is deeper than arm's reach or has no access at all, what the made bed blocks at night, drawers that
  cannot open, and unused cavities (beside wheel arches, behind furniture, under the roof) with a suggestion what to
  build there. A heat map in the 3D model shows well used (green), optimizable (orange) and wasted (red) space; a click
  on a suggestion or compartment highlights it. The inventory lists the things you take along (size, weight, how
  often, needed at night, upright, soft); the default list fits two people, Mika and summer trips. VanForge suggests
  where each item goes – daily things in drawers near the opening, night things where the bed does not block them,
  heavy things low – shows the items as boxes in the model and says why an item fits nowhere (too big for every
  compartment, compartments full, or which unused cavity would take it). Cooler, power station and water canister
  count as built in when they are in the model. The inventory is saved in the project file.
- **AI build advisor in the editor** (KI-Chat). With "Ausbauberater" switched on, Gemini knows the ids, kit
  parameters and materials of the build and may answer with a proposed change (move, rotate, resize, change kit
  parameters, add kit furniture, delete, rename, change material). VanForge applies it to a copy, shows it as a
  preview in the 3D view with a before/after table measured by its own engine (collisions day + night, storage, free
  floor, build weight, bed, everyday test) and lets you accept (one undo step) or discard it. The model never writes
  geometry: parts come from the kit generator, and operations on generated parts are refused. New check button "✓"
  in the chat: a planning review computed by VanForge alone, without AI and without internet.
- **Everyday test** ("Alltagstest" in the toolbar). Plays through four situations with scale figures of the travellers
  (body height from the generator, companion height and the dog's shoulder height adjustable) and Mika as a collie:
  **day** (seats, headroom when seated, eating at the table, room to move, dog's day place, doors), **night** (both
  sleepers stretched out, width per person, sitting up in bed – naming the locker or table in the way, getting out at
  night, reaching the cab, dog's night place), **cooking** (kitchen pull-outs extend and the doors open, the cook stands
  behind the van or at the sliding door; working height above the ground, space above the hob, water and cooler within
  reach) and **dog** (lying stretched out by day and night, standing up, turning, getting in and out alone with jump
  height, fresh air, bowl and food). Each check says what it measured; the view switches to the scenario's mode.
- **Build generator composes new layouts from the workbench furniture.** Instead of only ranking the 18 presets, the
  generator now also builds layouts from the kit for your requirements: a crosswise comb pull-out bed over a rear
  kitchen, a fixed rear bed with a cross bench and infill boards, or with a longitudinal bench. Bed length follows
  body height, the sofa depth follows the pull-out overlap, the dog's mat follows its lying length; each comes with a
  "fixed" (windows, roof vent, shore power, cooler) and a "mobile" equipment package (no cut-outs, solar case – the
  budget variant). Costs are counted on the model's parts. Every composed layout passes the collision, motion and door
  checks like a preset; "Apply and edit" loads it with all furniture editable in the workbench. With a tight budget
  the generator no longer ends up with presets 5 and 11 only.
- **Cost planner** (Planning → "€ Kosten"): budget, an automatic estimate from the model (sheet materials in whole
  sheets from the cut plan, other materials by area, products, slides and handles, screws in packs, insulation and
  cladding layers by area; reference prices where a material has no own price), manual target items for what the
  model does not contain (electrics, vehicle work, tools) and the real expenses with date. Target vs actual per
  category, money left, a forecast (per category the higher of target and actual) and a CSV export.
- **Weight manager** (Planning → "Gewicht & Achslast"): left/right balance of the build with its off-centre distance,
  and ideas to save weight, largest first (e.g. birch furniture panels → poplar, with a one-click switch).
- **Workbench with a parametric furniture kit** ("Werkbank" in the toolbar, or the library section "Möbelbaukasten").
  Six complete furniture types – pull-out slatted bed (comb pull-out), storage bench, wheel-arch cabinet, cooler
  pull-out, rear kitchen and removable camping module – are set up in their own window with exact dimensions (0.5 mm
  steps). Every change regenerates all parts: slats, cross beams, support feet, notches, grip holes and drawers. The
  window shows dimensioned top, side and front views on mm grid paper (closed and pulled out), calculated values
  (lying area, pull-out travel, headroom, storage litres, wood weight) and the cut list of the piece. For the bed, the
  number of cross beams follows load and slat section, and the pull-out slats are checked for deflection and bearing
  length (guide values, not a structural check). "Take dimensions from the vehicle" fills in clear widths and the
  wheel arch. Kit furniture stays editable: "Edit in the workbench" in the properties panel.
- **Build generator** ("Generator" in the toolbar). Enter who travels (1 or 2 people, body height), the dog (name,
  lying length), bed system and width, material budget, whether holes in the body or a roof tent are acceptable, and
  how much each criterion matters (storage, sleeping comfort, dog comfort, room to move, low weight, easy conversion,
  cost). The generator measures every checked layout on its 3D model – covered storage volume in litres, bed size,
  headroom, free floor, weight, conversion steps, the dog's day and night places, cooler box access – ranks them with
  your weights and proposes three concepts with different bed systems, each with a top view by day and night, scores,
  key figures and a function check (no collisions, bed and drawers move freely along their whole path, doors clear,
  bed long and wide enough, sitting height, dog places, cooler box, seating group, budget). "Apply and edit" loads a
  concept as a normal, editable project (Ctrl+Z brings the previous build back).
- **Wall cladding preset "felt + wood inlays".** Library (Verkleidung & Dämmung) and Material tab → Wände: the
  recesses between the body ribs stay; Alubutyl patches (~28 % of each field), Armaflex 19 mm in the fields and 6 mm
  around them, 4 mm birch plywood (or poplar) inlays, grey 4-way stretch felt on pillars, edges and wheel arches,
  removable service covers low on the walls (rear ones with a black vent grille). Fixing with M4 rivet nuts or
  U-clips, black countersunk screws and finish washers (new fasteners in the catalogue). Pieces appear in the BOM and
  cut list; an estimated cost breakdown is added to the project notes. Applying it again replaces the earlier build.
- **English user interface.** A language switch in the toolbar (Deutsch/English) translates the whole app: menus,
  dialogs, library, materials, presets and their concepts, bill of materials, cut list, build instructions, planning
  tabs and PDFs. German stays the default; the choice is remembered, and switching reloads the app with the current
  state restored. `?lang=en` in the URL also works. Saved project files are unchanged (part names stay German and are
  translated on display).
- **Photo render** ("Foto rendern"): progressive path tracing of the current view (three-gpu-pathtracer) with real
  indirect light, soft shadows and reflections; save the result as PNG.
- **Photographed surface textures**: CC0 PBR scans (ambientCG) with colour, normal and roughness maps for wood,
  plywood, felt, fabrics, leather, cork, stone, metal, plastics and Armaflex; tinted to the chosen material colour.
- **Graphics quality** setting (automatic / high / fast), remembered locally.
- **Zollstock (measuring tool, key M or toolbar "📏 Zollstock")**: click a start and an end point to draw a measuring
  line drawn like a folding rule in 10 cm links, with the length in mm and cm and ΔX/ΔY/ΔZ. Points snap to corners,
  edge midpoints, edges and the ends of other lines; Shift keeps the line parallel to an axis, Alt turns snapping off.
  Lines stay visible after leaving the tool and can be removed one by one or all at once (they are not saved).
- **Six storage presets (7–12)** that use every small gap as storage and plan Mika's (the collie's) place by day and
  by night: slim lockers in the roof taper, a roof shelf above the passage to the cab, a luggage net in the cab, felt
  wall pockets, a tall pharmacy pull-out behind the driver's seat (8), a roll-up slatted base instead of a pull-out
  (10), a hole-free modular variant (11) and a podium with cross drawers into the sliding door (12). Mika sleeps on a
  bridge over the passenger footwell; tests check the size of and the headroom above both of Mika's places.
- **Six summer presets (13–18)** for trips where you live outside and only sleep in the van: raised bed with a garage
  and a cave for Mika underneath (13), kitchen pull-out into the sliding door with a flip-up foot part (14), roof tent
  with the cargo area as storage and Mika's room (15), Mika's folding transport box with crates on an aluminium frame
  (16), kitchen box and awning for living outside (17) and a bed half that flips up into a sofa backrest with a lane
  for Mika (18). Every one has a compressor cooler box that opens by day and at night; tests check the cooler access,
  Mika's places and the seating group for the camper registration.

### Fixed
- Detailed vehicle model: closed rear doors now sit flush in rounded rear corners (the side skins used to end 13 cm
  short, so the doors looked ajar and the frame cut through the tail lamps), door edges are closed and their tops
  follow the roof curve, the sliding door shows 4–5 mm panel gaps instead of 18–46 mm slits, and the overhead shelf
  in the cab is a moulded tray along the headliner instead of a box poking through it.
- Workbench rear kitchen: neighbouring drawer fronts no longer overlap by 11 mm (they blocked each other in the motion
  check); fronts between two columns now share the divider.
- Motion check: loose cushions on a lid no longer block it (they are lifted off), and parts that only exist in one
  mode no longer block the day ↔ night conversion when the mode is set on their group instead of the part itself.
- Presets 10–12 now get the project name "Ausbau: …" like presets 1–9 (the preset number prefix was only stripped
  for one-digit numbers).

### Changed
- **Workshop instead of the nature scenery**: the van now stands in a small, tidy workshop (workbench with pegboard
  and tools, shelving, plywood sheet rack, tool trolley, sectional door, LED ceiling lights) instead of the meadow,
  forest and lake. It is lit evenly and without any shadows, also in night mode. Walls hide themselves when the
  camera orbits out of the hall, so the view always looks into the room. Toggle "Werkstatt" (key L).
- **Bright, shadow-free planning view.** Inside the van everything is evenly lit again: shadowless fill lights
  along the roof and in the cab, stronger sky fill, sun/moon shadows only in the photo render, lighter ambient
  occlusion and vignette. A soft contact shadow under the van keeps it grounded. Textures are unchanged.
- Viewport rendering: HDRI image-based lighting in the studio, ambient occlusion (N8AO), soft contact-hardening
  shadows, filmic tone mapping, bloom and SMAA; furniture without CAD outlines in high quality (outlines stay for
  selection and conflicts).
- Procedural finishes now produce normal and roughness maps instead of bump maps.
- New toolbar: two compact rows with icons, segmented controls for day/night, tools and side panels, visibility
  chips; floating glass panels in the viewport.
- **Calmer close-range camera:** the mouse wheel zooms towards the cursor and slows down in front of surfaces instead
  of diving through them; pressing a mouse button puts the orbit pivot on the surface in the middle of the view, so
  looking around up close no longer swings the camera far away. Rotation and WASD speed scale with the distance,
  WASD accelerates and brakes smoothly, and the camera stays above the ground and the van floor.
- **Keyboard zoom:** hold R to zoom in and F to zoom out (Shift = faster). Rotating the selection by 90° moves from
  R to X (Shift+X = −90°), focusing the selection from F to G.

## [0.2.0] - 2026-12-14

First tagged release. Bundles everything built since 0.1.0 (pull requests #1–#12).

### Added
- **Panel cutting** (#11): free outline with corner radii and cut-outs for any panel (`PartNode.cut`), contour-aware
  collision, contours in the cut list/PDF, SVG/DXF templates. Library section "Verkleidung & Dämmung": wall-field
  cladding, full wall lining with wheel-arch notch, Armaflex sheets (3/6/12/19 mm) glued to the body
  (`PartNode.mount = "body"`), Armaflex m² per thickness in the status bar and BOM.
- **Fasteners** (#12): screws, rivets, rivet nuts etc. placed by click, true to scale in 3D, counted in the BOM with
  pack recommendations (`PartNode.fastenerId`, `src/core/fasteners.ts`).
- **Realistic cargo interior** (#10, #9): bare embossed wall panels with centre ribs, punch-hole pattern, cable harnesses,
  vent grille, corrugated roof with bows, D-rings, cab seats and double bench, headliner; floor pan closed from below.
- **Floor build-up** (#7): floor board rests on battens with Armaflex in between (`BuildLayer.battens`), notched at the
  wheel arches.
- **Materials** (#6/#8): 176 materials with procedural finishes and bump maps, swatch picker, "Material" tab for walls,
  ceiling, floor and arches.
- **Six build presets** with day/night mode, plus a day/night conversion editor and animation (`project.modeAnimation`).
- **Photoreal vehicle and nature scenery**: new body model, HDRI lighting, meadow, forest, lake; night mode switches the UI
  to dark; "Außen" view and photo view; windows that open and move with the doors.
- **Planning dialog** (#4): live weight and axle loads, power planner, cut list (MaxRects, CSV/PDF), camper registration
  check, build-instructions PDF, share link (`#vf-…`) and self-contained viewer file.
- **Gemini chat side panel** using the user's own API key (browser file and desktop app only).
- **Browser build** (#3): the whole app as one offline HTML file (`npm run build:web`), File System Access API saving.
- **Drawer editor and templates**, collision toggle (key K), millimetre-paper grid (#1).
- Library categories are collapsible and searchable (#5).
- Autosave on every change with automatic restore; view preferences persisted locally.
- Mac universal `.dmg` build in CI.

### Changed
- Furniture is moved with the right mouse button (Ctrl/Shift + right drag = vertical); no translate gizmo.
- Project and vehicle settings moved to the toolbar; left tabs are Library | Material | Build.
- Installers are published to GitHub Releases instead of workflow artifacts (storage quota).

## [0.1.0] - 2026-12-08

### Added
- Phase 1 foundation: Tauri 2 shell, React 19 + TypeScript (strict), React Three Fiber scene, zustand store, undo/redo,
  atomic save with `.bak`, rotating autosave and crash recovery.
- Toyota Proace City vehicle definition (L1/L2) with evidence status per dimension, measurement assistant, build layers.
- Parametric cabinets with fixed outer dimensions, drawers on telescopic slides, motion check along the full travel.
- SAT collision check with exact penetration depth, BOM with CSV export, JSON and GLB export.
- Sketch tool, WASD camera, sliding and rear doors, body transparency slider, purchased parts catalogue.

[Unreleased]: https://github.com/jannik773-code/vanforge3d/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/jannik773-code/vanforge3d/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/jannik773-code/vanforge3d/releases/tag/v0.1.0
