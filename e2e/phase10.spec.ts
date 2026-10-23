import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, openDetails, openMenuItem, pickTemplate, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return Number(page.url().match(/requests\/(\d+)/)![1]);
}

test("checklists and task templates are set up by an admin and used on a request", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  await page.goto("/admin/work-templates/checklist-new");
  await page.getByLabel("Name", { exact: true }).fill("E2E New starter");
  await page.getByLabel("Items").fill("E2E Create account\nE2E Order laptop\n\n");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E New starter" })).toBeVisible();

  await page.goto("/admin/work-templates/task-new");
  await page.getByLabel("Name", { exact: true }).fill("E2E Call back");
  await page.getByLabel("Task title").fill("E2E Call the requester back");
  await page.getByLabel("Due after (hours)").fill("2");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Call back" })).toBeVisible();

  const number = await newRequest(page, "E2E checklist on a request");
  await page.goto(`/requests/${number}?tab=checklists`);
  await page.getByLabel("Checklist", { exact: true }).selectOption({ label: "E2E New starter" });
  await page.getByRole("button", { name: "Add checklist" }).click();
  await expect(page.getByRole("heading", { name: /E2E New starter \(0\/2\)/ })).toBeVisible();
  await page.getByRole("button", { name: "Done" }).first().click();
  await expect(page.getByRole("heading", { name: /E2E New starter \(1\/2\)/ })).toBeVisible();

  await page.goto(`/requests/${number}?tab=tasks`);
  await page.getByLabel("Task template").selectOption({ label: "E2E Call back" });
  await page.getByRole("button", { name: "Add from template" }).click();
  await expect(page.getByText("E2E Call the requester back")).toBeVisible();

  await page.goto(`/requests/${number}?tab=history`);
  await expect(page.getByText("Checklist item done")).toBeVisible();
});

test("a technician sets a reminder on a request and sees it in My reminders", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  const number = await newRequest(page, "E2E remind me later");
  await openMenuItem(page, "reminder");
  await page.locator('details[data-item="reminder"]').getByLabel("Summary").fill("E2E chase the vendor");
  await page.getByRole("button", { name: "Remind me" }).click();
  await expect(page.getByText("Reminder set.")).toBeVisible();

  await page.goto("/reminders");
  const row = page.getByRole("row").filter({ hasText: "E2E chase the vendor" });
  await expect(row.getByRole("link", { name: new RegExp(`${number}$`) })).toBeVisible();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByText("1 reminder deleted.")).toBeVisible();
  await expect(page.getByText("E2E chase the vendor")).toHaveCount(0);
});

test("duplicate opens a copy of the request", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  const number = await newRequest(page, "E2E duplicate me");
  await openActions(page);
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page).not.toHaveURL(new RegExp(`/requests/${number}$`));
  await expect(page.getByRole("heading", { level: 1, name: "E2E duplicate me" })).toBeVisible();
});

test("the request list remembers chosen columns in a saved view", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  await page.goto("/requests?view=all");
  await page.getByTitle("Columns", { exact: true }).click();
  await page.getByRole("checkbox", { name: "Requester" }).uncheck();
  await page.getByRole("checkbox", { name: "Site" }).check();
  await page.getByRole("button", { name: "Show columns" }).click();
  const head = page.getByRole("columnheader");
  await expect(head.filter({ hasText: "Site" })).toBeVisible();
  await expect(head.filter({ hasText: "Requester" })).toHaveCount(0);

  // Saved views live in the view drop-down, which can stay open across the redirects.
  const viewMenu = page.locator('details[data-menu="views"]');
  await openDetails(viewMenu);
  await page.getByText("Save this view", { exact: true }).click();
  await page.getByLabel("View name").fill("E2E all with site");
  await page.getByRole("button", { name: "Save view" }).click();
  const views = page.getByRole("navigation", { name: "My views" });
  await expect(async () => {
    await openDetails(viewMenu);
    await expect(views.getByRole("link", { name: "E2E all with site" })).toBeVisible({ timeout: 1000 });
  }).toPass();

  await page.goto("/requests");
  await openDetails(viewMenu);
  await views.getByRole("link", { name: "E2E all with site" }).click();
  await expect(page).toHaveURL(/view=all.*col=site/);
  await openDetails(viewMenu);
  await views.getByRole("button", { name: "Remove view E2E all with site" }).click();
  await expect(views).toHaveCount(0);
});

test("a problem template prefills a new problem and adds its tasks", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/problem-templates/new");
  await page.getByLabel("Template name").fill("E2E Major outage");
  await page.getByLabel("Problem title").fill("E2E Outage root cause");
  await page.getByLabel("Tasks").fill("Gather logs\nBuild a timeline");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Major outage" })).toBeVisible();

  await page.goto("/problems/new");
  await pickTemplate(page, "E2E Major outage");
  await expect(page.getByText("2 task(s) are added when you create the problem.")).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E Outage root cause");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Outage root cause" })).toBeVisible();
  await page.goto(`${page.url().split("?")[0]}?tab=tasks`);
  await expect(page.getByText("Build a timeline")).toBeVisible();
});

test("tasks and the maintenance calendar open", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/tasks?view=all");
  await expect(page.getByRole("heading", { level: 1, name: "Activities" })).toBeVisible();
  await expect(page.getByRole("link", { name: "All open tasks" })).toHaveAttribute("aria-current", "page");
  await page.goto("/maintenance");
  await page.getByRole("link", { name: "Calendar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Maintenance calendar/ })).toBeVisible();
  await page.getByRole("link", { name: "Next →" }).click();
  await expect(page).toHaveURL(/month=\d{4}-\d{2}/);
});
