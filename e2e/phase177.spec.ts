// Phase 177: a project's task dependency diagram, as in the reference: the project, its
// milestones and tasks, an arrow for each task that waits on another, across or down the page,
// and a printable copy (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

async function addTask(page: Page, title: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill(inDays(5));
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("link", { name: title, exact: true })).toBeVisible();
}

test("the task dependency diagram shows which task waits on which, across or down, and prints", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P177 Data centre move");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P177 Data centre move/ })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByLabel("Milestone", { exact: true }).fill("E2E P177 Racks");
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: "E2E P177 Racks" })).toBeVisible();
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P177 Order racks");
  await addTask(page, "E2E P177 Fit racks");

  // Fit racks waits on Order racks.
  await page.getByRole("link", { name: "E2E P177 Fit racks", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P177 Fit racks/ })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${page.url().split("?")[0]}?tab=dependency`);
  await page.getByLabel("Preceding task").selectOption({ label: "E2E P177 Order racks" });
  await page.getByRole("button", { name: "Add preceding task" }).click();
  await expect(page.getByRole("link", { name: "E2E P177 Order racks" })).toBeVisible({ timeout: 15_000 });

  // From the project page to the diagram.
  await page.goto(projectUrl);
  await page.getByRole("link", { name: "Task dependency", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Task dependency" })).toBeVisible({ timeout: 30_000 });
  const diagram = page.getByRole("img", { name: "Task dependency diagram of E2E P177 Data centre move" });
  await expect(diagram).toBeVisible();
  for (const name of ["Project: E2E P177 Data centre move", "Milestone: E2E P177 Racks", "Task: E2E P177 Order racks", "Task: E2E P177 Fit racks"]) await expect(diagram.getByRole("link", { name })).toBeAttached();
  await expect(diagram.locator('[data-edge="dependsOn"]')).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Task dependencies" })).toContainText("E2E P177 Fit racks waits on E2E P177 Order racks");
  // The task boxes lie further right than the project's: across the page.
  const x = async (name: string) => (await diagram.getByRole("link", { name }).boundingBox())!.x;
  expect(await x("Task: E2E P177 Fit racks")).toBeGreaterThan(await x("Task: E2E P177 Order racks"));

  // Down the page: the waiting task lies below the one it waits on.
  await page.getByRole("navigation", { name: "Direction" }).getByRole("link", { name: "Vertical view" }).click();
  await expect(page).toHaveURL(/dir=vertical/);
  const y = async (name: string) => (await diagram.getByRole("link", { name }).boundingBox())!.y;
  expect(await y("Task: E2E P177 Fit racks")).toBeGreaterThan(await y("Task: E2E P177 Order racks"));

  // Save as PDF opens the printable copy.
  const print = page.getByRole("link", { name: "Save as PDF" });
  await expect(print).toHaveAttribute("href", /\/print\/projects\/[^/]+\/dependencies\?dir=vertical$/);
  await page.goto((await print.getAttribute("href"))!);
  await expect(page.getByRole("heading", { level: 1, name: "Task dependency" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Task dependency diagram of E2E P177 Data centre move" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Print/ })).toBeVisible();
});
