// Screenshots and short clips for the guides in docs/guides, taken from the dev server (3100) with
// the fictional sample data and the doc accounts that setup.ts creates. Not part of the browser
// tests: files here end in .capture.ts, which the e2e runner never picks up.
//
//   npx tsx docs/guides/capture/setup.ts                       (once: sample data and doc accounts)
//   DOCS_GUIDE=admin npx playwright test -c docs/guides/capture/playwright.config.ts docs/guides/capture/admin
//   npx tsx docs/guides/capture/teardown.ts                    (when done: doc accounts signed out)
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";

// The doc accounts' passwords, written by setup.ts outside the project and never printed.
config({ path: process.env.DOCS_CAPTURE_ENV ?? path.join(os.tmpdir(), "servicedesk-docs-capture.env"), quiet: true });

export default defineConfig({
  testDir: ".",
  testMatch: "**/*.capture.ts",
  // Each guide's runs keep their own results folder, so parallel runs never clear each other's.
  outputDir: path.join(os.tmpdir(), `servicedesk-docs-results-${process.env.DOCS_GUIDE ?? "capture"}`),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 300_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: process.env.DOCS_BASE_URL ?? "http://localhost:3100",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
});
