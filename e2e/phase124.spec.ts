// Phase 124: a project task's form shows the task module's additional fields (in the Additional
// fields block of the default layout) and keeps what is typed there; global setup removes the
// "E2E " field and project afterwards.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a project task takes an additional field of tasks", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/record-fields/new?module=TASK");
  await page.getByLabel("Label").fill("E2E P124 Cost code");
  await page.getByRole("button", { name: /create|save|add/i }).first().click();
  await expect(page).toHaveURL(/\/admin\/record-fields(\?|$)/);

  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P124 Refit");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P124 Refit/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=tasks`);
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task", exact: true }) });
  await addForm.getByLabel("Title").fill("E2E P124 Paint");
  await addForm.getByLabel("E2E P124 Cost code").fill("CC-7");
  await addForm.getByRole("button", { name: "Add task", exact: true }).click();
  await expect(page.getByText("Task added.")).toBeVisible();

  // The task's own page shows the value in its form.
  await page.getByRole("link", { name: "E2E P124 Paint" }).click();
  await expect(page).toHaveURL(/\/tasks\/project\//);
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("E2E P124 Cost code")).toHaveValue("CC-7");
});
