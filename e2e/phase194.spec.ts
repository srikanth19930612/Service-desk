// Phase 194: files on the new and edit forms, as the reference's forms have their Attachments box: a
// problem created with two files after a refused program (nothing saved by the refused try, what was
// typed kept), its edit form removing one and adding another with the history, a project and a
// milestone created with a file, a project task, a problem's task and a request task added with a
// file, and the task page's Edit removing one (global setup removes the "E2E " records).
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const txt = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
/** The form's Attachments box (other forms on the page keep theirs hidden in closed sections). */
const box = (scope: Page | Locator) => scope.getByLabel("Attachments", { exact: true }).filter({ visible: true });
const panel = (page: Page) => page.getByRole("region", { name: /Attachments/ });

/** Adds a task on a record's Tasks tab with a file, then opens the task's page. */
async function addTaskWithFile(page: Page, recordPath: string, title: string, name: string, text: string) {
  await page.goto(`${recordPath}?tab=tasks`);
  await page.getByLabel("Title").filter({ visible: true }).fill(title);
  await box(page).setInputFiles(txt(name, text));
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const link = panel(page).getByRole("link", { name });
  await expect(link).toBeVisible();
  expect(await (await page.request.get((await link.getAttribute("href"))!)).text()).toBe(text);
  return page.url().split("?")[0];
}

test("files on the new and edit forms of problems, projects, milestones and tasks", async ({ page }) => {
  test.setTimeout(300_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A new problem: a program is refused before anything is saved, and what was typed stays.
  const problem = `E2E P194 ${run} Printers jam`;
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(problem);
  await box(page).setInputFiles({ name: "e2e-p194-run.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByText("e2e-p194-run.exe: this file type is not allowed.")).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/problems\/new/);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(problem);
  // Two files instead: the problem comes with both.
  await box(page).setInputFiles([txt("e2e-p194-plan.txt", "Plan"), txt("e2e-p194-photo.txt", "Photo")]);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: problem })).toBeVisible({ timeout: 30_000 });
  const problemUrl = page.url().split("?")[0];
  await expect(panel(page).getByRole("heading")).toContainText("(2)");
  await expect(panel(page).getByRole("link", { name: "e2e-p194-plan.txt" })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "e2e-p194-photo.txt" })).toBeVisible();

  // Its edit form lists them: one ticked away and another added in the same save.
  await page.goto(`${problemUrl}/edit`);
  const onRecord = page.getByRole("list", { name: "Files on this record" });
  await expect(onRecord).toContainText("e2e-p194-plan.txt");
  await expect(onRecord).toContainText("e2e-p194-photo.txt");
  await page.getByRole("checkbox", { name: "Remove e2e-p194-plan.txt" }).check();
  await box(page).setInputFiles(txt("e2e-p194-notes.txt", "Notes"));
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: problem })).toBeVisible({ timeout: 30_000 });
  await expect(panel(page).getByRole("link", { name: "e2e-p194-notes.txt" })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "e2e-p194-photo.txt" })).toBeVisible();
  await expect(panel(page).getByRole("link", { name: "e2e-p194-plan.txt" })).toHaveCount(0);
  await expect(panel(page).getByRole("heading")).toContainText("(2)");
  await page.goto(`${problemUrl}?tab=history`);
  await expect(page.getByText("Attachment removed").first()).toBeVisible();
  await expect(page.getByText("e2e-p194-notes.txt").first()).toBeVisible();

  // A problem's task added with a file.
  await addTaskWithFile(page, new URL(problemUrl).pathname, `E2E P194 ${run} Find the root cause`, "e2e-p194-logs.txt", "Logs");

  // A new project with a file.
  const project = `E2E P194 ${run} Office move`;
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(project);
  await box(page).setInputFiles(txt("e2e-p194-floor-plan.txt", "Floor plan"));
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(project) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await expect(panel(page).getByRole("link", { name: "e2e-p194-floor-plan.txt" })).toBeVisible();

  // A new milestone with a file.
  await page.goto(`${projectUrl}/milestones/new`);
  await page.getByLabel("Title", { exact: true }).fill(`E2E P194 ${run} Packing`);
  await box(page).setInputFiles(txt("e2e-p194-boxes.txt", "Boxes"));
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P194 ${run} Packing` })).toBeVisible({ timeout: 30_000 });
  await expect(panel(page).getByRole("link", { name: "e2e-p194-boxes.txt" })).toBeVisible();

  // A project task added on the Tasks tab with a file; the task page's Edit removes it again.
  const task = `E2E P194 ${run} Pack the desks`;
  await page.goto(`${projectUrl}?tab=tasks`);
  const addForm = page.locator("#add-task form");
  await addForm.getByLabel("Title").fill(task);
  await box(addForm).setInputFiles(txt("e2e-p194-crates.txt", "12 crates"));
  await addForm.getByRole("button", { name: "Add task" }).click();
  await expect(addForm.getByText("Task added.")).toBeVisible({ timeout: 15_000 });
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: task, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: task })).toBeVisible({ timeout: 30_000 });
  const taskUrl = page.url().split("?")[0];
  await expect(panel(page).getByRole("link", { name: "e2e-p194-crates.txt" })).toBeVisible();
  await page.goto(`${taskUrl}?edit=1`);
  await page.getByRole("checkbox", { name: "Remove e2e-p194-crates.txt" }).check();
  await page.getByRole("button", { name: "Save task" }).click();
  await expect(page.getByText("Task saved.")).toBeVisible({ timeout: 15_000 });
  await page.goto(taskUrl);
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.");
  await page.goto(`${taskUrl}?tab=history`);
  await expect(page.getByText("Attachment removed").first()).toBeVisible();

  // A request task added with a file.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(`E2E P194 ${run} Printer jam`);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P194 ${run} Printer jam` })).toBeVisible({ timeout: 30_000 });
  const requestTask = await addTaskWithFile(page, new URL(page.url()).pathname, `E2E P194 ${run} Order toner`, "e2e-p194-quote.txt", "Quote");
  expect(requestTask).toMatch(/\/tasks\/request\//);
});
