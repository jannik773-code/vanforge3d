/**
 * Third-party license notices.
 *
 * Collects the licenses of everything VanForge ships: the production npm dependencies (bundled into every build)
 * and, for the desktop build, the Rust crates compiled into the Tauri binary. The Vite plugin `thirdPartyNotices()`
 * exposes the result as the virtual module `virtual:third-party-notices`, which the "Rechtliches" dialog shows,
 * so the notices are generated from the installed packages on every build and can never go stale.
 *
 * Identical license texts (e.g. the Apache-2.0 text used by hundreds of crates) are printed once, below the list of
 * packages that use them. MIT and BSD texts usually differ in their copyright line and therefore stay separate.
 *
 * CLI: `node scripts/third-party-notices.mjs [--rust]` prints the notices to stdout.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const LICENSE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i;

/** License files in a package directory, LICENSE before NOTICE, read as text. */
function licenseTexts(dir) {
  let names;
  try {
    names = readdirSync(dir).filter((n) => LICENSE_FILE.test(n));
  } catch {
    return [];
  }
  names.sort((a, b) => Number(/^notice/i.test(a)) - Number(/^notice/i.test(b)) || a.localeCompare(b));
  return names.map((n) => readFileSync(join(dir, n), "utf8").replace(/\r\n/g, "\n").trim()).filter(Boolean);
}

function licenseField(pkg) {
  const l = pkg.license ?? pkg.licenses;
  if (typeof l === "string") return l;
  if (Array.isArray(l)) return l.map((x) => (typeof x === "string" ? x : x.type)).join(" OR ");
  if (l && typeof l === "object") return l.type ?? "UNKNOWN";
  return "UNKNOWN";
}

/** Finds `node_modules/<name>` the way Node resolves it: from `fromDir` upwards to the project root. */
function findPackageDir(name, fromDir, root) {
  let dir = fromDir;
  for (;;) {
    const candidate = join(dir, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) return candidate;
    if (dir === root || dirname(dir) === dir) return null;
    dir = dirname(dir);
  }
}

/**
 * Production npm dependencies of the project at `root`, transitively (dependencies, installed optional and peer
 * dependencies), without devDependencies. Sorted by name.
 */
export function collectNpm(root = ROOT) {
  const rootPkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const seen = new Map();
  const queue = Object.keys(rootPkg.dependencies ?? {}).map((name) => ({ name, from: root }));
  while (queue.length) {
    const { name, from } = queue.shift();
    const dir = findPackageDir(name, from, root);
    if (!dir || seen.has(dir)) continue;
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    seen.set(dir, {
      name: pkg.name ?? name,
      version: pkg.version ?? "",
      license: licenseField(pkg),
      texts: licenseTexts(dir),
      author: typeof pkg.author === "string" ? pkg.author : pkg.author?.name,
    });
    const next = { ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies };
    for (const dep of Object.keys(next)) queue.push({ name: dep, from: dir });
  }
  return dedupe([...seen.values()]);
}

/**
 * Rust crates linked into the desktop binary (normal dependencies of the workspace crates, all platforms), via
 * `cargo metadata`. Needs cargo and the crate sources (cargo downloads them). Sorted by name.
 */
export function collectCargo(manifestPath = join(ROOT, "src-tauri", "Cargo.toml")) {
  const out = execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--manifest-path", manifestPath], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const meta = JSON.parse(out);
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const own = new Set(meta.workspace_members);
  const used = new Set();
  const queue = [...own];
  while (queue.length) {
    const id = queue.shift();
    if (used.has(id)) continue;
    used.add(id);
    for (const dep of nodes.get(id)?.deps ?? []) {
      // build scripts and dev dependencies are not part of the shipped binary
      if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
    }
  }
  const crates = [...used]
    .filter((id) => !own.has(id))
    .map((id) => byId.get(id))
    .map((p) => ({
      name: p.name,
      version: p.version,
      license: p.license ?? (p.license_file ? "see license file" : "UNKNOWN"),
      texts: licenseTexts(dirname(p.manifest_path)),
      author: p.authors?.join(", ") || undefined,
    }));
  return dedupe(crates);
}

function dedupe(list) {
  const key = (p) => `${p.name}@${p.version}`;
  const map = new Map(list.map((p) => [key(p), p]));
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
}

/**
 * Plain-text notices: packages grouped by identical license text.
 */
export function formatNotices(title, packages) {
  const groups = new Map();
  // Packages without a license file get the standard text of their declared license where one is known: the
  // canonical Apache-2.0 text from another package of this build, or the MIT text with the declared author.
  const apache = packages.flatMap((p) => p.texts).find((t) => /^\s*Apache License\s+Version 2\.0, January 2004/.test(t));
  const fallback = (p) => {
    // "MIT OR Apache-2.0" and "Apache-2.0/MIT" let the user choose; the MIT text is the shortest choice
    const choices = p.license.replace(/[()]/g, "").split(/\s+OR\s+|\//).map((c) => c.trim());
    if (choices.includes("MIT")) return `Copyright (c) ${p.author ?? `the ${p.name} authors`}\n\n${MIT_TEXT}`;
    if (choices.includes("Apache-2.0") && apache) return apache;
    return `(${p.license}; no license file in the package${p.author ? `, author: ${p.author}` : ""})`;
  };
  for (const p of packages) {
    const text = p.texts.join("\n\n") || fallback(p);
    const g = groups.get(text) ?? [];
    g.push(p);
    groups.set(text, g);
  }
  const rule = "=".repeat(72);
  const parts = [`${title}\n${rule}\n${packages.length} packages\n`];
  for (const [text, pkgs] of groups) {
    parts.push(
      `${rule}\n${pkgs.map((p) => `${p.name} ${p.version} (${p.license})`).join("\n")}\n${"-".repeat(72)}\n${text}\n`,
    );
  }
  return parts.join("\n");
}

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

export const VIRTUAL_ID = "virtual:third-party-notices";

/**
 * Vite plugin providing `virtual:third-party-notices` with `{ npm: string, rust: string }`. `rust` is filled only
 * when `rust` is true (desktop build); if cargo fails there, the build fails, so an installer never ships without
 * its notices. In dev mode a cargo failure only leaves `rust` empty.
 */
export function thirdPartyNotices({ rust = false } = {}) {
  const resolved = "\0" + VIRTUAL_ID;
  let isBuild = false;
  return {
    name: "vanforge-third-party-notices",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? resolved : null;
    },
    load(id) {
      if (id !== resolved) return null;
      const npm = formatNotices("JavaScript libraries (npm)", collectNpm());
      let rustText = "";
      if (rust) {
        try {
          rustText = formatNotices("Rust libraries (desktop app)", collectCargo());
        } catch (e) {
          if (isBuild) throw new Error(`Could not collect Rust license notices (cargo metadata): ${e.message}`);
        }
      }
      return `export default ${JSON.stringify({ npm, rust: rustText })};`;
    },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(formatNotices("JavaScript libraries (npm)", collectNpm()));
  if (process.argv.includes("--rust")) process.stdout.write("\n" + formatNotices("Rust libraries (desktop app)", collectCargo()));
}
