// Verifies that every place holding the app version agrees with package.json.
// Usage: node scripts/check-version.mjs [expected]   (expected = e.g. a git tag "v0.2.0")
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");
const pkg = JSON.parse(read("package.json")).version;
const found = {
  "package.json": pkg,
  "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
  "src-tauri/Cargo.toml": read("src-tauri/Cargo.toml").match(/^version\s*=\s*"([^"]+)"/m)?.[1],
  "src/core/project.ts": read("src/core/project.ts").match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1],
};
const expected = process.argv[2]?.replace(/^v/, "") ?? pkg;
const bad = Object.entries(found).filter(([, v]) => v !== expected);
if (bad.length) {
  for (const [file, v] of bad) console.error(`${file}: ${v} (expected ${expected})`);
  process.exit(1);
}
console.log(`Version ${expected} consistent in ${Object.keys(found).length} files.`);
