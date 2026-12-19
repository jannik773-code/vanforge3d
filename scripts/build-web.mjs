// Builds the browser version: dist-web/VanForge3D.html (app, everything but the vehicle models) and
// dist-web/vehicles/*.js (vehicle models, loaded on demand; see scripts/vite-vehicle-packs.mjs).
import { execSync } from "node:child_process";
import { existsSync, renameSync, rmSync, statSync } from "node:fs";

// The online copy is a claude.ai artifact: every file must stay below 16 MiB. Warn well before that.
const ARTIFACT_LIMIT = 16 * 1024 * 1024;
const WARN = 12 * 1024 * 1024;

execSync("npx tsc --noEmit -p tsconfig.json", { stdio: "inherit" });
execSync("npx vite build --mode web", { stdio: "inherit" });
const out = "dist-web/VanForge3D.html";
if (existsSync(out)) rmSync(out);
renameSync("dist-web/index.html", out);
const size = statSync(out).size;
const mib = (size / 1024 / 1024).toFixed(1);
if (size > ARTIFACT_LIMIT) {
  console.error(`${out} is ${mib} MiB, above the 16 MiB per-file limit of the online copy (claude.ai artifact)`);
  process.exit(1);
}
if (size > WARN) console.warn(`Warning: ${out} is ${mib} MiB; the online copy allows 16 MiB per file`);
console.log(`Browser build: ${out} (${mib} MiB) + dist-web/vehicles/`);
