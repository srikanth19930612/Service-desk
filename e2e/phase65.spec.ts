// Phase 65: a task is edited on its own page, with its record's own form.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

/** Opens the task from its record's Tasks tab, edits its title there on its own page. */
async function editOnTaskPage(page: Page, from: string, to: string) {
  await page.getByRole("link", { name: from, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: from })).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  const editor = page.locator("[data-task-editor]");
  await editor.getByLabel(/^(Title|Task)$/).fill(to);
  await editor.getByRole("button", { name: "Save task" }).click();
  await expect(page.getByRole("heading", { level: 1, name: to })).toBeVisible();
}

test("request, problem and project tasks are edited on their own pages", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E P65 Laptop swap");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P65 Laptop swap" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=tasks`);
  await page.getByLabel("Title").filter({ visible: true }).fill("E2E P65 Wipe old laptop");
  await page.getByRole("button", { name: "Add task" }).click();
  await editOnTaskPage(page, "E2E P65 Wipe old laptop", "E2E P65 Wipe and recycle old laptop");

  await page.goto("/problems/new");
  await page.getByLabel("Title").fill("E2E P65 Slow VPN");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P65 Slow VPN" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=tasks`);
  await page.getByLabel("Title").filter({ visible: true }).fill("E2E P65 Trace the route");
  await page.getByRole("button", { name: "Add task" }).click();
  await editOnTaskPage(page, "E2E P65 Trace the route", "E2E P65 Trace the route twice");

  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P65 Office refit");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P65 Office refit" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=tasks`);
  await page.getByLabel("Title", { exact: true }).filter({ visible: true }).fill("E2E P65 Order desks");
  await page.getByRole("button", { name: "Add task" }).click();
  await editOnTaskPage(page, "E2E P65 Order desks", "E2E P65 Order standing desks");
});
