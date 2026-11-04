// Phase 147: a project's Settings tab, its schedule and closure rules as in the reference
// (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function addTask(page: Page, title: string, starts: string, due: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Due").fill(due);
  await form.locator("summary").filter({ hasText: "More details" }).click();
  await form.getByLabel("Starts").fill(starts);
  await form.getByRole("button", { name: "Add task" }).click();
}

test("project settings turn rules on and off, and strict keeps tasks in the schedule", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P147 Office move");
  await page.getByLabel("Starts", { exact: true }).fill(inDays(2));
  await page.getByLabel("Ends", { exact: true }).fill(inDays(20));
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P147 Office move/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];
  const strict = page.getByRole("switch", { name: "Enable strict project management" });

  // Strict on: a task ending after the project is refused.
  await page.goto(`${projectUrl}?tab=settings`);
  await expect(page.getByRole("heading", { name: "Schedule settings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Closure settings" })).toBeVisible();
  await strict.click();
  await expect(strict).toHaveAttribute("aria-checked", "true");
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P147 Pack the archive", inDays(3), inDays(30));
  await expect(page.getByText(/Keep it within the project schedule/).first()).toBeVisible();

  // Strict off, the task goes in; Strict cannot come back on while it lies outside.
  await page.goto(`${projectUrl}?tab=settings`);
  await strict.click();
  await expect(strict).toHaveAttribute("aria-checked", "false");
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P147 Pack the archive", inDays(3), inDays(30));
  await expect(page.getByRole("link", { name: "E2E P147 Pack the archive" })).toBeVisible();
  await page.goto(`${projectUrl}?tab=settings`);
  await strict.click();
  await expect(page.getByRole("alert").filter({ hasText: "1 milestone or task is outside the project schedule" })).toBeVisible();
  await expect(strict).toHaveAttribute("aria-checked", "false");

  // Auto-close and "prevent closure" exclude each other: turning one on asks, then turns the other off.
  const autoClose = page.getByRole("switch", { name: "Auto-close child entities" });
  const prevent = page.getByRole("switch", { name: "Prevent closure with open child entities" });
  await autoClose.click();
  await expect(autoClose).toHaveAttribute("aria-checked", "true");
  page.once("dialog", (d) => {
    expect(d.message()).toContain('turns off "Auto-close child entities"');
    void d.accept();
  });
  await prevent.click();
  await expect(prevent).toHaveAttribute("aria-checked", "true");
  await expect(autoClose).toHaveAttribute("aria-checked", "false");
  await page.getByText("Read the limitations before turning it on.").first().click();
  await expect(page.getByText("Milestones and tasks moved this way send no notifications.")).toBeVisible();

  // Estimated hours added up from the tasks: read-only on the edit form.
  const effort = page.getByRole("switch", { name: "Aggregate estimated effort" });
  await effort.click();
  await expect(effort).toHaveAttribute("aria-checked", "true");
  await page.goto(`${projectUrl}/edit`);
  await expect(page.getByLabel("Estimated hours")).toHaveAttribute("readonly", "");
  await expect(page.getByText("Added up from the tasks, as the project's settings say.")).toBeVisible();

  // The history tells of each change.
  await page.goto(`${projectUrl}?tab=history`);
  await expect(page.getByText("Turned on: Prevent closure with open child entities. Turned off: Auto-close child entities")).toBeVisible();
  await expect(page.getByText("Turned on: Aggregate estimated effort")).toBeVisible();
});

test("with Restrict, closed items reopen from their own edit forms", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P147 Restricted");
  await page.getByLabel("Type", { exact: true }).selectOption({ index: 1 });
  await page.getByLabel("Estimated cost", { exact: true }).fill("1500.50");
  await page.getByLabel("Description", { exact: true }).fill("  Racks and cabling  ");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P147 Restricted/ })).toBeVisible();
  const projectUrl = page.url().split("?")[0];

  await page.getByLabel("Milestone", { exact: true }).fill("E2E P147 Fit-out");
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: "E2E P147 Fit-out" })).toBeVisible();
  await page.goto(`${projectUrl}?tab=tasks`);
  await addTask(page, "E2E P147 Paint", inDays(3), inDays(5));
  await expect(page.getByRole("link", { name: "E2E P147 Paint" })).toBeVisible();
  const taskUrl = (await page.getByRole("link", { name: "E2E P147 Paint" }).getAttribute("href"))!;

  await page.goto(`${projectUrl}?tab=settings`);
  for (const name of ["Restrict operations on a completed entity", "Auto-close child entities"]) {
    await page.getByRole("switch", { name }).click();
    await expect(page.getByRole("switch", { name })).toHaveAttribute("aria-checked", "true");
  }

  // Closed from the edit form: the milestone and the task close with it.
  const saveProjectAs = async (status: string) => {
    await page.goto(`${projectUrl}/edit`);
    await page.getByLabel("Status", { exact: true }).selectOption({ label: status });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(new RegExp(`${projectUrl}$`));
  };
  await saveProjectAs("Closed");
  // Anything but the status is refused while it is closed.
  await page.goto(`${projectUrl}/edit`);
  await page.getByLabel("Title", { exact: true }).fill("E2E P147 Restricted again");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("This project is complete: only its status can change, not Title.", { exact: true })).toBeVisible();
  // Each reopens from its own form, saved as it is shown.
  await saveProjectAs("In progress");
  await page.goto(`${projectUrl}?tab=plan`);
  const milestoneUrl = (await page.getByRole("link", { name: "E2E P147 Fit-out" }).getAttribute("href"))!;
  await page.goto(`${milestoneUrl}/edit`);
  await page.getByLabel("Status", { exact: true }).selectOption({ label: "Open" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(/\/milestones\/[^/]+$/);
  await page.goto(`${taskUrl}?edit=1`);
  const editor = page.locator("[data-task-editor]");
  await editor.getByLabel("Done (%)").fill("20");
  await editor.getByRole("button", { name: "Save task" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Task saved." })).toBeVisible();
});
