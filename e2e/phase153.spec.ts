// Phase 153: a contract saved as a draft, marked active, listed in the reference's views, then
// deleted, restored from the trash and deleted for good (global setup removes the "E2E " contracts).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("a draft contract becomes active, and the trash restores or deletes it", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const name = `E2E P153 Printer care ${Date.now().toString(36)}`;
  await page.goto("/contracts/new");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Starts", { exact: true }).fill(inDays(-10));
  await page.getByLabel("Ends", { exact: true }).fill(inDays(300));
  await page.getByRole("button", { name: "Save Draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByText("DRAFT", { exact: true })).toBeVisible();
  const recordUrl = page.url().split("?")[0];
  // The organisation's contract prefix (CT- unless changed).
  const ref = (await page.getByText(/^[A-Z]+-?\d+$/).first().textContent())!;

  // Listed under Draft Contracts, not Open ones.
  const row = page.getByRole("row").filter({ hasText: name });
  await page.goto("/contracts?view=draft");
  await expect(page.getByRole("heading", { level: 1, name: "Draft Contracts" })).toBeVisible();
  await expect(row).toContainText("Draft");
  await page.goto("/contracts?view=open");
  await expect(row).toHaveCount(0);

  // Mark as Active: an open contract like any other.
  await page.goto(recordUrl);
  await page.getByRole("group", { name: "Record actions" }).getByRole("button", { name: "Mark as Active" }).click();
  await expect(page.getByText("DRAFT", { exact: true })).toHaveCount(0);
  await page.goto("/contracts?view=open");
  await expect(row).toContainText("Active");
  await expect(row).toContainText(ref);

  // Ticked and deleted, it waits in the trash; restored, it is back.
  await page.goto("/contracts");
  await row.getByRole("checkbox", { name: `Select ${ref}` }).check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.goto("/contracts?view=trash");
  await expect(page.getByRole("heading", { level: 1, name: "Trashed Contracts" })).toBeVisible();
  await expect(page.getByText(/deleted for good after 30 days/)).toBeVisible();
  await row.getByRole("checkbox", { name: `Select ${ref}` }).check();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.goto("/contracts");
  await expect(row).toBeVisible();

  // Deleted again, then for good from the trash.
  await row.getByRole("checkbox", { name: `Select ${ref}` }).check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.goto("/contracts?view=trash");
  await row.getByRole("checkbox", { name: `Select ${ref}` }).check();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(row).toHaveCount(0);
  expect((await page.goto(recordUrl))?.status()).toBe(404);
});
