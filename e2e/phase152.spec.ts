// Phase 152: the reference's maintenance list and record: IDs per kind, states, the module switch
// and filters, Generate now, Suspend and Activate, the generated records with their own tab, the
// month calendar and bulk delete (global setup removes the "E2E " schedules).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("maintenance is listed by module and state, and its record shows what it raised", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const name = `E2E P152 Rotate the logs ${Date.now().toString(36)}`;
  await page.goto("/maintenance?new=1");
  await page.getByLabel("Schedule name").fill(name);
  await page.getByLabel("Subject of each record").fill(`${name} run`);
  await page.getByLabel("First run").fill("2030-01-07T09:00");
  await page.getByRole("button", { name: "Add schedule" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  const recordUrl = page.url().split("?")[0];
  const ref = (await page.getByText(/^RQM-\d+$/).first().textContent())!;
  await expect(page.getByText("Active", { exact: true }).first()).toBeVisible();

  // Generate now raises a request, listed on the Generated Requests tab and marked on the calendar.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("group", { name: "Record actions" }).getByRole("button", { name: "Generate now" }).click();
  await expect(page.getByText(/Raised request/).first()).toBeVisible();
  await page.getByRole("link", { name: "Generated Requests" }).click();
  const generated = page.getByRole("region", { name: "Generated requests" });
  await expect(generated.getByRole("link", { name: `${name} run` })).toBeVisible();
  await page.getByRole("navigation", { name: "Generated period" }).getByRole("link", { name: "Last month" }).click();
  await expect(generated.getByText("No requests raised in this period.")).toBeVisible();
  await expect(page.getByRole("group", { name: /^Runs in / })).toContainText("generated");

  // Suspended, it moves to the Suspended filter.
  await page.getByRole("group", { name: "Record actions" }).getByRole("button", { name: "Suspend" }).click();
  await expect(page.getByRole("group", { name: "Record actions" }).getByRole("button", { name: "Activate" })).toBeVisible();
  await page.goto("/maintenance?module=requests&state=suspended");
  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText(ref);
  await expect(row).toContainText("Suspended");
  await page.goto("/maintenance?module=requests&state=active");
  await expect(row).toHaveCount(0);

  // The row's menu activates it again.
  await page.goto("/maintenance?module=requests");
  await row.locator(`summary[aria-label="Actions for ${ref}"]`).click();
  await row.getByRole("button", { name: "Activate" }).click();
  await expect(row).toContainText("Active");

  // Other modules have their own columns.
  await page.goto("/maintenance?module=changes");
  await expect(page.getByRole("heading", { level: 1, name: "Maintenance · Changes" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Change Owner" })).toBeVisible();

  // Ticked and deleted from the list.
  await page.goto("/maintenance?module=requests");
  await row.getByRole("checkbox", { name: `Select ${ref}` }).check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect((await page.goto(recordUrl))?.status()).toBe(404);
});
