import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 236: the request page's Requester details as the reference has them: the full details on
// demand, and the requester's requests in a dialog with the reference's views.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
}

test("the side panel shows the requester's details and their requests by view", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const older = `E2E P236 ${run} Older`;
  const newer = `E2E P236 ${run} Newer`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await newRequest(page, older);
  await newRequest(page, newer);

  const card = page.locator("[data-requester-details]");
  await expect(card.getByRole("heading", { name: "Requester details" })).toBeVisible();
  await expect(card).toContainText("E2E Requester");
  // The latest few stay listed, as before.
  await expect(card.getByRole("heading", { name: "Previous requests from E2E Requester" })).toBeVisible();

  // Full details on demand.
  await expect(card.getByText("Job title")).toHaveCount(0);
  await card.getByText("View full details").click();
  await expect(card.getByText("Hide full details")).toBeVisible();
  for (const label of ["Employee ID", "Phone", "Mobile", "Job title", "Site", "Department", "Reporting manager"]) await expect(card.getByText(label, { exact: true })).toBeVisible();

  // All their requests, in the reference's views.
  await card.getByRole("button", { name: "Previous requests" }).click();
  const dialog = page.getByRole("dialog", { name: "View requests by E2E Requester" });
  await expect(dialog).toBeVisible();
  const subjects = dialog.locator("tbody tr").getByRole("link");
  await expect(subjects.first()).toHaveText(newer, { timeout: 15_000 });
  await expect(subjects.nth(1)).toHaveText(older);
  await expect(dialog.locator("[data-range]")).toHaveText(/^1 - \d+ of \d+$/);
  const views = dialog.getByRole("combobox", { name: "Requests by the requester" });
  for (const v of ["All requests", "Pending requests", "Requests on hold", "Completed requests", "Open requests", "Closed requests"]) await expect(views.locator("option", { hasText: v })).toHaveCount(1);
  await views.selectOption({ label: "Closed requests" });
  await expect(dialog.getByRole("link", { name: newer })).toHaveCount(0, { timeout: 15_000 });
  await views.selectOption({ label: "Open requests" });
  await expect(dialog.getByRole("link", { name: newer })).toBeVisible({ timeout: 15_000 });

  // A row opens that request.
  await dialog.getByRole("link", { name: older }).click();
  await expect(page.getByRole("heading", { level: 1, name: older })).toBeVisible({ timeout: 30_000 });
});
