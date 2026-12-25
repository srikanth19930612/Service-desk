// Phase 379: favourite and pinned dashboards. The administrator stars Helpdesk and a custom
// dashboard (listed first in the switcher), pins Releases and the custom one (links above the
// widgets), uses a pin to switch, deletes the custom dashboard (it drops out of both), and takes
// the pin and star off again.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p379", ...args], { encoding: "utf8", shell: true });

test.beforeAll(() => {
  task("off");
});
test.afterAll(() => {
  task("off");
});

const star = (page: Page) => page.getByRole("button", { name: "Favourite dashboard" });
const pin = (page: Page) => page.getByRole("button", { name: "Pin dashboard to the toolbar" });
const pins = (page: Page) => page.getByRole("navigation", { name: "Pinned dashboards" }).getByRole("link");
async function favourites(page: Page) {
  await page.locator('[data-menu="dashboards"] summary').click();
  const names = await page.locator('[data-menu="dashboards"]').getByRole("group", { name: "Favourite dashboards" }).getByRole("link").allTextContents();
  await page.locator('[data-menu="dashboards"] summary').click();
  return names.map((n) => n.trim());
}

test("favourite and pinned dashboards", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P379 ${Date.now().toString(36)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Star Helpdesk.
  await page.goto("/dashboard");
  await expect(star(page)).toHaveAttribute("aria-pressed", "false");
  await expect(pins(page)).toHaveCount(0);
  await star(page).click();
  await expect(star(page)).toHaveAttribute("aria-pressed", "true");
  expect(await favourites(page)).toEqual(["Helpdesk"]);

  // Pin Releases: it stays on Releases.
  await page.goto("/dashboard?dashboard=releases");
  await pin(page).click();
  await expect(pin(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/\/dashboard\?dashboard=releases$/);
  await expect(pins(page)).toHaveText(["Releases"]);
  await expect(pins(page).first()).toHaveAttribute("aria-current", "page");

  // A custom dashboard of one's own: starred and pinned.
  await page.goto("/dashboard/custom/new");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create dashboard" }).click();
  await expect(page.getByRole("status")).toContainText("Dashboard created");
  const editUrl = page.url();
  await page.getByRole("button", { name: "Save and view" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(name);
  await star(page).click();
  await expect(star(page)).toHaveAttribute("aria-pressed", "true");
  await pin(page).click();
  await expect(pin(page)).toHaveAttribute("aria-pressed", "true");
  await expect(pins(page)).toHaveText(["Releases", name]);
  expect(await favourites(page)).toEqual(["Helpdesk", name]);

  // A pin switches dashboards.
  await page.goto("/dashboard");
  await pins(page).filter({ hasText: "Releases" }).click();
  await expect(page).toHaveURL(/dashboard=releases/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Releases dashboard");

  // Deleted, the custom dashboard drops out of both lists.
  page.on("dialog", (d) => d.accept());
  await page.goto(editUrl);
  await page.getByRole("button", { name: "Delete dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard\?deleted=dashboard/);
  await expect(pins(page)).toHaveText(["Releases"]);
  expect(await favourites(page)).toEqual(["Helpdesk"]);

  // The pin and the star come off again.
  await page.goto("/dashboard?dashboard=releases");
  await pin(page).click();
  await expect(pin(page)).toHaveAttribute("aria-pressed", "false");
  await expect(pins(page)).toHaveCount(0);
  await page.goto("/dashboard");
  await star(page).click();
  await expect(star(page)).toHaveAttribute("aria-pressed", "false");
  await page.locator('[data-menu="dashboards"] summary').click();
  await expect(page.locator('[data-menu="dashboards"]').getByRole("group", { name: "Favourite dashboards" })).toHaveCount(0);
});
