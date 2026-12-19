// Vite plugin for the browser build: vehicle models are not inlined into VanForge3D.html but written next to it as
// "asset packs" (vehicles/<name>.js). A pack is a tiny script that registers the base64 GLB in a global table, so it
// loads through a plain <script src> tag. That works where fetch() does not: from file:// (double-click) and in the
// claude.ai artifact sandbox, as well as on any web server. The desktop build keeps the binary GLBs (?url imports).
import { readFileSync } from "node:fs";
import { basename } from "node:path";

/** Folder next to the HTML file that holds the packs */
export const PACK_DIR = "vehicles";
/** Global table the packs write to; read and cleared by src/viewport/assetPack.ts */
export const PACK_GLOBAL = "__vanforgeAssetPacks";

/** Script text of one pack: registers the base64 data under its file name. */
export function packSource(name, bytes) {
  const b64 = Buffer.from(bytes).toString("base64");
  return `(globalThis.${PACK_GLOBAL}=globalThis.${PACK_GLOBAL}||{})[${JSON.stringify(name)}]="${b64}";\n`;
}

/** Turns `*.glb?url` imports into the relative URL of a pack and emits the pack file. */
export function vehiclePacks() {
  return {
    name: "vanforge-vehicle-packs",
    enforce: "pre",
    apply: "build",
    load(id) {
      const [file, query] = id.split("?");
      if (query !== "url" || !file.endsWith(".glb")) return null;
      const name = basename(file);
      const fileName = `${PACK_DIR}/${name.replace(/\.glb$/, ".js")}`;
      this.emitFile({ type: "asset", fileName, source: packSource(name, readFileSync(file)) });
      return `export default ${JSON.stringify(fileName)};`;
    },
  };
}
