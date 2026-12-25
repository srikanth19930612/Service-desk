// Screenshots of the main screens at desktop size, for comparing our look with the reference.
// Not part of the normal suite: run with VISUAL=<folder> (and E2E_DEV=1 against `next dev`).
//   VISUAL=C:/shots E2E_DEV=1 npx playwright test e2e/visual.spec.ts
import { execSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const DIR = process.env.VISUAL;
test.skip(!DIR, "Set VISUAL=<folder> to take the screenshots.");
test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(600_000);

async function shot(page: Page, name: string) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(DIR!, `${name}.png`), fullPage: false });
}

/** The default look (light, the standard accent, normal text) for the signed-in person, whatever the organisation chose. */
async function defaultLook(page: Page) {
  await page.goto("/account");
  await page.getByLabel("Theme").selectOption("light");
  await page.getByLabel("Accent colour").selectOption("indigo");
  await page.getByLabel("Text size").selectOption("normal");
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
}

/** A list page, then the first record it links to (when it has one). */
async function listAndRecord(page: Page, name: string, url: string, recordLink: RegExp) {
  await page.goto(url);
  await shot(page, name);
  const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  const href = hrefs.find((h) => recordLink.test(h));
  if (href) {
    await page.goto(href);
    await shot(page, `${name}-record`);
  }
}

test("console screens", async ({ page }) => {
  // Records to show: problems, changes, releases, a project, assets, CIs, an order and a contract.
  execSync("npx tsx e2e/visual-data.ts", { stdio: "inherit" });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await defaultLook(page);
  await page.goto("/");
  await shot(page, "home");
  await page.goto("/dashboard");
  await shot(page, "dashboard");
  await page.goto("/requests/new");
  await shot(page, "request-new-empty");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E Visual check request");
  await shot(page, "request-new");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Visual check request" })).toBeVisible();
  await shot(page, "request-detail");
  await listAndRecord(page, "requests", "/requests?view=all", /^\/requests\/\d+$/);
  await listAndRecord(page, "problems", "/problems", /^\/problems\/\d+$/);
  await listAndRecord(page, "changes", "/changes", /^\/changes\/\d+$/);
  await listAndRecord(page, "releases", "/releases", /^\/releases\/\d+$/);
  await listAndRecord(page, "projects", "/projects", /^\/projects\/c[a-z0-9]{20,}$/);
  await listAndRecord(page, "assets", "/assets", /^\/assets\/c[a-z0-9]{20,}$/);
  await listAndRecord(page, "cmdb", "/cmdb", /^\/cmdb\/c[a-z0-9]{20,}$/);
  await listAndRecord(page, "solutions", "/solutions", /^\/solutions\/\d+$/);
  await listAndRecord(page, "purchases", "/purchases", /^\/purchases\/c[a-z0-9]{20,}$/);
  await listAndRecord(page, "contracts", "/contracts", /^\/contracts\/c[a-z0-9]{20,}$/);
  await listAndRecord(page, "maintenance", "/maintenance", /^\/maintenance\/c[a-z0-9]{20,}$/);
  for (const [name, url] of [
    ["problem-new", "/problems/new"],
    ["change-new", "/changes/new"],
    ["asset-new", "/assets/new"],
    ["activities", "/activities"],
    ["tasks", "/tasks"],
    ["scheduler", "/scheduler"],
    ["reports", "/reports"],
    ["operations", "/operations"],
    ["admin", "/admin"],
    ["admin-status", "/admin/lookups/statuses"],
    ["admin-templates", "/admin/templates"],
    ["admin-request-settings", "/admin/request-settings"],
  ] as const) {
    await page.goto(url);
    await shot(page, name);
  }
});

test("portal screens", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await defaultLook(page);
  for (const [name, url] of [
    ["portal-home", "/portal"],
    ["portal-requests", "/portal/requests"],
    ["portal-catalog", "/portal/catalog"],
    ["portal-solutions", "/portal/solutions"],
    ["portal-announcements", "/portal/announcements"],
    ["portal-assets", "/portal/assets"],
    ["portal-notifications", "/portal/notifications"],
    ["portal-reminders", "/portal/reminders"],
    ["portal-search", "/portal/search?q=wifi"],
    ["portal-approvals", "/approvals"],
  ] as const) {
    await page.goto(url);
    await shot(page, name);
  }
  // A record of each kind, opened from its list.
  for (const [name, url, pattern] of [
    ["portal-request-record", "/portal/requests", /^\/portal\/requests\/\d+$/],
    ["portal-new", "/portal/catalog", /^\/portal\/new\/[a-z0-9]+$/],
    ["portal-solution-record", "/portal/solutions", /^\/portal\/solutions\/\d+$/],
    ["portal-announcement-record", "/portal/announcements", /^\/portal\/announcements\/[a-z0-9]+$/],
  ] as const) {
    await page.goto(url);
    const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
    const href = hrefs.find((h) => pattern.test(h));
    if (href) {
      await page.goto(href);
      await shot(page, name);
    }
  }
});
