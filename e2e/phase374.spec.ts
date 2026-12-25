// Phase 374: custom dashboards. The administrator copies the Releases dashboard into one of their
// own, adds, moves and removes widgets, shares it with a technician group and views it on Home and
// on the wall screen. A technician in the group finds it under Custom dashboards, cannot edit it,
// and copies it into their own; once deleted, it is gone for them too.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p374", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

const switcher = (page: Page) => page.locator('[data-menu="dashboards"]');
const rows = (page: Page) => page.getByRole("list", { name: "Widgets on the dashboard" }).getByRole("listitem");

test("a custom dashboard is made, shared with a group, seen and copied by its members, and deleted", async ({ browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const out = task("on", run);
  const data = JSON.parse(out.slice(out.indexOf("P374 ") + 5).trim().split("\n")[0]) as { group: string; groupName: string; adminName: string };
  const name = `E2E P374 ${run} board`;

  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/dashboard?dashboard=releases");
  await admin.getByLabel("Dashboard: Releases. Switch dashboard").click();
  await switcher(admin).getByRole("link", { name: "Copy this dashboard" }).click();
  await expect(admin).toHaveURL(/\/dashboard\/custom\/new\?from=releases/);
  await admin.getByLabel("Name").fill(name);
  await expect(admin.getByLabel("Start from")).toHaveValue("releases");
  await admin.getByRole("button", { name: "Create dashboard" }).click();
  await expect(admin.getByRole("status")).toContainText("Dashboard created");
  const editUrl = admin.url();
  await expect(rows(admin).first()).toContainText("Releases overview");
  const copied = await rows(admin).count();

  // Add a Helpdesk widget, move it up one place, and remove the release managers widget.
  await admin.getByRole("group", { name: "Add a widget" }).getByLabel("Widget").selectOption({ label: "Unassigned and open requests" });
  await admin.getByRole("button", { name: "Add widget" }).click();
  await expect(rows(admin)).toHaveCount(copied + 1);
  await expect(rows(admin).last()).toContainText("Unassigned and open requests");
  await admin.getByRole("button", { name: "Move Unassigned and open requests up" }).click();
  await expect(rows(admin).nth(copied - 1)).toContainText("Unassigned and open requests");
  await admin.getByRole("button", { name: "Remove Open releases by type" }).click();
  await expect(rows(admin)).toHaveCount(copied);
  await expect(rows(admin).filter({ hasText: "Open releases by type" })).toHaveCount(0);

  // Share with the group, then view it.
  await admin.getByLabel("Chosen technicians and groups").check();
  await admin.getByLabel(data.groupName).check();
  await admin.getByRole("button", { name: "Save and view" }).click();
  await expect(admin).toHaveURL(/\/dashboard\?dashboard=d%3A|\/dashboard\?dashboard=d:/);
  await expect(admin.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(admin.getByRole("group", { name: "Releases overview" })).toBeVisible();
  await expect(admin.getByRole("heading", { name: "Unassigned and open requests", level: 2 })).toBeVisible();
  await expect(admin.getByRole("link", { name: "Edit dashboard", exact: true })).toBeVisible();
  // A custom dashboard is not customised like the built-in ones; its owner arranges it on Home (Phase 391).
  await expect(admin.getByRole("link", { name: "Arrange widgets" })).toHaveAttribute("href", /arrange=1/);
  await expect(admin.getByRole("link", { name: "Customise" })).toHaveCount(0);
  // The filter keeps the dashboard; the wall screen shows it by name.
  const dashboardParam = new URL(admin.url()).searchParams.get("dashboard")!;
  await admin.getByRole("form", { name: "Dashboard filter" }).getByLabel("Group", { exact: true }).selectOption(data.group);
  await expect(admin).toHaveURL(new RegExp(`group=${data.group}`));
  expect(new URL(admin.url()).searchParams.get("dashboard")).toBe(dashboardParam);
  await admin.getByRole("link", { name: "Wall screen" }).click();
  await expect(admin).toHaveURL(/\/wall\?dashboard=d/);
  await expect(admin.getByRole("heading", { level: 1 })).toHaveText(name);

  // A technician in the group finds it, may not edit it, and copies it.
  const tech = await (await browser.newContext()).newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/dashboard");
  await tech.locator('[data-menu="dashboards"] summary').click();
  const listed = switcher(tech).getByRole("group", { name: "Custom dashboards" }).getByRole("link").filter({ hasText: name });
  await expect(listed).toContainText(data.adminName);
  await listed.click();
  await expect(tech.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(tech.getByRole("link", { name: "Edit dashboard", exact: true })).toHaveCount(0);
  // Phase 391: only the owner arranges it; the address alone does not open arrange mode.
  await expect(tech.getByRole("link", { name: "Arrange widgets" })).toHaveCount(0);
  await tech.goto(`${tech.url()}&arrange=1`);
  await expect(tech.getByRole("heading", { level: 1 })).toContainText(name);
  await expect(tech.getByRole("button", { name: "Save layout" })).toHaveCount(0);
  await tech.getByRole("link", { name: "Copy dashboard" }).click();
  await expect(tech.getByLabel("Name of your copy")).toHaveValue(`Copy of ${name}`);
  await expect(tech.getByRole("button", { name: "Save dashboard" })).toHaveCount(0);
  await tech.getByRole("button", { name: "Copy dashboard" }).click();
  await expect(tech.getByRole("status")).toContainText("Dashboard created");
  await expect(tech.getByLabel("Name")).toHaveValue(`Copy of ${name}`);
  await expect(rows(tech)).toHaveCount(copied);

  // The owner deletes it; the technician no longer has it (their copy stays).
  admin.on("dialog", (d) => d.accept());
  await admin.goto(editUrl);
  await admin.getByRole("button", { name: "Delete dashboard" }).click();
  await expect(admin).toHaveURL(/\/dashboard\?deleted=dashboard/);
  await tech.goto(`/dashboard?dashboard=${encodeURIComponent(dashboardParam)}`);
  await expect(tech.getByRole("heading", { level: 1 })).not.toContainText(name);
  await tech.locator('[data-menu="dashboards"] summary').click();
  const custom = switcher(tech).getByRole("group", { name: "Custom dashboards" });
  await expect(custom.getByRole("link", { name: new RegExp(`^${name}`) })).toHaveCount(0);
  await expect(custom.getByRole("link", { name: `Copy of ${name}` })).toBeVisible();
});
