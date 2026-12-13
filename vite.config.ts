import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { fileURLToPath } from "node:url";

const stub = fileURLToPath(new URL("./src/io/jspdf-optional-stub.ts", import.meta.url));

// Tauri erwartet einen festen Port und kein automatisches Öffnen eines Browsers.
// `vite build --mode web` (npm run build:web) erzeugt die Browser-Version als EINE Datei
// (dist-web/index.html -> VanForge3D.html): per Doppelklick offline nutzbar oder auf einem Webserver.
export default defineConfig(({ mode }) => {
  const web = mode === "web";
  return {
    plugins: web ? [react(), viteSingleFile()] : [react()],
    clearScreen: false,
    resolve: {
      alias: {
        html2canvas: stub,
        dompurify: stub,
        canvg: stub,
      },
    },
    server: { port: 1420, strictPort: true },
    envPrefix: ["VITE_", "TAURI_ENV_"],
    build: web
      ? { target: "es2022", outDir: "dist-web", sourcemap: false, chunkSizeWarningLimit: 8000 }
      : { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 4000 },
    test: {
      environment: "node",
      include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    },
  };
});
