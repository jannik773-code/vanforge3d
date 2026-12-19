import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { fileURLToPath } from "node:url";
import { vehiclePacks } from "./scripts/vite-vehicle-packs.mjs";
import { thirdPartyNotices } from "./scripts/third-party-notices.mjs";

const stub = fileURLToPath(new URL("./src/io/jspdf-optional-stub.ts", import.meta.url));

// Tauri expects a fixed port and no automatically opened browser.
// `vite build --mode web` (npm run build:web) builds the browser version: one HTML file
// (dist-web/index.html -> VanForge3D.html) plus the vehicle models in dist-web/vehicles/ (loaded on demand, see
// scripts/vite-vehicle-packs.mjs). Works offline by double-click or on a web server.
// License notices of all shipped libraries (virtual:third-party-notices): npm packages in every build, Rust crates
// only in the desktop build (Tauri runs `npm run build` with TAURI_ENV_PLATFORM set).
export default defineConfig(({ mode }) => {
  const web = mode === "web";
  const desktop = !web && !!process.env.TAURI_ENV_PLATFORM;
  return {
    plugins: web ? [vehiclePacks(), thirdPartyNotices(), react(), viteSingleFile()] : [thirdPartyNotices({ rust: desktop }), react()],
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
