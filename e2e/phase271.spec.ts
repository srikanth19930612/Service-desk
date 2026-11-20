import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 271: the reference's "Time Elapsed by Changes in Status / Group / Technician" in the report
// library: a request's stays one by one, with who changed them, the first the value it was raised with
// and the last still running (minutes depend on the time of day in working hours, so they are not
// checked). Global setup removes the "E2E " requests.

test("time elapsed by changes in status and technician", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P271 ${Date.now().toString(36).slice(-5)} Door sensor`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const number = page.url().split("?")[0].split("/").pop()!;
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.getByRole("button", { name: "Pick up" })).toHaveCount(0, { timeout: 15_000 });
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "In Progress" });
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByRole("combobox", { name: "Status", exact: true }).locator("option:checked")).toHaveText("In Progress", { timeout: 15_000 });
  await expect(page.getByText("Updated.", { exact: true })).toBeVisible();
  // The properties started again from the picked-up request: the Update kept its technician.
  await expect(page.getByRole("combobox", { name: "Technician", exact: true }).locator("option:checked")).toHaveText("E2E Admin");

  // From the report library: each status one by one.
  await page.goto("/reports");
  await page.getByRole("link", { name: "Time elapsed by changes in status" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Time elapsed by changes in status" })).toBeVisible();
  const rows = page.locator(`tr[data-request="${number}"]`);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText(subject);
  await expect(rows.nth(0)).toContainText("Open");
  await expect(rows.nth(0)).toContainText("E2E Admin(raised)");
  await expect(rows.nth(1)).toContainText("In Progress");
  await expect(rows.nth(1)).toContainText("Still now");
  await expect(rows.nth(1)).toContainText("E2E Admin");

  // Each technician instead: the report stays on the changes one by one.
  await page.getByLabel("Status, group or technician").selectOption({ label: "Technician" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page).toHaveURL(/view=changes/);
  await expect(page.getByRole("heading", { level: 1, name: "Time elapsed by changes in technician" })).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Unassigned");
  await expect(rows.nth(1)).toContainText("E2E Admin");
  await expect(rows.nth(1)).toContainText("Still now");

  // Back to the totals, and the request's link to its own analysis.
  await page.getByLabel("Report").selectOption({ label: "Total time elapsed under each …" });
  await page.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Total time elapsed under each technician" })).toBeVisible();
  await page.locator(`tr[data-request="${number}"]`).first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/requests/${number}\\?tab=status-time`));
});
