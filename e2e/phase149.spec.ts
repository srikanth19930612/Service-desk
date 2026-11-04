// Phase 149: a project's tasks as a board, as the reference's Kanban: views, group by priority,
// status or owner, sort, and moving a card (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function addTask(page: Page, title: string, mine = false) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  if (mine) await form.getByLabel("Owner").selectOption({ label: "E2E Admin" });
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title })).toBeVisible();
}

test("the task board groups, filters and moves a project's tasks", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P149 Move offices");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P149 Move offices/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P149 Pack desks", true);
  await addTask(page, "E2E P149 Book van");

  await page.getByRole("navigation", { name: "Task layout" }).getByRole("link", { name: "Board" }).click();
  await expect(page).toHaveURL(/layout=board/);
  const board = page.getByRole("group", { name: "Tasks by priority" });
  const column = (name: RegExp) => board.getByRole("region", { name });
  await expect(column(/^Unassigned: 2$/)).toBeVisible();

  // A card moves to a priority column.
  const priority = (await page.getByLabel("Move E2E P149 Book van to").locator("option").nth(1).textContent())!.trim();
  await page.getByLabel("Move E2E P149 Book van to").selectOption({ label: priority });
  await page.getByLabel("Move E2E P149 Book van to").locator("xpath=ancestor::form[1]").getByRole("button", { name: "Move" }).click();
  await expect(column(new RegExp(`^${priority}: 1$`))).toContainText("E2E P149 Book van");
  await expect(column(/^Unassigned: 1$/)).toContainText("E2E P149 Pack desks");

  // By status: moving to Completed completes the task.
  const settings = page.getByRole("form", { name: "Board settings" });
  await settings.getByLabel("Group by").selectOption({ label: "Status" });
  await settings.getByRole("button", { name: "Apply" }).click();
  const byStatus = page.getByRole("group", { name: "Tasks by status" });
  await expect(byStatus.getByRole("region", { name: "Open: 2" })).toBeVisible();
  await page.getByLabel("Move E2E P149 Pack desks to").selectOption({ label: "Completed" });
  await page.getByLabel("Move E2E P149 Pack desks to").locator("xpath=ancestor::form[1]").getByRole("button", { name: "Move" }).click();
  await expect(byStatus.getByRole("region", { name: "Completed: 1" })).toContainText("E2E P149 Pack desks");
  await expect(byStatus.getByRole("region", { name: "Completed: 1" })).toContainText("100%");

  // My pending tasks, grouped by owner: the completed one of mine is gone, the other is not mine.
  await settings.getByLabel("View").selectOption({ label: "My pending tasks" });
  await settings.getByLabel("Group by").selectOption({ label: "Owner" });
  await settings.getByRole("button", { name: "Apply" }).click();
  const byOwner = page.getByRole("group", { name: "Tasks by owner" });
  await expect(byOwner.getByRole("listitem")).toHaveCount(0);
  await settings.getByLabel("View").selectOption({ label: "All tasks" });
  await settings.getByLabel("Sort by").selectOption({ label: "Title" });
  await settings.getByRole("button", { name: "Apply" }).click();
  await expect(byOwner.getByRole("region", { name: "E2E Admin: 1" })).toContainText("E2E P149 Pack desks");
  await expect(byOwner.getByRole("region", { name: "Unassigned: 1" })).toContainText("E2E P149 Book van");
});
