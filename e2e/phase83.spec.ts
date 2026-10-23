// Phase 83: licence details (organisation licence, site, purchased for, renewal type) and
// downgrade rights with their own keys.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a licence records its details and downgrade rights", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/assets/software/licenses/new");
  await page.getByLabel("Software").selectOption({ label: "Office suite" });
  await page.getByLabel("Licence name").fill("E2E P83 Office deal");
  await page.getByLabel("Seats").fill("10");
  await page.getByLabel("Allocated to site").selectOption({ index: 1 });
  await page.getByLabel("Purchased for").selectOption({ index: 1 });
  await page.getByLabel("Renewal type").selectOption({ label: "Annual" });
  await page.getByRole("button", { name: "Add licence" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P83 Office deal" })).toBeVisible();
  await expect(page.getByText("Renewal type", { exact: true }).locator("..")).toContainText("Annual");

  // An organisation licence drops its site.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("radiogroup", { name: "Organisation licence" }).getByLabel("Yes").check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).not.toHaveURL(/\/edit$/);
  await expect(page.getByRole("heading", { level: 1, name: "E2E P83 Office deal", exact: true })).toBeVisible();
  const site = page.getByText("Allocated to site", { exact: true }).locator("..");
  await expect(site).toContainText("—");

  // Downgrade rights: another title with its own key, shown to asset admins.
  await page.getByLabel("Software", { exact: true }).selectOption({ label: "Remote support tool" });
  await page.getByLabel("Licence key").fill("E2E-DOWN-1234");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const right = page.locator('tr[data-downgrade="Remote support tool"]');
  await expect(right).toContainText("E2E-DOWN-1234");
  await right.getByRole("button", { name: "Remove" }).click();
  await expect(right).toHaveCount(0);
  await page.goto(`${page.url().split("?")[0]}?tab=history`);
  await expect(page.getByText("Downgrade right added")).toBeVisible();
  await expect(page.locator("ol")).not.toContainText("E2E-DOWN-");
});
