// Extracts a conservative interior contour (free half-width per height and station, ceiling height, service zones)
// from the vehicle reference model. The result is committed as src/vehicle/data/proace-city-l2-contour.json and is
// the only way the rendering asset feeds planning: collision code never reads the GLB itself.
//
// Usage: node scripts/extract-vehicle-contour.mjs [path/to/Proace_City_L2_Detailed.glb]
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Box3, Mesh, Raycaster, Vector3 } from "three";
import { acceleratedRaycast, computeBoundsTree } from "three-mesh-bvh";

Mesh.prototype.raycast = acceleratedRaycast;

const ASSET_DIR = "assets/vehicles/proace-city-l2/v1.0";
const src = process.argv[2] ?? `${ASSET_DIR}/Proace_City_L2_Detailed.glb`;
const OUT = "src/vehicle/data/proace-city-l2-contour.json";
const buf = readFileSync(src);
const sha256 = createHash("sha256").update(buf).digest("hex");

// Sampling grid in vehicle millimetres (X right, Y forward from the rear sill, Z up from the raw floor)
const STATIONS = range(25, 2175, 50); // cargo floor length 2167 mm
const HEIGHTS = range(25, 1225, 25);
const ROOF_X = range(-700, 700, 50);

// Illustrative mounting holes and access apertures are decals on the panels, not boundaries
const DECAL = /mount_(hole|slot)|access_hole|service_aperture|service_slot/i;

function range(a, b, step) {
  const out = [];
  for (let v = a; v <= b + 1e-6; v += step) out.push(v);
  return out;
}

/** Vehicle mm -> glTF metres (Y up, -Z forward) */
const g = (x, y, z) => new Vector3(x / 1000, z / 1000, -y / 1000);

const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "", resolve, reject));
const scene = gltf.scene;
scene.updateMatrixWorld(true);

const meshes = [];
scene.traverse((o) => {
  if (!o.isMesh) return;
  o.geometry.computeBoundsTree = computeBoundsTree;
  o.geometry.computeBoundsTree();
  meshes.push(o);
});
const pick = (pred) => meshes.filter((m) => !DECAL.test(m.name) && pred(m.userData.component_group ?? "", m.name));

// Side boundary: inner pressings, pillars, rear portal, B-pillars. Wheel housings are excluded on purpose
// (they come from the measured arch values) and so are service parts (separate keep-clear zones).
const sideLeft = pick((grp, n) => grp === "02_LEFT_INNER" || grp === "05_REAR_PORTAL" || n === "B_pillar_-1");
const sideRight = pick((grp, n) => grp === "03_RIGHT_INNER" || grp === "05_REAR_PORTAL" || n === "B_pillar_1");
const slideDoor = pick((grp) => grp === "07_RIGHT_SLIDING_DOOR");
const roof = pick((grp, n) => grp === "04_ROOF_AND_BOWS" && !/Outer|gutter|header_cap/i.test(n));

const ray = new Raycaster();
function cast(targets, origin, dir, far) {
  ray.set(origin, dir);
  ray.far = far;
  const hit = ray.intersectObjects(targets, false)[0];
  return hit ? hit.distance * 1000 : null;
}

/** Free distance from the centre line outward; null where the ray leaves the body (door opening). */
function halfWidths(targets, sign) {
  return STATIONS.map((y) => HEIGHTS.map((z) => {
    const d = cast(targets, g(0, y, z), new Vector3(sign, 0, 0), 1.2);
    return d === null ? null : Math.round(d);
  }));
}

const left = halfWidths(sideLeft, -1);
const right = halfWidths(sideRight, 1);
const door = halfWidths(slideDoor, 1);
// Ceiling: free height above the raw floor, measured upward from 900 mm
const ceiling = STATIONS.map((y) => ROOF_X.map((x) => {
  const d = cast(roof, g(x, y, 900), new Vector3(0, 1, 0), 0.6);
  return d === null ? null : Math.round(900 + d);
}));

// Service zones (wiring looms, pressure relief vents, parking sensor ECU): bounding boxes in vehicle mm
const SERVICE = [
  { id: "loom-left", label: "Kabelbaum links (Werk)", names: /^Left_(factory_wiring_loom|loom_clip|low_cable_branch)/ },
  { id: "loom-right", label: "Kabelbaum rechts (Werk)", names: /^Right_(factory_wiring_loom|loom_clip|low_cable_branch)/ },
  { id: "vent-left", label: "Zwangsentlüftung links", names: /^Left_(pressure_relief_vent|vent_flap)/ },
  { id: "vent-right", label: "Zwangsentlüftung rechts", names: /^Right_(pressure_relief_vent|vent_flap)/ },
  { id: "pdc-ecu", label: "Steuergerät Einparkhilfe links (Stecker)", names: /^(PDC_|ECU_fastener)/ },
];
const service = SERVICE.map((z) => {
  const box = new Box3();
  for (const m of meshes) if (z.names.test(m.name)) box.union(new Box3().setFromObject(m));
  const r = (v) => Math.round(v * 1000);
  return { id: z.id, label: z.label, min: { x: r(box.min.x), y: r(-box.max.z), z: r(box.min.y) }, max: { x: r(box.max.x), y: r(-box.min.z), z: r(box.max.y) } };
});

// Wheel housings (inner shells) per side: the model values for the arch measurements
const wheelhouse = {};
for (const [side, re] of [["left", /^Left_wheelhouse/], ["right", /^Right_wheelhouse/]]) {
  const box = new Box3();
  for (const m of meshes) if (re.test(m.name)) box.union(new Box3().setFromObject(m));
  const r = (v) => Math.round(v * 1000);
  wheelhouse[side] = { min: { x: r(box.min.x), y: r(-box.max.z), z: r(box.min.y) }, max: { x: r(box.max.x), y: r(-box.min.z), z: r(box.max.y) } };
}

const datum = {};
for (const n of ["DATUM_REAR_FLOOR_CENTER", "DATUM_CARGO_FRONT", "DATUM_WHEEL_CLEAR_LEFT", "DATUM_WHEEL_CLEAR_RIGHT", "DATUM_REAR_AXLE", "DATUM_FRONT_AXLE"]) {
  const p = scene.getObjectByName(n).getWorldPosition(new Vector3());
  const r = (v) => Math.round(v * 10000) / 10; // 0.1 mm: the datums are the scale check
  datum[n] = { x: r(p.x), y: r(-p.z), z: r(p.y) };
}

const out = {
  note: "Generated by scripts/extract-vehicle-contour.mjs from the vehicle reference model. Visual reconstruction, not a measured scan: every value is an estimate (status GESCHAETZT) until it is replaced by a measurement.",
  source: { asset: "toyota_proace_city_l2_prefacelift_reference", version: "1.0", file: src.split("/").pop(), sha256 },
  units: "mm",
  stations: STATIONS,
  heights: HEIGHTS,
  roofX: ROOF_X,
  halfWidth: { left, right, slideDoor: door },
  ceiling,
  service,
  wheelhouse,
  datum,
};
writeFileSync(OUT, JSON.stringify(out) + "\n");
console.log(`${OUT}: ${STATIONS.length} stations × ${HEIGHTS.length} heights, sha256 ${sha256.slice(0, 12)}`);
