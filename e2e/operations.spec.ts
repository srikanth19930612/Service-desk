import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("a technician raises a purchase order, cannot approve it, and an admin receives it into assets", async ({ page, browser }) => {
  await asTech(page);
  await page.goto("/purchases/new");
  await page.getByLabel("Title").fill("E2E Monitors for the new hires");
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("2");
  await page.getByLabel("Line 1 unit price").fill("280");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Monitors for the new hires" })).toBeVisible();
  const url = page.url();
  await page.getByRole("button", { name: "Send for approval" }).click();
  await expect(page.getByText("You cannot approve your own order.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit decision" })).toHaveCount(0);

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto(url);
  await admin.getByRole("button", { name: "Submit decision" }).click();
  await expect(admin.getByText("Approved", { exact: true }).first()).toBeVisible();
  await admin.getByRole("button", { name: "Mark as ordered" }).click();
  await expect(admin.getByText("Ordered", { exact: true }).first()).toBeVisible();
  await admin.getByLabel(/Arrived now/).fill("2");
  await admin.getByRole("button", { name: "Record received goods" }).click();
  await expect(admin.getByText("Received", { exact: true }).first()).toBeVisible();
  await expect(admin.getByRole("link", { name: /^AST-/ })).toHaveCount(2);
  await ctx.close();
});

test("contracts show when they end, and technicians can read but not change them", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto("/contracts/new");
  await admin.getByLabel("Name").fill("E2E Copier lease");
  await admin.getByLabel("Starts", { exact: true }).fill(inDays(-200));
  await admin.getByLabel("Ends", { exact: true }).fill(inDays(15));
  await admin.getByRole("button", { name: "Add contract" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "E2E Copier lease" })).toBeVisible();
  await expect(admin.getByText("Ending soon")).toBeVisible();
  const url = admin.url();
  // Renew Contract is on the Renewals tab.
  await admin.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Renewals" }).click();
  await admin.getByLabel("New end date").fill(inDays(400));
  await admin.getByRole("button", { name: "Renew" }).click();
  await expect(admin.getByText(/Renewal of/).first()).toBeVisible();
  // The renewal keeps exactly the end date entered.
  // Phase 394: a day reads as the desk writes it.
  const end = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(inDays(400)));
  await expect(admin.getByText(`to ${end}`)).toBeVisible();
  await ctx.close();

  await asTech(page);
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Copier lease" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
  await page.goto("/contracts");
  await expect(page.getByRole("link", { name: "New contract" })).toHaveCount(0);
});

test("a technician plans a project with a milestone and a task on the timeline", async ({ page }) => {
  await asTech(page);
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E Move to the new office");
  await page.getByLabel("Starts", { exact: true }).fill(inDays(0));
  await page.getByLabel("Ends", { exact: true }).fill(inDays(60));
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Move to the new office" })).toBeVisible();
  const url = page.url();
  await page.getByLabel("Milestone").fill("Network ready");
  await page.getByLabel("Due").fill(inDays(30));
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Network ready" })).toBeVisible();

  await page.goto(`${url}?tab=tasks`);
  // The task form follows the default task layout: Due in view, Starts and Done under More details.
  await page.getByLabel("Title", { exact: true }).filter({ visible: true }).fill("Run cabling");
  await page.getByLabel("Due", { exact: true }).fill(inDays(20));
  await page.getByText("More details").click();
  await page.getByLabel("Starts", { exact: true }).fill(inDays(1));
  await page.getByLabel("Done (%)").fill("40");
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText("Run cabling").first()).toBeVisible();

  await page.goto(url);
  await expect(page.getByRole("img", { name: "Project timeline" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "40%" })).toBeVisible();
  await expect(page.getByText("40% done", { exact: true })).toBeVisible();
});

test("an admin schedules preventive maintenance; technicians can see it", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto("/maintenance?new=1");
  await admin.getByLabel("Schedule name").fill("E2E Monthly UPS test");
  await admin.getByLabel("Subject of each record").fill("E2E Test the UPS batteries");
  await admin.getByLabel("First run").fill(`${inDays(3)}T09:00`);
  await admin.getByLabel("Repeats").selectOption("MONTHLY");
  await admin.getByRole("button", { name: "Add schedule" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "E2E Monthly UPS test" })).toBeVisible();
  await expect(admin.getByText(/Next schedule/)).toBeVisible();
  await ctx.close();

  await asTech(page);
  await page.goto("/operations");
  await page.getByRole("link", { name: /Preventive maintenance/ }).click();
  await expect(page.getByRole("link", { name: "E2E Monthly UPS test" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New maintenance" })).toHaveCount(0);
});

test("operations admin pages and reports render", async ({ page }) => {
  await asAdmin(page);
  for (const path of [
    "/operations",
    "/contracts?view=all",
    "/purchases?view=all",
    "/projects?view=all",
    "/maintenance",
    "/admin/operations-settings",
    "/admin/lookups/contract-types",
    "/admin/lookups/cost-centers",
    "/admin/lookups/gl-codes",
    "/reports/lib/purchases-by-status",
    "/reports/lib/contract-value-by-vendor",
  ]) {
    expect((await page.goto(path))?.status(), path).toBe(200);
  }
});
