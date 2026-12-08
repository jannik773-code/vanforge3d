import { defineConfig } from "@playwright/test";

// Nutzt einen lokal installierten Chrome (CHROME_PATH) – im Entwicklungscontainer war der
// Playwright-Browser-Download gesperrt. WebGL läuft über SwiftShader (Software-Rendering).
const executablePath = process.env.CHROME_PATH ?? (process.platform === "win32" ? undefined : "/usr/bin/google-chrome");

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 1920, height: 1080 },
    acceptDownloads: true,
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    },
    ...(process.platform === "win32" ? { channel: "msedge" } : {}),
  },
  webServer: {
    command: "npm run build && npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
