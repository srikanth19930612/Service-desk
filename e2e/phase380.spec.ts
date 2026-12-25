// Phase 380: a saved report on a custom dashboard. The administrator adds their private report
// to a dashboard every technician sees, and sees it there with a link to the report. The E2E
// technician sees the dashboard but nothing of the report until it is shared; then they see it
// counted in their own scope (their group's requests only), not the administrator's.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p380", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const rows = (page: Page) => page.getByRole("list", { name: "Widgets on the dashboard" }).locator(":scope > li");
/** The number of records a report widget says it counted. */
async function counted(page: Page, name: string) {
  const text = await page.getByText(/ \d[\d,]* records$/).first().textContent();
  expect(text, `${name} count`).toBeTruthy();
  return Number(/([\d,]+) records$/.exec(text!)![1].replace(/,/g, ""));
}

test("a saved report on a custom dashboard, seen only by those who may open it", async ({ browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const out = task("on", run);
  const data = JSON.parse(out.slice(out.indexOf("P380 ") + 5).trim().split("\n")[0]) as { report: string; name: string };
  const board = `E2E P380 ${run} board`;

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/dashboard/custom/new");
  await admin.getByLabel("Name").fill(board);
  await admin.getByRole("button", { name: "Create dashboard" }).click();
  await expect(admin.getByRole("status")).toContainText("Dashboard created");
  const group = admin.getByRole("group", { name: "Add a saved report" });
  await group.getByLabel("Report").selectOption({ label: data.name });
  await group.getByRole("button", { name: "Add report" }).click();
  await expect(rows(admin)).toHaveCount(1);
  await expect(rows(admin).first()).toContainText(data.name);
  await expect(rows(admin).first()).toContainText("Saved report");
  await admin.getByLabel("Every technician").check();
  await admin.getByRole("button", { name: "Save and view" }).click();
  // The editor's heading has the name too: wait for Home itself.
  await expect(admin).toHaveURL(/\/dashboard\?dashboard=d/);
  await expect(admin.getByRole("heading", { level: 1 })).toContainText(board);
  const home = admin.url();
  await expect(admin.getByRole("heading", { name: data.name, level: 2 })).toBeVisible();
  await expect(admin.getByRole("list", { name: data.name })).toBeVisible();
  await expect(admin.getByRole("link", { name: `Open the report: ${data.name}` })).toHaveAttribute("href", `/reports/${data.report}`);
  const adminCount = await counted(admin, "administrator");

  // The technician sees the dashboard, but not the private report.
  const tech = await (await browser.newContext()).newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto(home);
  await expect(tech.getByRole("heading", { level: 1 })).toContainText(board);
  await expect(tech.getByText("This report is not available to you.")).toBeVisible();
  await expect(tech.getByText(data.name)).toHaveCount(0);

  // Shared, it shows, counted in the technician's own scope.
  task("share", run);
  await tech.reload();
  await expect(tech.getByRole("heading", { name: data.name, level: 2 })).toBeVisible();
  const techCount = await counted(tech, "technician");
  expect(techCount).toBeLessThan(adminCount);
  await tech.getByRole("link", { name: `Open the report: ${data.name}` }).click();
  await expect(tech).toHaveURL(new RegExp(`/reports/${data.report}$`));
  await expect(tech.getByRole("heading", { level: 1 })).toContainText(data.name);
});
