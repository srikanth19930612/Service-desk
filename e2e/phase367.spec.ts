// Phase 367: Problems, Changes, Assets and Projects dashboards beside the Helpdesk one. The switcher
// keeps the site and group; the group filter is only where the module has groups; a counter opens
// the list with exactly the records it counts; and Customise keeps a layout per dashboard.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p367", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const filter = (page: Page) => page.getByRole("form", { name: "Dashboard filter" });

async function switchTo(page: Page, from: string, to: string) {
  await page.getByLabel(`Dashboard: ${from}. Switch dashboard`).click();
  await page.locator('[data-menu="dashboards"]').getByRole("link", { name: to, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`${to} dashboard`);
}

test("the module dashboards count what the filter keeps and open those very records", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const out = task("on", run);
  const data = JSON.parse(out.slice(out.indexOf("P367 ") + 5).trim().split("\n")[0]) as { site: string; group: string; siteName: string };
  const label = data.siteName;

  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Helpdesk dashboard");

  // Problems, narrowed to the run's site and group.
  await switchTo(page, "Helpdesk", "Problems");
  await expect(page).toHaveURL(/dashboard=problems/);
  await filter(page).getByLabel("Site", { exact: true }).selectOption(data.site);
  await expect(page).toHaveURL(new RegExp(`site=${data.site}`));
  await filter(page).getByLabel("Group", { exact: true }).selectOption(data.group);
  await expect(page).toHaveURL(new RegExp(`group=${data.group}`));
  const overview = page.getByRole("group", { name: "Problems overview" });
  // The first counter is Open: the two open problems in the group (not the closed one, nor the one in no group).
  await expect(overview.getByRole("link").first()).toContainText("2");
  await expect(overview.getByRole("link").first()).toContainText("Open");
  const unassigned = overview.getByRole("link").filter({ hasText: "Unassigned and open" });
  await expect(unassigned).toContainText("1");
  await unassigned.click();
  // Phase 389: the number opens its problems in a pop-up first; "Go to list" opens the list.
  await page.getByRole("dialog").getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(/\/problems\?cv=/);
  await expect(page.getByText(`${label} problem 1`)).toBeVisible();
  for (const n of [2, 3, 4]) await expect(page.getByText(`${label} problem ${n}`)).toHaveCount(0);

  // Changes: the switcher keeps the site and group; Waiting for CAB opens the one change waiting.
  await page.goBack();
  await switchTo(page, "Problems", "Changes");
  await expect(filter(page).getByLabel("Site", { exact: true })).toHaveValue(data.site);
  await expect(filter(page).getByLabel("Group", { exact: true })).toHaveValue(data.group);
  const cab = page.getByRole("group", { name: "Changes overview" }).getByRole("link").filter({ hasText: "Waiting for CAB" });
  await expect(cab).toContainText("1");
  await cab.click();
  await page.getByRole("dialog").getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(/\/changes\?cv=/);
  await expect(page.getByText(`${label} change 1`)).toBeVisible();
  await expect(page.getByText(`${label} change 2`)).toHaveCount(0);

  // Assets have no technician group: the filter shows the site alone, and the total opens the site's assets.
  await page.goBack();
  await switchTo(page, "Changes", "Assets");
  await expect(filter(page).getByLabel("Group", { exact: true })).toHaveCount(0);
  await expect(filter(page).getByLabel("Site", { exact: true })).toHaveValue(data.site);
  const total = page.getByRole("group", { name: "Assets overview" }).getByRole("link").filter({ hasText: "Total assets" });
  await expect(total).toContainText("2");
  await total.click();
  await expect(page).toHaveURL(new RegExp(`/assets\\?.*site=${data.site}`));
  for (const n of [1, 2]) await expect(page.getByText(`${label} asset ${n}`)).toBeVisible();

  // Customise keeps a layout per dashboard: hiding a Projects widget leaves the Helpdesk as it was.
  await page.goto("/dashboard");
  const helpdeskWidgets = await page.getByRole("heading", { level: 2 }).allTextContents();
  await page.goto("/dashboard?dashboard=projects");
  await expect(page.getByRole("heading", { name: "Projects by status", level: 2 })).toBeVisible();
  await page.getByRole("link", { name: "Customise" }).click();
  await expect(page.getByRole("heading", { name: "Customise your Projects dashboard" })).toBeVisible();
  await page.getByRole("checkbox", { name: /Projects by status/ }).uncheck();
  await page.getByRole("button", { name: "Save dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard\?dashboard=projects$/);
  await expect(page.getByRole("heading", { name: "Pending projects by type", level: 2 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Projects by status", level: 2 })).toHaveCount(0);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(helpdeskWidgets);
});
