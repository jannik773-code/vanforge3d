// Baut die Browser-Version als einzelne Datei dist-web/VanForge3D.html.
import { execSync } from "node:child_process";
import { renameSync, existsSync, rmSync, copyFileSync, mkdirSync } from "node:fs";

execSync("npx tsc --noEmit -p tsconfig.json", { stdio: "inherit" });
execSync("npx vite build --mode web", { stdio: "inherit" });
const out = "dist-web/VanForge3D.html";
if (existsSync(out)) rmSync(out);
renameSync("dist-web/index.html", out);
// Fertige Datei auch im Repo ablegen (browser/VanForge3D.html), damit sie direkt aus Git geladen werden kann
mkdirSync("browser", { recursive: true });
copyFileSync(out, "browser/VanForge3D.html");
console.log(`Browser-Version: ${out} (Kopie: browser/VanForge3D.html)`);
