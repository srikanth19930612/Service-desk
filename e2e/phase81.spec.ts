// Phase 81: the checklist item library, checklists built from it, and items that ask for a value.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("library items with inputs are used by checklists and answered on a request", async ({ page }) => {
  test.setTimeout(150_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A radio item in the library, and two more from a CSV file.
  await page.goto("/admin/checklist-items");
  await page.getByLabel("Item name").fill("E2E P81 Power on");
  await page.getByRole("radiogroup", { name: "Additional input" }).getByLabel("Radio button").check();
  await page.getByLabel("Options").fill("Yes\nNo");
  await page.getByRole("button", { name: "Add item" }).click();
  await expect(page.getByRole("link", { name: "E2E P81 Power on" })).toBeVisible();
  await page.getByLabel("CSV file").setInputFiles({
    name: "e2e-p81-items.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Item name,Additional input,Options\nE2E P81 Serial,text,\nE2E P81 RAM,numeric,\n"),
  });
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByText("Imported 2 items.")).toBeVisible();

  // A checklist: one typed line (a new library item) and one existing item.
  await page.goto("/admin/work-templates/checklist-new");
  await page.getByLabel("Name", { exact: true }).fill("E2E P81 Server");
  await page.getByLabel("Items").fill("E2E P81 Label the box");
  await page.getByText("Add existing items").click();
  await page.getByRole("checkbox", { name: /E2E P81 Power on/ }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P81 Server" })).toBeVisible();

  // On a request: the radio item needs a choice before it is done.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P81 checklist values");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P81 checklist values" })).toBeVisible();
  const number = page.url().match(/\/requests\/(\d+)/)![1];
  await page.goto(`/requests/${number}?tab=checklists`);
  await page.getByLabel("Checklist", { exact: true }).selectOption({ label: "E2E P81 Server" });
  await page.getByRole("button", { name: "Add checklist" }).click();
  await expect(page.getByRole("heading", { name: /E2E P81 Server \(0\/2\)/ })).toBeVisible();
  const power = page.locator('li[data-checklist-item="E2E P81 Power on"]');
  await power.getByRole("button", { name: "Done" }).click();
  await expect(power.getByText("Provide a value for this item.").first()).toBeVisible();
  await power.getByLabel("Yes").check();
  await power.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("heading", { name: /E2E P81 Server \(1\/2\)/ })).toBeVisible();
  await expect(power).toContainText("Yes");
  await expect(power.getByRole("button", { name: "Undo" })).toBeVisible();

  // Renaming the item shows in the checklist; the request keeps its copy.
  await page.goto("/admin/checklist-items");
  await page.getByRole("link", { name: "E2E P81 Power on" }).click();
  await expect(page.getByText("Used in: E2E P81 Server.")).toBeVisible();
  await page.getByLabel("Item name").fill("E2E P81 Powered on");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E P81 Powered on" })).toBeVisible();
  await page.goto("/admin/work-templates");
  await page.getByRole("link", { name: "E2E P81 Server" }).click();
  await expect(page.getByLabel("Items")).toHaveValue(/E2E P81 Powered on/);
  await page.goto(`/requests/${number}?tab=checklists`);
  await expect(page.locator('li[data-checklist-item="E2E P81 Power on"]')).toBeVisible();
});
