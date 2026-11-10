// Phase 100: a task layout chosen on a task template. A task added from the template gets that
// form (Priority moved up, Description hidden), and saving it keeps the hidden description.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a template's task layout arranges the form of tasks added from it", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The layout: Priority right after Title, Description not shown.
  await page.goto("/admin/task-layouts");
  await page.getByRole("link", { name: "New task layout" }).click();
  await page.getByLabel("Layout name").fill("E2E P100 Compact");
  await page.getByLabel("Section 1", { exact: true }).fill("Work");
  await page.getByLabel("Section of Priority").selectOption("1");
  await page.getByLabel("Order of Priority").fill("1");
  await page.getByLabel("Section of Description").selectOption("");
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page.getByRole("link", { name: "E2E P100 Compact" })).toBeVisible();

  // The template that uses it.
  await page.goto("/admin/work-templates/task-new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P100 Toner");
  await page.getByLabel("Task title").fill("E2E P100 Swap the toner");
  await page.getByLabel("Description", { exact: true }).fill("Black cartridge");
  await page.getByLabel("Task layout").selectOption({ label: "E2E P100 Compact" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P100 Toner" })).toBeVisible();

  // A task added from it.
  await page.goto("/requests?q=E2E%20visible%20to%20group%20A");
  await page.getByRole("link", { name: "E2E visible to group A" }).first().click();
  await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Tasks" }).click();
  await page.getByLabel("Task template").selectOption({ label: "E2E P100 Toner" });
  await page.getByRole("button", { name: "Add from template" }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E P100 Swap the toner" });
  await expect(row).toContainText("Black cartridge");

  await row.getByText("Edit details").click();
  const form = row.locator("form");
  await expect(form.getByRole("heading", { name: "Work" })).toBeVisible();
  await expect(form.getByLabel("Description", { exact: true })).toHaveCount(0);
  // Priority comes before Owner.
  const labels = await form.locator("label.field-label").allTextContents();
  expect(labels.indexOf("Priority")).toBeLessThan(labels.indexOf("Owner"));
  expect(labels[0]).toBe("Title");
  await form.getByLabel("Title").fill("E2E P100 Swap the black toner");
  await form.getByRole("button", { name: "Save task" }).click();
  const saved = page.getByRole("row").filter({ hasText: "E2E P100 Swap the black toner" });
  // The hidden description is kept.
  await expect(saved).toContainText("Black cartridge");

  // The layout lists its template.
  await page.goto("/admin/task-layouts");
  await page.getByRole("link", { name: "E2E P100 Compact" }).click();
  await expect(page.getByRole("link", { name: "E2E P100 Toner" })).toBeVisible();
});
