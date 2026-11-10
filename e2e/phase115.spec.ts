// Phase 115: an additional field of tasks placed on its own in the default task layout. A
// request's task form shows it right after the title; the previous default comes back afterwards
// (global setup removes the field and the layout).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const STANDARD = "Default task layout";

async function saveLayout(page: Page) {
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page).toHaveURL(/\/admin\/task-layouts$/);
}

test("a task layout places an additional field on its own", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/record-fields/new?module=TASK");
  await page.getByLabel("Label").fill("E2E P115 Cost centre");
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/);

  await page.goto("/admin/task-layouts");
  const previous = (await page.getByRole("row").filter({ hasText: "Default" }).first().getByRole("link").first().textContent())!.trim();
  const row = "E2E P115 Cost centre (additional field)";
  try {
    await page.goto("/admin/task-layouts/new");
    await page.getByLabel("Layout name").fill("E2E P115 Cost first");
    await page.getByLabel("Make this the default layout").check();
    await expect(page.getByLabel(`Section of ${row}`)).toHaveValue("");
    await page.getByLabel(`Section of ${row}`).selectOption("1");
    await page.getByLabel(`Order of ${row}`).fill("1");
    await saveLayout(page);

    // A request's Add task form: the field sits right after the title, not in the block.
    await page.goto("/requests?q=E2E%20visible%20to%20group%20A");
    await page.getByRole("link", { name: "E2E visible to group A" }).first().click();
    await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Tasks" }).click();
    const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
    await expect(addForm.getByLabel("E2E P115 Cost centre")).toBeVisible();
    const names = await addForm.locator("[name]").evaluateAll((els) => els.map((e) => e.getAttribute("name")!));
    const cost = names.findIndex((n) => n.startsWith("cf.e2e_p115"));
    expect(cost).toBeGreaterThan(-1);
    expect(cost).toBeLessThan(names.indexOf("ownerId"));
    await expect(addForm.getByRole("group", { name: "Additional fields" })).toHaveCount(0);
  } finally {
    await page.goto("/admin/task-layouts");
    await page.getByRole("link", { name: previous === STANDARD ? "E2E P115 Cost first" : previous, exact: true }).click();
    if (previous === STANDARD) {
      // Back to the standard arrangement (global setup removes the layout on the next run).
      await page.getByLabel(`Section of ${row}`).selectOption("");
    } else {
      await page.getByLabel("Make this the default layout").check();
    }
    await saveLayout(page);
  }
});
