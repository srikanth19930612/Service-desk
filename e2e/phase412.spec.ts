import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 412: the lists of people have the other lists' Table settings: Compact rows kept for the
// person and apart for requesters and technicians, a column to sort by, and rows per page.

const settings = (page: Page) => page.locator('details[data-menu="table-settings"]');
const table = (page: Page) => page.locator("main table").first();

async function open(page: Page) {
  await expect(async () => {
    await openDetails(settings(page));
    await expect(settings(page).getByLabel("Display density")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

async function setDensity(page: Page, label: "Compact" | "Comfort") {
  await open(page);
  await settings(page).getByLabel("Display density").selectOption({ label });
  await settings(page).getByRole("button", { name: "Save density" }).click();
  await expect(settings(page).getByText(`${label} rows.`)).toBeVisible({ timeout: 15_000 });
}

const rowHeight = async (page: Page) => (await table(page).locator("tbody tr").first().boundingBox())!.height;

test("requesters have a compact view of their own, in the tab and in Setup", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requesters?q=E2E+Requester");
  await expect(table(page)).not.toHaveAttribute("data-density", "compact");
  const comfort = await rowHeight(page);
  await setDensity(page, "Compact");
  await page.reload();
  await expect(table(page)).toHaveAttribute("data-density", "compact");
  expect(await rowHeight(page)).toBeLessThan(comfort);

  await page.goto("/admin/users?type=REQUESTER");
  await expect(table(page)).toHaveAttribute("data-density", "compact");
  // Technicians are a list of their own: still Comfort, with no job title to sort by.
  await page.goto("/admin/users?type=TECHNICIAN");
  await expect(table(page)).not.toHaveAttribute("data-density", "compact");
  await open(page);
  await expect(settings(page).getByLabel("Sort by column").locator("option")).toHaveText(["Name, A to Z", "Name", "Email", "Site", "Department"]);

  await page.goto("/requesters");
  await setDensity(page, "Comfort");
  await page.reload();
  await expect(table(page)).not.toHaveAttribute("data-density", "compact");
});

test("requesters sort by a column and keep it, and the rows per page, through a search", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requesters");
  await open(page);
  await settings(page).getByLabel("Sort by column").selectOption({ label: "Email" });
  await settings(page).getByLabel("Order").selectOption({ label: "Descending" });
  await settings(page).getByLabel("Records per page").selectOption({ label: "10" });
  await settings(page).getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page).toHaveURL(/sort=email&dir=desc&size=10/);

  await page.getByLabel("Search users").fill("e2e.test");
  await page.getByLabel("Search users").press("Enter");
  await expect(page).toHaveURL(/q=e2e\.test/);
  await expect(page).toHaveURL(/sort=email&dir=desc&size=10/);
  const emails = await table(page).locator("tbody tr td:nth-child(2)").allTextContents();
  expect(emails.length).toBeGreaterThan(1);
  expect(emails.length).toBeLessThanOrEqual(10);
  const order = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  expect(emails).toEqual([...emails].sort((a, b) => order.compare(b, a)));
});
