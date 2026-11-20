import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 249: the reference's Request Status on the Resolution form: the statuses the life cycle allows,
// Resolved picked at first; the current status saves the resolution alone, another moves the request.

test("the resolution sets the request's status", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P249 ${Date.now().toString(36).slice(-5)} Laptop dock`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  const status = page.locator('aside select[name="statusId"]');

  await page.goto(`${url}?tab=details`);
  const choice = page.getByLabel("Request status");
  await expect(choice.locator("option:checked")).toHaveText("Resolved");
  await expect(choice.locator("option", { hasText: "Open (as now)" })).toHaveCount(1);

  // As now: the resolution alone.
  await page.getByLabel("Resolution", { exact: true }).fill("Swapped the dock's power brick.");
  await choice.selectOption({ label: "Open (as now)" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Resolution saved.", { exact: true })).toBeVisible();
  await expect(status.locator("option:checked")).toHaveText("Open");

  // Another status: the request moves with its resolution.
  await choice.selectOption({ label: "In Progress" });
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Resolution saved; the request is now In Progress.")).toBeVisible();
  // The side panel's select keeps what it showed until the page loads again.
  await page.reload();
  await expect(status.locator("option:checked")).toHaveText("In Progress");
  await expect(page.getByLabel("Request status").locator("option:checked")).toHaveText("Resolved");

  // Closed: completed with it.
  await page.getByLabel("Request status").selectOption({ label: "Closed" });
  await page.getByRole("button", { name: "Apply" }).click();
  // Completed, the form gives way to the resolution as read (and its message with it).
  await expect(page.locator("aside")).toContainText(/Closed\s*:/, { timeout: 15_000 });
  await expect(page.getByLabel("Request status")).toHaveCount(0);
  await expect(page.getByText("Swapped the dock's power brick.")).toBeVisible();
});
