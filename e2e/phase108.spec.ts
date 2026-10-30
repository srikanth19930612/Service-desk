// Phase 108: standalone activities follow the default task layout. A default layout that
// titles section 1 and leaves Details out arranges the new and edit forms, and saving an
// activity keeps the details it already had (seen once the layout is back). The previous
// default comes back afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const STANDARD = "Default task layout";

async function saveLayout(page: Page) {
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page).toHaveURL(/\/admin\/task-layouts$/);
}

test("standalone activities follow the default task layout", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // An activity with details, under today's layout.
  await page.goto("/activities/new");
  await page.getByLabel("Title").fill("E2E P108 Patch servers");
  await page.getByLabel("Details").fill("E2E P108 keep these details");
  await page.getByRole("button", { name: "Create activity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P108 Patch servers" })).toBeVisible();
  const activityUrl = page.url();

  await page.goto("/admin/task-layouts");
  const previous = (await page.getByRole("row").filter({ hasText: "Default" }).first().getByRole("link").first().textContent())!.trim();
  try {
    await page.goto("/admin/task-layouts/new");
    await page.getByLabel("Layout name").fill("E2E P108 No details");
    await page.getByLabel("Make this the default layout").check();
    await page.getByLabel("Section 1", { exact: true }).fill("Work");
    await page.getByLabel("Section of Description").selectOption("");
    await saveLayout(page);

    await page.goto("/activities/new");
    await expect(page.getByRole("heading", { name: "Work" })).toBeVisible();
    await expect(page.locator('form [name="description"]')).toHaveCount(0);
    await expect(page.getByLabel("Title")).toBeVisible();

    // Saving the activity leaves the details it had.
    await page.goto(activityUrl);
    await expect(page.locator('form [name="description"]')).toHaveCount(0);
    await page.getByLabel("Title").fill("E2E P108 Patch all servers");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E P108 Patch all servers" })).toBeVisible();
  } finally {
    await page.goto("/admin/task-layouts");
    await page.getByRole("link", { name: previous === STANDARD ? "E2E P108 No details" : previous, exact: true }).click();
    if (previous === STANDARD) {
      // Back to the standard arrangement (global setup removes the layout on the next run).
      await page.getByLabel("Section 1", { exact: true }).fill("");
      await page.getByLabel("Section of Description").selectOption("1");
      await page.getByLabel("Order of Description").fill("5");
    } else {
      await page.getByLabel("Make this the default layout").check();
    }
    await saveLayout(page);
  }
  // With the layout back, the details are still there.
  await page.goto(activityUrl);
  await expect(page.getByLabel("Details")).toHaveValue("E2E P108 keep these details");
});
