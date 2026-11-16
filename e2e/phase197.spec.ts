// Phase 197: record pages' header buttons and Actions as the reference has them: a problem's Actions
// in its order, each opening the tab and form that does it, Mark as known error (a workaround first),
// a change's and a release's Actions, a task's Edit, Close and Delete in the header with Add worklog
// and Add comment in Actions, a milestone's Delete milestone in the header, and a project's Delete
// project (global setup removes the "E2E " records).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const menu = (page: Page) => page.locator('details[data-menu="actions"] > div');

/** Each name appears in the menu, in this order. */
async function inOrder(page: Page, names: string[]) {
  const text = await menu(page).innerText();
  const at = names.map((n) => text.indexOf(n));
  expect(at.every((i) => i >= 0), `missing from the menu: ${names.filter((_, i) => at[i] < 0).join(", ")}`).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
}

async function pick(page: Page, name: string) {
  await openActions(page);
  await menu(page).getByRole("link", { name, exact: true }).click();
}

test("record pages' header buttons and Actions as the reference has them", async ({ page }) => {
  test.setTimeout(300_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A problem's Actions, in the reference's order.
  const problem = `E2E P197 ${run} VPN drops`;
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(problem);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: problem })).toBeVisible({ timeout: 30_000 });
  const problemUrl = page.url().split("?")[0];
  await openActions(page);
  await inOrder(page, ["Add note", "Add task", "Add worklog", "Mark as known error", "Copy problem", "Delete problem", "Make an announcement", "Send notification", "Notify incident technicians", "Notify incident requesters"]);

  // Each item opens the tab and the form that does it.
  await pick(page, "Notify incident requesters");
  await expect(page).toHaveURL(/tab=conversations&notify=requesters/);
  await expect(page.locator("#conv-audience")).toBeVisible();
  await expect(page.locator("#conv-audience")).toHaveValue("requesters");
  await page.goto(problemUrl);
  await pick(page, "Send notification");
  await expect(page.locator("#conv-audience")).toHaveValue("addresses");
  await page.goto(problemUrl);
  await pick(page, "Add note");
  await expect(page.locator("#conv-note")).toBeVisible();
  await page.goto(problemUrl);
  await pick(page, "Add task");
  await expect(page.getByRole("heading", { name: "Add a task" })).toBeVisible();
  await page.goto(problemUrl);
  await pick(page, "Add worklog");
  await expect(page.getByRole("heading", { name: "Log time" })).toBeVisible();
  await page.goto(problemUrl);
  await pick(page, "Make an announcement");
  await expect(page.getByRole("heading", { name: "New announcement" })).toBeVisible();

  // Mark as known error needs a workaround, as the Solution tab does; then the badge shows and the item turns.
  await page.goto(problemUrl);
  await openActions(page);
  await menu(page).getByRole("button", { name: "Mark as known error" }).click();
  await expect(menu(page).getByRole("alert")).toHaveText("A known error needs a workaround.", { timeout: 15_000 });
  await page.goto(`${problemUrl}?tab=solution`);
  await page.locator('textarea[name="workaround"]').fill("Reconnect the VPN client.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.").first()).toBeVisible({ timeout: 15_000 });
  await page.goto(problemUrl);
  await openActions(page);
  await menu(page).getByRole("button", { name: "Mark as known error" }).click();
  await expect(menu(page).getByRole("status")).toHaveText("Marked as a known error.", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("aside")).toContainText(/Known error:?\s*Yes/);
  await openActions(page);
  await expect(menu(page).getByRole("button", { name: "Unmark known error" })).toBeVisible();

  // A change's and a release's Actions.
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P197 ${run} Rotate keys`);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P197 ${run} Rotate keys` })).toBeVisible({ timeout: 30_000 });
  await openActions(page);
  // Phase 200 added Send notification after Make an announcement.
  await inOrder(page, ["Add note", "Add task", "Add worklog", "Copy change", "Delete change", "Make an announcement", "Send notification"]);
  // A workflow with a review stage (Normal and Emergency changes) offers Enter review details, which opens its stage notes.
  if (await page.locator("nav a").filter({ hasText: /^Review$/ }).count()) {
    await inOrder(page, ["Make an announcement", "Send notification", "Enter review details"]);
    await menu(page).getByRole("link", { name: "Enter review details", exact: true }).click();
    await expect(page).toHaveURL(/tab=stages#stage-review/);
    await expect(page.locator("#stage-review")).toBeVisible();
    await openActions(page);
  } else {
    await expect(menu(page).getByRole("link", { name: "Enter review details" })).toHaveCount(0);
  }
  // Phase 200: notes are on the Conversations tab, with Add note open.
  await menu(page).getByRole("link", { name: "Add note", exact: true }).click();
  await expect(page).toHaveURL(/tab=conversations&open=note/);
  await expect(page.getByRole("button", { name: "Save note" })).toBeVisible();
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P197 ${run} Directory upgrade`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P197 ${run} Directory upgrade` })).toBeVisible({ timeout: 30_000 });
  await openActions(page);
  await inOrder(page, ["Add note", "Add task", "Add worklog", "Delete release", "Make an announcement", "Send notification"]);

  // A project: Delete project in Actions; a milestone: Delete milestone in the header.
  const project = `E2E P197 ${run} Office move`;
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(project);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(project) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  await openActions(page);
  await inOrder(page, ["Add milestone", "Add task", "Add task from template", "Add comment", "Copy project", "Delete project"]);
  await page.goto(`${projectUrl}/milestones/new`);
  await page.getByLabel("Title", { exact: true }).fill(`E2E P197 ${run} Packing`);
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P197 ${run} Packing` })).toBeVisible({ timeout: 30_000 });
  const header = page.getByRole("group", { name: "Record actions" });
  await expect(header.getByRole("button", { name: "Delete milestone" })).toBeVisible();
  await openActions(page);
  await expect(menu(page).getByRole("button", { name: "Delete milestone" })).toHaveCount(0);

  // A task: Edit, Close and Delete in the header; Add worklog and Add comment in Actions.
  const task = `E2E P197 ${run} Pack the desks`;
  await page.goto(`${projectUrl}?tab=tasks`);
  const addForm = page.locator("#add-task form");
  await addForm.getByLabel("Title").fill(task);
  await addForm.getByRole("button", { name: "Add task" }).click();
  await expect(addForm.getByText("Task added.")).toBeVisible({ timeout: 15_000 });
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: task, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: task })).toBeVisible({ timeout: 30_000 });
  await expect(header.getByRole("link", { name: "Edit", exact: true })).toBeVisible();
  await expect(header.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await expect(header.getByRole("button", { name: "Delete task" })).toHaveText("Delete");
  await openActions(page);
  await inOrder(page, ["Add worklog", "Add comment"]);
  await expect(menu(page).getByRole("button", { name: "Delete task" })).toHaveCount(0);
  await menu(page).getByRole("link", { name: "Add worklog", exact: true }).click();
  await expect(page).toHaveURL(/tab=worklogs/);
  await expect(page.getByRole("heading", { name: "Add worklog" })).toBeVisible();
  await openActions(page);
  await menu(page).getByRole("link", { name: "Add comment", exact: true }).click();
  await expect(page).toHaveURL(/tab=comments/);
});
