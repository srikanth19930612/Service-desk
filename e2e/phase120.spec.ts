// Phase 120: the request's dates on the technicians' form. The new form has none; the edit
// form shows Created date, Due by date and Response due date to set, Responded time and
// Completed time to read; a due date typed there is kept; the designer lists the fields.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a technician sets the due date on the edit form, where the layout places it", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Nothing to date on a request that does not exist yet.
  await page.goto("/requests/new");
  await expect(page.getByLabel("Subject *")).toBeVisible();
  await expect(page.getByLabel("Due by date")).toHaveCount(0);
  // No empty strip where the dates would be: every section drawn holds a field.
  await expect(page.locator("form section").filter({ hasNot: page.locator("input, select, textarea") })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P120 Dated request");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P120 Dated request" })).toBeVisible();
  const url = page.url();

  // The edit form: the dates in their own section, the system's two only shown.
  await page.goto(`${url}/edit`);
  await expect(page.getByLabel("Created date")).not.toHaveValue("");
  await expect(page.getByLabel("Responded time")).toHaveValue("Not yet responded");
  await expect(page.getByLabel("Completed time")).toHaveValue("Not yet completed");
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel("Due by date").fill(`${day}T10:00`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P120 Dated request" })).toBeVisible();
  await page.goto(`${url}/edit`);
  await expect(page.getByLabel("Due by date")).toHaveValue(`${day}T10:00`);

  // The designer offers the fields like any other.
  await page.goto("/admin/templates/new");
  await expect(page.getByLabel("Section of Due by date (existing requests)", { exact: true })).toHaveValue("5");
  await expect(page.getByLabel("Section of Completed time (existing requests, shown)", { exact: true })).toBeVisible();
});
