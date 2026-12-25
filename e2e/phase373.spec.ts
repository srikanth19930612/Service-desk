// Phase 373: Releases, Purchases, Contracts, CMDB and Software dashboards. The switcher lists them;
// the group filter shows only on Releases and the site filter not on Software; a tile opens the list
// with exactly the records it counts, the contract, CMDB and software lists showing what narrows them.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p373", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const filter = (page: Page) => page.getByRole("form", { name: "Dashboard filter" });

async function switchTo(page: Page, from: string, to: string) {
  await page.getByLabel(`Dashboard: ${from}. Switch dashboard`).click();
  await page.locator('[data-menu="dashboards"]').getByRole("link", { name: to, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(`${to} dashboard`);
}

const tile = (page: Page, group: string, text: string) => page.getByRole("group", { name: group }).getByRole("link").filter({ hasText: text });

test("the release, purchase, contract, CMDB and software dashboards open the very records they count", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const out = task("on", run);
  const data = JSON.parse(out.slice(out.indexOf("P373 ") + 5).trim().split("\n")[0]) as { site: string; group: string; siteName: string };
  const label = data.siteName;

  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Helpdesk dashboard");

  // Releases, narrowed to the run's site and group: Open counts the open release, not the completed one.
  await switchTo(page, "Helpdesk", "Releases");
  await filter(page).getByLabel("Site", { exact: true }).selectOption(data.site);
  await expect(page).toHaveURL(new RegExp(`site=${data.site}`));
  await filter(page).getByLabel("Group", { exact: true }).selectOption(data.group);
  await expect(page).toHaveURL(new RegExp(`group=${data.group}`));
  const open = tile(page, "Releases overview", "Open");
  await expect(open).toContainText("1");
  await open.click();
  // Phase 389: the number opens its releases in a pop-up first; "Go to list" opens the list.
  await page.getByRole("dialog").getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL(/\/releases\?cv=/);
  await expect(page.getByText(`${label} release 1`)).toBeVisible();
  await expect(page.getByText(`${label} release 2`)).toHaveCount(0);

  // Purchases have no technician group; Waiting for approval opens the one order waiting.
  await page.goBack();
  await switchTo(page, "Releases", "Purchases");
  await expect(filter(page).getByLabel("Group", { exact: true })).toHaveCount(0);
  await expect(filter(page).getByLabel("Site", { exact: true })).toHaveValue(data.site);
  const waiting = tile(page, "Purchase orders overview", "Waiting for approval");
  await expect(waiting).toContainText("1");
  await waiting.click();
  await expect(page).toHaveURL(/\/purchases\?cv=/);
  await expect(page.getByText(`${label} order 1`)).toBeVisible();
  await expect(page.getByText(`${label} order 2`)).toHaveCount(0);

  // Contracts: Expiring in 7 days opens that view of the list at the site, which says so.
  await page.goBack();
  await switchTo(page, "Purchases", "Contracts");
  const ending = tile(page, "Contracts overview", "Expiring in 7 days");
  await expect(ending).toContainText("1");
  await ending.click();
  await expect(page).toHaveURL(new RegExp(`/contracts\\?view=expiring_7&site=${data.site}`));
  await expect(page.getByText(`${label} contract`)).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear the site filter" })).toContainText(label);

  // CMDB: the site's configuration items.
  await page.goto(`/dashboard?dashboard=cmdb&site=${data.site}`);
  const cis = tile(page, "CMDB overview", "Configuration items");
  await expect(cis).toContainText("1");
  await cis.click();
  await expect(page).toHaveURL(new RegExp(`/cmdb\\?site=${data.site}`));
  await expect(page.getByText(`${label} server`)).toBeVisible();
  await page.getByRole("link", { name: "Clear the site filter" }).click();
  await expect(page).toHaveURL(/\/cmdb$/);

  // Software counts across every site, so it has no site filter; the expiring tile opens those licences.
  await page.goto(`/dashboard?dashboard=software&site=${data.site}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Software dashboard");
  await expect(filter(page).getByLabel("Site", { exact: true })).toHaveCount(0);
  const expiring = tile(page, "Software overview", "Licences expiring in 30 days");
  await expiring.click();
  await expect(page).toHaveURL(/\/assets\/software\?licences=expiring/);
  await expect(page.getByRole("link", { name: `${label} licence` })).toBeVisible();
  await expect(page.getByRole("link", { name: "Clear the licence filter" })).toBeVisible();

  // Customise, arranging on Home and Setup > Dashboards list the new dashboards' widgets.
  await page.goto("/dashboard/customise?dashboard=contracts");
  await expect(page.getByText("Contracts expiring in the next 30 days").first()).toBeVisible();
  await page.goto("/dashboard?dashboard=releases&arrange=1");
  await expect(page.getByText("Arrange your Releases dashboard")).toBeVisible();
  await page.goto("/admin/dashboards/edit?dashboard=cmdb&target=everyone");
  await expect(page.getByRole("heading", { name: "CMDB dashboard for everyone" })).toBeVisible();
  await expect(page.getByText("Configuration items by state").first()).toBeVisible();
});
