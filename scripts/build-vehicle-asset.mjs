// Builds the runtime copies of the vehicle reference model from the versioned source package.
//
// The source files in assets/vehicles/<id>/<version>/ stay untouched. This script only compresses the geometry
// with meshopt (EXT_meshopt_compression + KHR_mesh_quantization, lossless topology, positions quantised to
// < 0.3 mm), keeping node names, extras (component_group), hierarchy, materials and the door animation clips.
// Before compressing, scripts/vehicle-model-fixes.mjs applies the documented shape corrections (rear corners,
// door edges, sliding-door gaps, overhead shelf). The runtime files go to src/assets/vehicle/ together with a
// manifest of the source hashes and the corrected nodes.
//
// Usage: node scripts/build-vehicle-asset.mjs
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { meshopt } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";
import { applyVehicleModelFixes } from "./vehicle-model-fixes.mjs";

const SRC = "assets/vehicles/proace-city-l2/v1.0";
const OUT = "src/assets/vehicle";
const VARIANTS = [
  { id: "browser", file: "Proace_City_L2_Browser.glb" },
  { id: "detailed", file: "Proace_City_L2_Detailed.glb" },
];

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder });
const sha = (b) => createHash("sha256").update(b).digest("hex");
mkdirSync(OUT, { recursive: true });

const manifest = { asset: "toyota_proace_city_l2_prefacelift_reference", version: "1.0", source: SRC, variants: {} };
for (const v of VARIANTS) {
  const src = readFileSync(`${SRC}/${v.file}`);
  const doc = await io.readBinary(new Uint8Array(src));
  const fixes = process.env.NOFIX ? {} : applyVehicleModelFixes(doc);
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: "medium" }));
  const out = await io.writeBinary(doc);
  const name = `proace-city-l2-${v.id}.glb`;
  writeFileSync(`${OUT}/${name}`, out);
  manifest.variants[v.id] = { runtime: name, bytes: out.byteLength, sha256: sha(out), source: v.file, sourceBytes: src.byteLength, sourceSha256: sha(src), fixes };
  console.log(`${v.file} (${(src.byteLength / 1e6).toFixed(1)} MB) -> ${OUT}/${name} (${(out.byteLength / 1e6).toFixed(2)} MB)`);
}
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
