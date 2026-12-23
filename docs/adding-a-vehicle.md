# Adding a vehicle type

A vehicle type is data, not code. Users without a ready-made type pick "Eigenes Fahrzeug" (`custom-van.json`), choose a
size class and enter their own measurements; "Als mein Fahrzeug merken" makes it the start of every new project.

## Minimum: one JSON file

1. Copy `src/vehicle/data/custom-van.json` to `src/vehicle/data/<id>.json` and change `id`, `name`, `manufacturer`,
   `model`, `variants` (for example wheelbase and roof height) and `defaultVariant`.
2. Register it in `VEHICLE_DEFINITIONS` in `src/vehicle/resolve.ts`.
3. Fill in the measurements. `values` is keyed by variant id; `all` applies when a variant has no value of its own.
   Every value needs an honest `status`, a `tolerance` and, unless it is an estimate, a source in `sources`.
   Never enter an estimate as confirmed, and leave unknown weights empty.
4. Add English texts for new labels and notes to `src/core/i18n/en.ts`.
5. Run `npm test`. `tests/roof.test.ts` builds every type and variant with every build-up.

That is enough for the interior, collision, insulation, substructure, curved ceiling, cladding, weights and costs.

| Key | Meaning |
|---|---|
| `ext.length` | Vehicle length |
| `ext.width` | Vehicle width without mirrors |
| `ext.height` | Vehicle height |
| `ext.wheelbase` | Wheelbase |
| `ext.overhangFront` | Front overhang |
| `ext.overhangRear` | Rear overhang |
| `cargo.floorLength` | Cargo length at the floor |
| `cargo.floorLengthSmartCargo` | Length from rear sill to dashboard (at the floor) |
| `cargo.widthBetweenArches` | Width between the wheel arches |
| `cargo.maxWidth` | Largest cargo width |
| `cargo.maxHeight` | Cargo height in the middle of the roof |
| `door.sideWidth` | Sliding door clear width |
| `door.sideHeight` | Sliding door clear height |
| `door.sideFrontEdgeY` | Sliding door opening: position of front edge (Y) |
| `door.rearWidthBottom` | Rear opening width at the bottom |
| `door.rearWidthTop` | Rear opening width at the top |
| `door.rearHeight` | Rear opening height |
| `door.rearSillHeight` | Rear load sill height (above road) |
| `door.rearPillarDepth` | Depth of the rear pillars into the cargo area (Y) |
| `arch.length` | Wheel arch: length (Y) |
| `arch.height` | Wheel arch: height above cargo floor |
| `arch.centerY` | Wheel arch: centre (Y from rear load sill) |
| `body.wallTaperStartZ` | Wall: start of roof curve (height) |
| `body.roofWidth` | Interior width below the roof |
| `body.roofCrown` | Roof crown: middle higher than roof edge |
| `body.bPillarDepth` | Remaining B-pillar left: depth (Y) |
| `cab.seatBackOffsetY` | Back of the front seats behind the bulkhead plane (Y) |
| `cab.seatWidth` | Front seat width |
| `cab.seatHeight` | Front seat backrest height above cargo floor |
| `cab.benchWidth` | Double passenger bench width |
| `weight.gvw` | Permissible total mass (F.2) |
| `weight.empty` | Kerb weight (G) |
| `weight.axleFront` | Permitted front axle load (field 8.1) |
| `weight.axleRear` | Permitted rear axle load (field 8.2) |

## Suggested build-up

`buildUp` holds the layer thicknesses the vehicle suggests; a variant can override single values. The recipes
themselves ("board on battens + Armaflex", "insulation + felt" …) live in `src/core/buildUps.ts` and work for every
vehicle. Add a recipe there, not per vehicle.

## Roof shape

`src/vehicle/roof.ts` turns the roof into a curve z(x): from the body contour when there is one, otherwise from
`body.roofCrown` (height difference between the middle and the edge). Ceiling layers follow it unless the layer sets
`curved: false`. The curved body is drawn and weighed; straight tilted strips stand in for it in the collision check.

## Optional extras

- **Body contour** (`variants[].contour`): extracted widths per height, registered in `CONTOUR_FILES` in
  `src/vehicle/contour.ts`. Gives fitted wall cladding and collision against pillars and pressed fields.
- **Detailed 3D model** (`variants[].model`): see `src/viewport/vehicleAsset.ts`. Without one the simplified van is
  built from the measurements.
- **Layouts** (`layoutLibrary: true`): set this only when the presets and composer in `src/examples` fit the vehicle.

## Known limits

- Rear doors plus one sliding door on the right. A left-hand or second sliding door is not supported yet
  (`bodyFacts.slidingDoorSide` is only informative).
- One roof curve for the whole length; a roof that changes shape towards the front is simplified.
- The outside of the simplified van keeps its general look and only follows the measured proportions.
