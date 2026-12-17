// The panel walkthrough (`pnpm --filter @radev/web e2e`): a headless Chrome goes through the
// studio like the operator would, against its own throwaway world (e2e/env.ts). Without the
// worker: nothing spends AI or voice; what is queued stays queued.
import { defineConfig } from "@playwright/test";
import { STORAGE_STATE, WEB_ENV, WEB_PORT, WEB_URL } from "./e2e/env";

export default defineConfig({
  testDir: "./e2e",
  // `.e2e.ts`, not `.test.ts`: Vitest leaves them alone.
  testMatch: "**/*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  // One at a time: they share the database, and some move an edit on.
  workers: 1,
  fullyParallel: false,
  // `next dev` compiles each page the first time it is opened.
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  outputDir: "test-results",
  use: {
    baseURL: WEB_URL,
    storageState: STORAGE_STATE,
    viewport: { width: 1440, height: 900 },
    locale: "es-AR",
    navigationTimeout: 120_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `pnpm exec next dev --port ${WEB_PORT}`,
    // A static file: it answers before the database exists (the global setup runs after).
    url: `${WEB_URL}/icon.png`,
    env: WEB_ENV,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
