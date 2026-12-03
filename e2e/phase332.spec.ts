import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 332: an order's Required by holds a day, kept as its midnight UTC. The History showed it as
// a date and time in the viewer's zone ("14 Jan 2027, 5:30 am"; west of UTC, the day before), and
// an edit page's refusal as the stored text ("changed to 2027-01-14T00:00:00.000Z"). Both now show
// the day alone. The checks allow any date format the desk is set to: a day has no time, so no ":".
// Global setup removes "E2E " records.

const refusal = (page: Page) => page.getByRole("region", { name: "Changed since you opened this page" });

test("an order's Required by reads as the day typed, in its refusal and its History", async ({ page }) => {
  test.setTimeout(180_000);
  const name = `E2E P332 ${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/purchases/new");
  await page.getByLabel("Title", { exact: true }).fill(name);
  await page.getByLabel("Line 1 product").selectOption({ label: "27-inch monitor" });
  await page.getByLabel("Line 1 quantity").fill("2");
  await page.getByLabel("Line 1 unit price").fill("280");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  const url = page.url().split("?")[0];

  // This tab opens the edit form; another sets Required by meanwhile.
  await page.goto(`${url}/edit`);
  await page.getByLabel("Required by").fill("2027-02-01");
  const other = await page.context().newPage();
  await other.goto(`${url}/edit`);
  await other.getByLabel("Required by").fill("2027-01-14");
  await other.getByRole("button", { name: "Save draft" }).click();
  await other.waitForURL(url, { timeout: 30_000 });
  await other.close();

  // The refusal names the day the other tab typed, not the stored text.
  await page.getByRole("button", { name: "Save draft" }).click();
  const box = refusal(page);
  await expect(box).toBeVisible({ timeout: 15_000 });
  await expect(box).toContainText(/Required by: changed to [^:]*2027[^:]* by E2E Admin, /);
  await expect(box).not.toContainText("T00:00");

  // Saved anyway; the History lists both changes as days, with no time.
  await box.getByLabel("Save anyway, replacing those changes with the values here").check();
  await page.getByRole("button", { name: "Save draft" }).click();
  await page.waitForURL(url, { timeout: 30_000 });
  await page.goto(`${url}?tab=history`);
  const lines = page.locator("li li").filter({ hasText: "Required by:" });
  await expect(lines).toHaveCount(2, { timeout: 15_000 });
  await expect(lines.filter({ hasText: "empty" })).toHaveText(/^Required by: empty → [^:]*2027$/);
  await expect(lines.filter({ hasNotText: "empty" })).toHaveText(/^Required by: [^:]*2027 → [^:]*2027$/);
});
