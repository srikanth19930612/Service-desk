// Phase 183: a task is not closed while a task it waits on is open: refused on the task's page with
// the reason, and the whole chain closes when both are selected on the project's Tasks tab (global
// setup removes the "E2E " projects).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a task waiting on an open task is not closed; the whole chain closes together", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const [order, fit] = [`E2E P183 ${run} Order racks`, `E2E P183 ${run} Fit racks`];
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P183 ${run} Server room`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P183 ${run} Server room`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=tasks`);
  for (const title of [order, fit]) {
    await page.getByLabel("Quick add a task").fill(title);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible({ timeout: 15_000 });
  }

  // Fitting waits on ordering.
  await page.getByRole("link", { name: fit, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: fit })).toBeVisible({ timeout: 30_000 });
  const fitUrl = page.url().split("?")[0];
  await page.goto(`${fitUrl}?tab=dependency`);
  await page.getByLabel("Preceding task").selectOption({ label: order });
  await page.getByRole("button", { name: "Add preceding task" }).click();
  await expect(page.getByRole("link", { name: order, exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("It cannot be closed until every task it waits on is closed or canceled")).toBeVisible();

  // Close is refused, with the reason.
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByText(`This task waits on "${order}", which is still open. Close it first`)).toBeVisible({ timeout: 15_000 });
  await page.goto(fitUrl);
  await expect(page.locator("aside").getByText("Open", { exact: true })).toBeVisible();

  // Both selected on the Tasks tab, the dependent one first: both close.
  await page.goto(`${projectUrl}?tab=tasks`);
  await page.getByRole("checkbox", { name: `Select ${fit}`, exact: true }).check();
  await page.getByRole("checkbox", { name: `Select ${order}`, exact: true }).check();
  await page.getByRole("button", { name: "Close selected tasks" }).click();
  await expect(page.getByText("2 task(s) closed.")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("summary").filter({ hasText: fit })).toContainText("100%");
});
