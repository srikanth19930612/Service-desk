// Phase 199: Copy release, as the reference has it: from Actions, the stage-wise parts (all ticked,
// the release's fields always), Next to the New release form filled in from it with the dates left
// empty, then the new release with the ticked parts and without the unticked ones, and both
// histories (global setup removes the "E2E " releases).
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, pickTemplate, signIn } from "./helpers";

test("a release is copied with the parts ticked", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P199 ${run} Directory upgrade`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A release with a scheduled window, a planning note, two tasks and a file.
  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Services affected").fill("Directory");
  await page.getByLabel("Scheduled start").fill("2031-08-05T09:00");
  await page.getByLabel("Scheduled end").fill("2031-08-06T18:00");
  await page.getByLabel("Attachments", { exact: true }).setInputFiles({ name: "e2e-p199-plan.txt", mimeType: "text/plain", buffer: Buffer.from("The plan") });
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const sourceUrl = page.url().split("?")[0];
  await page.goto(`${sourceUrl}?tab=tasks`);
  for (const task of [`E2E P199 ${run} Write the notes`, `E2E P199 ${run} Book the window`]) {
    await page.getByLabel("Title").filter({ visible: true }).fill(task);
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("link", { name: task })).toBeVisible({ timeout: 15_000 });
  }

  // Actions > Copy release: every part ticked, the release's fields always.
  await page.goto(sourceUrl);
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Copy release", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Copy release" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Release fields (always copied)")).toBeChecked();
  await expect(page.getByLabel("Release fields (always copied)")).toBeDisabled();
  await expect(page.getByLabel("Submission: Tasks")).toBeChecked();
  await expect(page.getByLabel("Closure: Stage notes")).toBeChecked();
  // Leave the files behind this time.
  await page.getByLabel("Submission: Attachments").uncheck();
  await page.getByRole("button", { name: "Next" }).click();

  // The New release form, filled in from it, its dates left empty.
  await expect(page.getByRole("heading", { level: 1, name: "New release" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Copying release .+; the parts you chose are copied to it when you create it\./)).toBeVisible();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.getByLabel("Services affected")).toHaveValue("Directory");
  await expect(page.getByLabel("Scheduled start")).toHaveValue("");
  await page.getByLabel("Title", { exact: true }).fill(`${title} (again)`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${title} (again)` })).toBeVisible({ timeout: 30_000 });
  const copyUrl = page.url().split("?")[0];

  // The tasks came along, the file did not.
  await page.goto(`${copyUrl}?tab=tasks`);
  await expect(page.getByRole("link", { name: `E2E P199 ${run} Write the notes` })).toBeVisible();
  await expect(page.getByRole("link", { name: `E2E P199 ${run} Book the window` })).toBeVisible();
  await page.goto(copyUrl);
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.");

  // Both histories say so.
  await page.goto(`${copyUrl}?tab=history`);
  await expect(page.getByText("Copied from another release").first()).toBeVisible();
  await page.goto(`${sourceUrl}?tab=history`);
  await expect(page.getByText("Copied to a new release").first()).toBeVisible();
});

test("a copy of a release from a template brings its file and each template task once", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P199 ${run} Patch release`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // A release template that adds a testing task and one of no stage.
  await page.goto("/admin/release-templates/new");
  await page.getByLabel("Template name").fill(`E2E P199 ${run} Monthly patch`);
  await page.getByLabel("Release title").fill(title);
  await page.getByLabel("Tasks").fill(`Testing: E2E P199 ${run} Run the regression suite\nE2E P199 ${run} Write the notes`);
  await page.getByRole("button", { name: "Save" }).click();
  // A cold server can take longer than the usual wait to save and list it.
  await expect(page.getByRole("link", { name: `E2E P199 ${run} Monthly patch` })).toBeVisible({ timeout: 15_000 });

  // A release made from it, with a file.
  await page.goto("/releases/new");
  await pickTemplate(page, `E2E P199 ${run} Monthly patch`);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await page.getByLabel("Attachments", { exact: true }).setInputFiles({ name: "e2e-p199-runbook.txt", mimeType: "text/plain", buffer: Buffer.from("Runbook") });
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const sourceUrl = page.url().split("?")[0];

  // Copied with every part ticked, through the form as it comes.
  await openActions(page);
  await page.locator('details[data-menu="actions"]').getByRole("link", { name: "Copy release", exact: true }).click();
  await expect(page.getByLabel("Submission: Attachments")).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "New release" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Title", { exact: true }).fill(`${title} (copy)`);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `${title} (copy)` })).toBeVisible({ timeout: 30_000 });
  const copyUrl = page.url().split("?")[0];
  expect(copyUrl).not.toBe(sourceUrl);

  // The file came along, stored again; each template task is there once, not twice.
  const file = page.getByRole("region", { name: /Attachments/ }).getByRole("link", { name: "e2e-p199-runbook.txt" });
  await expect(file).toBeVisible();
  expect(await (await page.request.get((await file.getAttribute("href"))!)).text()).toBe("Runbook");
  await page.goto(`${copyUrl}?tab=tasks`);
  await expect(page.getByRole("link", { name: `E2E P199 ${run} Run the regression suite` })).toHaveCount(1);
  await expect(page.getByRole("link", { name: `E2E P199 ${run} Write the notes` })).toHaveCount(1);
});