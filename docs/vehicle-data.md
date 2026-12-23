# Vehicle data: Toyota Proace City (HSN 5013 / TSN AOM)

Last checked 2026-12-08. Machine-readable in `src/vehicle/data/toyota-proace-city.json` (every value with status,
source, tolerance and variant). Status labels in the app are German: BESTÄTIGT (confirmed), GEMESSEN (measured),
ABGELEITET (derived), GESCHÄTZT (estimated), UNBEKANNT (unknown).

## 1. Identification

| Item | Result | Status |
|---|---|---|
| HSN 5013 | Toyota | derived |
| TSN AOM | An insurance type-class database maps 5013/AOM to "Proace City Doppelkabine L2 1.5 D-4D, 96 kW" | derived, **not official** |
| Panel van or crew cab | **Panel van** with driver seat and double passenger bench (owner, 2026-12-08) | measured (owner) |
| L1 / L2 | **L2**: registration field 18 = 4,753 mm | confirmed (registration) |
| Weights | Example F.2 = 2,400 kg, G = 1,505–1,692 kg (upper end = smallest payload). Differs per vehicle: users enter their own registration values | estimated |
| Axle limits | Example 8.1 = 1,200 kg front, 8.2 = 1,400 kg rear; empty axle split 60 % front is estimated until weighed | estimated |

## 2. Confirmed manufacturer data (panel van)

Source: Toyota Deutschland GmbH, "Toyota Proace City – Preise & Fakten", art. no. M2PROC+PA, 2022-02-01, p. 22–25.

| Dimension (mm) | L1 | L2 |
|---|---|---|
| Overall length | 4,403 | 4,753 |
| Width without mirrors | 1,848 | 1,848 |
| Height | 1,796–1,860 | 1,812–1,860 |
| Wheelbase | 2,785 | 2,975 |
| Overhang front / rear | 892 / 726 | 892 / 886 |
| Max. cargo floor length (without Smart Cargo) | 1,817 | 2,167 |
| Max. cargo floor length with Smart Cargo | 3,090 | 3,440 |
| Cargo length at mid height | 1,525 | 1,875 |
| Width between wheel arches | 1,229 | 1,229 |
| Max. cargo width (one sliding door) | 1,630 | 1,630 |
| Max. cargo height | 1,200–1,270 | 1,200–1,271 |
| Sliding door clear width / height | 641–675 / 1,072 | 641–675 / 1,072 |
| Rear opening width bottom / top / height | 1,241 / 1,087 / 1,196 | 1,242 / 1,087 / 1,196 |
| Rear sill height | 547–625 | 560–617 |

For ranges the app uses the smaller (conservative) value and shows the range. Data is for model year 2022; whether the
2024 facelift changed interior dimensions has **not** been checked.

## 3. Not documented (must be measured)

Marked ESTIMATED (orange) with tolerance in the app:

- Wheel arch: length (850 ± 150 mm), height (300 ± 80 mm), position (centre ~790 mm from the rear sill, ± 100 mm)
- Wheel arch overhang 200.5 mm per side: derived from (1630 − 1229) / 2 assuming symmetry
- Position of the sliding-door opening along the vehicle
- Wall curvature and roof taper, rear pillar depth, remaining B-pillar after removing the partition
- Front seat position/height, cab floor, dashboard (position derived from the Smart Cargo length)
- Floor ribs, lashing points and threaded points: partly modelled from the owner's photos, not measured

Not used: original Toyota/Stellantis CAD data (not freely available; commercial models not downloaded for licence
reasons). Body builder guides require registration. Sister vehicles (Citroën Berlingo, Peugeot Partner, Opel Combo,
platform EMP2/K9) very likely share the body, but their data is only used once identity is proven.

## 4. Measurements to take (measurement assistant)

1. Wheel arches left/right: start and end (distance from rear sill), height above floor, inner edge to centre line.
2. Sliding door: distance rear sill → rear and front edge of the opening.
3. Interior width at 100, 500, 900 and 1,100 mm height at 3 positions along the length.
4. Interior height at the centre at 3 positions.
5. Rear pillars: depth into the cargo area.
6. Back of the front seats (rearmost position) relative to the partition plane.
7. Lashing points: X/Y positions.

Each entered value gets status MEASURED with a timestamp; geometry and collisions are recomputed immediately.

## 5. Detailed 3D model (asset `proace-city-l2` v1.0)

Source: `assets/vehicles/proace-city-l2/v1.0` (unchanged delivery, see its README). It is a **manual procedural
reconstruction from photos and video**: no scan, no OEM CAD. The app keeps three kinds of values apart and shows
them side by side (vehicle panel → "Maße nach Herkunft"):

| Kind | Examples | Status |
|---|---|---|
| Manufacturer nominal (Toyota EU newsroom, price list) | floor length 2,167, width between arches 1,229, max width 1,630 (one sliding door), max height 1,200–1,270, rear opening 1,241/1,087 × 1,196, sliding door 675–759 × 1,072, wheelbase 2,975 | documented, not measured on this van |
| Owner's approximations | local width ~1,400, between arches ~1,220, height ~1,250 | rough tape measure |
| Model (visual estimate) | wall half-widths per height, pillars, pressed fields, roof bows ~1,080, ceiling 1,110–1,251, arch envelope y 368–1,164 × z 330, door angles 95°, sliding travel 780 mm | ESTIMATED |

The model is scaled so that the datums match the nominal values (floor 2,167 and arch gap 1,229 exactly). Everything
else is estimated. Known disagreement: the modelled sliding-door opening is narrower than the nominal 675–759 mm.
The runtime copies carry a few shape corrections (`scripts/vehicle-model-fixes.mjs`, listed per variant in
`src/assets/vehicle/manifest.json`): closed rear corners and door edges, door tops following the roof curve, 4–5 mm
sliding-door gaps and a moulded overhead shelf. They are cosmetic; the contour is still extracted from the unchanged
source file. Mounting holes in the model are illustrative and are **not** drilling positions. Service zones (wiring looms, vents,
PDC control unit) are estimated positions and only produce warnings.

Before cutting, drilling or any structural work, take real measurements and templates and have the work checked.
Measured widths per height (`body.widthAtZ*`) shift the contour at that height; `cargo.maxHeight` shifts the ceiling.
