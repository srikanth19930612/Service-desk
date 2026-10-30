// Phase 112: copying a task layout from Setup, and project tasks following the default task
// layout. A default layout that titles section 1 and hides % completed arranges the project's
// task forms; saving a task under it keeps its progress. The previous default comes back.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const STANDARD = "Default task layout";

async function saveLayout(page: Page) {
  await page.getByRole("button", { name: "Save layout" }).click();
  await expect(page).toHaveURL(/\/admin\/task-layouts$/);
}

test("a task layout is copied, and project tasks follow the default layout", async ({ page }) => {
  test.setTimeout(180_000);
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // Copy and edit: the copy opens, named as asked.
  await page.goto("/admin/task-layouts");
  await page.getByLabel("Copy as").fill("E2E P112 Copy");
  await page.getByRole("button", { name: "Copy and edit" }).click();
  await expect(page).toHaveURL(/\/admin\/task-layouts\/[a-z0-9]+$/);
  await expect(page.getByLabel("Layout name")).toHaveValue("E2E P112 Copy");
  await expect(page.getByLabel("Make this the default layout")).not.toBeChecked();
  // A copy with a name already taken is refused.
  await page.goto("/admin/task-layouts");
  await page.getByLabel("Copy as").fill("E2E P112 Copy");
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByText("A layout with that name exists.").first()).toBeVisible();

  // A project with a task at 40%, under today's layout.
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P112 Refit");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P112 Refit" })).toBeVisible();
  const projectUrl = page.url().split("?")[0];
  const tasksTab = async () => {
    await page.goto(`${projectUrl}?tab=tasks`);
    await expect(page.getByRole("heading", { name: "Add a task" })).toBeVisible();
  };
  await tasksTab();
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await addForm.getByLabel("Title").fill("E2E P112 Paint");
  await addForm.getByText("More details").click();
  await addForm.getByLabel("Done (%)").fill("40");
  await addForm.getByRole("button", { name: "Add task" }).click();
  const taskRow = page.locator("summary").filter({ hasText: "E2E P112 Paint" });
  await expect(taskRow).toContainText("40%");

  await page.goto("/admin/task-layouts");
  const previous = (await page.getByRole("row").filter({ hasText: "Default" }).first().getByRole("link").first().textContent())!.trim();
  try {
    await page.goto("/admin/task-layouts/new");
    await page.getByLabel("Layout name").fill("E2E P112 No progress");
    await page.getByLabel("Make this the default layout").check();
    await page.getByLabel("Section 1", { exact: true }).fill("Work");
    await page.getByLabel("Section of % completed").selectOption("");
    await saveLayout(page);

    // The project's forms follow it: the section title shows, progress does not.
    await tasksTab();
    await expect(addForm.getByRole("heading", { name: "Work" })).toBeVisible();
    await expect(page.locator('form [name="percent"]')).toHaveCount(0);
    await expect(addForm.getByLabel("Milestone")).toBeVisible();

    // Saving the task without a progress field keeps its 40%.
    await page.getByRole("link", { name: "E2E P112 Paint" }).click();
    await expect(page).toHaveURL(/\/tasks\/project\//);
    await page.getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page.getByLabel("Title")).toBeVisible();
    await expect(page.locator('form [name="percent"]')).toHaveCount(0);
    await page.getByLabel("Title").fill("E2E P112 Paint walls");
    await page.getByRole("button", { name: "Save task" }).click();
    await expect(page.getByText("Task saved.")).toBeVisible();
  } finally {
    await page.goto("/admin/task-layouts");
    await page.getByRole("link", { name: previous === STANDARD ? "E2E P112 No progress" : previous, exact: true }).click();
    if (previous === STANDARD) {
      // Back to the standard arrangement (global setup removes the layout on the next run).
      await page.getByLabel("Section 1", { exact: true }).fill("");
      await page.getByLabel("Section of % completed").selectOption("2");
      await page.getByLabel("Order of % completed").fill("8");
    } else {
      await page.getByLabel("Make this the default layout").check();
    }
    await saveLayout(page);
  }
  await tasksTab();
  await expect(taskRow).toContainText("E2E P112 Paint walls");
  await expect(taskRow).toContainText("40%");
});
