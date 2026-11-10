// Phase 87: Export data — a job per export, its file downloaded, and deleted.
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("an admin exports modules and downloads the file", async ({ page }) => {
  test.setTimeout(120_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/export-data");

  // Nothing chosen: refused.
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByText("Choose at least one module.").first()).toBeVisible();

  // Requests and problems as one workbook.
  await page.getByLabel("Requests", { exact: true }).check();
  await page.getByLabel("Problems", { exact: true }).check();
  await page.getByRole("radiogroup", { name: "Format" }).getByLabel("XLSX").check();
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByText(/^Export ready: export-.*\.xlsx\.$/)).toBeVisible();
  const row = page.locator("tr[data-export]").first();
  await expect(row).toContainText("Done");
  await expect(row).toContainText("Requests (");
  const [download] = await Promise.all([page.waitForEvent("download"), row.getByRole("link", { name: /\.xlsx$/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^export-.*\.xlsx$/);
  const bytes = await readFile(await download.path());
  // An XLSX is a ZIP: it starts with a local file header.
  expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");

  const id = await row.getAttribute("data-export");
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator(`tr[data-export="${id}"]`)).toHaveCount(0);
});
