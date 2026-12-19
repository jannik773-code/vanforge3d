// Builds the website for Cloudflare Pages: dist-pages/ with index.html and vehicles/ (the browser build)
// and the static host config from deploy/cloudflare/. Fails if a file exceeds the Pages per-file limit.
import { execSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = "dist-pages";
const STATIC = "deploy/cloudflare";
// Cloudflare Pages rejects single files above 25 MiB; warn early so a growing build is noticed in time.
const LIMIT = 25 * 1024 * 1024;
const WARN = 20 * 1024 * 1024;

execSync("node scripts/build-web.mjs", { stdio: "inherit" });

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
copyFileSync("dist-web/VanForge3D.html", join(OUT, "index.html"));
cpSync("dist-web/vehicles", join(OUT, "vehicles"), { recursive: true });
for (const name of readdirSync(STATIC)) {
  if (name === "README.md") continue;
  copyFileSync(join(STATIC, name), join(OUT, name));
}

let failed = false;
for (const name of readdirSync(OUT, { recursive: true })) {
  const stat = statSync(join(OUT, name));
  if (!stat.isFile()) continue;
  const size = stat.size;
  const mib = (size / 1024 / 1024).toFixed(1);
  if (size > LIMIT) {
    console.error(`${name}: ${mib} MiB exceeds the Cloudflare Pages limit of 25 MiB per file`);
    failed = true;
  } else if (size > WARN) {
    console.warn(`Warning: ${name} is ${mib} MiB, close to the 25 MiB per-file limit of Cloudflare Pages`);
  } else {
    console.log(`${name}: ${mib} MiB`);
  }
}
if (failed) process.exit(1);
console.log(`Website build: ${OUT}/`);
