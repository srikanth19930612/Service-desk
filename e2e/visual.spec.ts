// Screenshots of the main screens at desktop size, for comparing our look with the reference.
// Not part of the normal suite: run with VISUAL=<folder> (and E2E_DEV=1 against `next dev`).
//   VISUAL=C:/shots E2E_DEV=1 npx playwright test e2e/visual.spec.ts
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const DIR = process.env.VISUAL;
test.skip(!DIR, "Set VISUAL=<folder> to take the screenshots.");
test.use({ viewport: { width: 1440, height: 900 } });

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(DIR!, `${name}.png`), fullPage: false });
}

test("console screens", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/");
  await shot(page, "home");
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E Visual check request");
  await shot(page, "request-new");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Visual check request" })).toBeVisible();
  await shot(page, "request-detail");
  await page.goto("/requests?view=all");
  await shot(page, "requests");
  await page.goto("/admin");
  await shot(page, "admin");
  await page.goto("/admin/lookups/status");
  await shot(page, "admin-status");
  await page.goto("/solutions");
  await shot(page, "solutions");
});

test("portal screens", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal");
  await shot(page, "portal-home");
  await page.goto("/portal/requests");
  await shot(page, "portal-requests");
});
