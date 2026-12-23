import { randomBytes } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Browser tests run against a production build on its own port: no dev-server live reload,
// and the same code path users get. Set E2E_DEV=1 to test against `next dev` instead.
const DEV = process.env.E2E_DEV === "1";
const PORT = Number(process.env.E2E_PORT || (DEV ? 3100 : 3200));

export default defineConfig({
  testDir: "./e2e",
  // Keep results outside the project folder.
  outputDir: path.join(os.tmpdir(), "servicedesk-e2e-results"),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // Phase 396: E2E_RUNNING=1: the server is already up (scripts/test-e2e-split.mjs starts its own).
  webServer: process.env.E2E_RUNNING === "1" ? undefined : {
    command: DEV ? `npm run dev -- --port ${PORT}` : `npm run build && npx next start --port ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: DEV,
    timeout: 300_000,
    // next start serves over plain HTTP locally; keep the session cookie usable.
    // Phase 422: the password vault needs a key of its own; a throwaway one unless one is set.
    env: { APP_URL: `http://localhost:${PORT}`, SECURITY_CONTACT: "security@e2e.test", VAULT_KEY: process.env.VAULT_KEY || randomBytes(32).toString("base64") },
  },
});
