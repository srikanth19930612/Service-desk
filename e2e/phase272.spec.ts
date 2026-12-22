import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, signIn } from "./helpers";

// Phase 272: the properties panel and Assign send only the properties changed on the page. A page
// drawn before the request changed elsewhere (another tab, another person) keeps those changes when
// it saves something else: the new priority stays when the status is updated, and the technician
// who picked it up stays when Assign changes only the group. Global setup removes the "E2E " requests.

// The properties panel's own selects (Assign's popover has fields of the same names).
const box = (p: Page, name: string) => p.locator(`select[aria-label="${name}"]`);
const shown = (p: Page, name: string) => box(p, name).locator("option:checked");

test("a page drawn before another change saves only what was changed on it", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P272 ${Date.now().toString(36).slice(-5)} Badge reader`;
  await holdStill(page); // Phase 402 would draw it again
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];
  await expect(shown(page, "Priority")).not.toHaveText("High");

  // Another tab gives the request a priority.
  const other = await page.context().newPage();
  await other.goto(url);
  await box(other, "Priority").selectOption({ label: "High" });
  await other.getByRole("button", { name: "Update" }).click();
  await expect(other.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });

  // This page still shows no priority; updating the status keeps the other tab's priority.
  await box(page, "Status").selectOption({ label: "In Progress" });
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(shown(page, "Status")).toHaveText("In Progress");
  await expect(shown(page, "Priority")).toHaveText("High");

  // The other tab picks it up; Assign here (drawn before) changes only the group and keeps the technician.
  await other.reload();
  await other.getByRole("button", { name: "Pick up" }).click();
  await expect(other.getByRole("button", { name: "Pick up" })).toHaveCount(0, { timeout: 15_000 });
  await page.locator("summary", { hasText: "Assign" }).click();
  await expect(page.locator("#assign-technician option:checked")).toHaveText("— Unassigned —");
  await page.locator("#assign-group").selectOption({ label: "E2E Group A" });
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.locator("details", { has: page.locator("#assign-group") }).getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(shown(page, "Technician")).toHaveText("E2E Admin");
  await expect(shown(page, "Group")).toHaveText("E2E Group A");
  await expect(shown(page, "Priority")).toHaveText("High");
  await other.close();
});
