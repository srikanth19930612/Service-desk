// Phase 38: CI states, project statuses and project roles are Setup lists.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("project statuses come from Setup, and moving a project on fills in its actual start", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/lookups/project-statuses");
  for (const name of ["Open", "In progress", "On hold", "Closed", "Canceled"]) await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();

  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P38 Intranet redesign");
  await expect(page.getByLabel("Status")).toHaveValue("pstatus_open");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P38 Intranet redesign" })).toBeVisible();
  const url = page.url();
  await page.goto(`${url}/edit`);
  await page.getByLabel("Status").selectOption({ label: "In progress" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P38 Intranet redesign" })).toBeVisible();
  await expect(page.getByText("In progress", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Actual start")).toBeVisible();
  // The list's Pending view goes by the status type (Phase 175); Open is the Open status alone.
  await page.goto("/projects?view=pending");
  await expect(page.getByRole("link", { name: "E2E P38 Intranet redesign" })).toBeVisible();
  await page.goto("/projects?view=open");
  await expect(page.getByRole("link", { name: "E2E P38 Intranet redesign" })).toHaveCount(0);
});

test("a project role from Setup decides what a member may do", async ({ page, browser }) => {
  await asAdmin(page);
  await page.goto("/admin/project-roles");
  for (const name of ["Project admin", "Project manager", "Team leader", "Team member", "Stakeholder"]) await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  // A role that may only add and edit tasks.
  await page.getByRole("link", { name: "New project role" }).click();
  await page.getByLabel("Name").fill("E2E P38 Task runner");
  await page.getByLabel("Tasks: Add").check();
  await page.getByLabel("Tasks: Edit").check();
  await page.getByLabel("Projects: View").check();
  await page.getByLabel("Associated projects").check();
  await page.getByRole("button", { name: "Add role" }).click();
  await expect(page.getByRole("link", { name: "E2E P38 Task runner" })).toBeVisible();

  // The admin's project gets the technician as a member with that role.
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P38 Office Wi-Fi");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P38 Office Wi-Fi" })).toBeVisible();
  const url = page.url();
  await page.goto(`${url}?tab=members`);
  await page.getByRole("combobox", { name: "Person" }).fill("E2E Tech");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "E2E P38 Task runner" });
  await page.getByRole("button", { name: "Add or change member" }).click();
  await expect(page.getByRole("cell", { name: "E2E P38 Task runner" })).toBeVisible();

  // The technician may add a task but not edit the project or add milestones.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asTech(tech);
  await tech.goto(url);
  await expect(tech.getByRole("heading", { level: 1, name: "E2E P38 Office Wi-Fi" })).toBeVisible();
  await expect(tech.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
  await expect(tech.getByRole("button", { name: "Add milestone" })).toHaveCount(0);
  await tech.goto(`${url}?tab=tasks`);
  await tech.getByLabel("Title", { exact: true }).filter({ visible: true }).fill("E2E P38 Survey the floor");
  await tech.getByRole("button", { name: "Add task" }).click();
  await expect(tech.getByText("E2E P38 Survey the floor").first()).toBeVisible();
  await expect(tech.getByRole("button", { name: "Delete task" })).toHaveCount(0);
  await ctx.close();
});

test("a decommissioned CI keeps its place in the CMDB but cannot be linked again", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/lookups/ci-states");
  for (const name of ["Operational", "Non-operational", "Maintenance", "Planned", "Decommissioned"]) await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();

  const types = await page.goto("/cmdb/new");
  expect(types?.status()).toBe(200);
  await page.getByLabel("Name").fill("E2E P38 Old mail server");
  await page.getByLabel("CI type").selectOption({ index: 1 });
  await expect(page.getByLabel("State")).toHaveValue("cistate_operational");
  await page.getByLabel("State").selectOption({ label: "Decommissioned (end of life)" });
  await page.getByRole("button", { name: "Add CI" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P38 Old mail server" })).toBeVisible();
  await expect(page.getByText("Decommissioned", { exact: true }).first()).toBeVisible();

  // The list filters by state.
  await page.goto("/cmdb?state=eol&q=E2E%20P38");
  await expect(page.getByRole("link", { name: "E2E P38 Old mail server" })).toBeVisible();
  await page.goto("/cmdb?state=active&q=E2E%20P38");
  await expect(page.getByRole("link", { name: "E2E P38 Old mail server" })).toHaveCount(0);

  // A problem cannot take it on.
  await page.goto("/problems/new");
  await page.getByLabel("Title").fill("E2E P38 Mail bounces");
  await page.getByRole("button", { name: /^(Create|Add) problem$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P38 Mail bounces" })).toBeVisible();
  await page.goto(`${page.url()}?tab=cis`);
  await page.getByLabel("CI name").fill("E2E P38 Old mail server");
  await page.getByRole("button", { name: "Link CI" }).click();
  await expect(page.getByText("That CI is at end of life; it cannot be linked.")).toBeVisible();
});
