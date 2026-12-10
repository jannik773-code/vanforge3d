// Baut die Browser-Version als einzelne Datei dist-web/VanForge3D.html.
import { execSync } from "node:child_process";
import { renameSync, existsSync, rmSync } from "node:fs";

execSync("npx tsc --noEmit -p tsconfig.json", { stdio: "inherit" });
execSync("npx vite build --mode web", { stdio: "inherit" });
const out = "dist-web/VanForge3D.html";
if (existsSync(out)) rmSync(out);
renameSync("dist-web/index.html", out);
console.log(`Browser-Version: ${out}`);
