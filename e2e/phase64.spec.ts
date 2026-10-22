// Phase 64: task order on the Tasks tab, a timer on the task page, and the end reminder field.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

test("tasks are reordered, and a task's timer logs its time", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await pickRequester(page, "E2E Requester");
  await page.getByLabel("Subject *").fill("E2E P64 Office move");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P64 Office move" })).toBeVisible();
  const requestUrl = new URL(page.url()).pathname;
  for (const title of ["E2E P64 Pack desks", "E2E P64 Move desks"]) {
    await page.goto(`${requestUrl}?tab=tasks`);
    await page.getByLabel("Title").filter({ visible: true }).fill(title);
    // The end reminder is on the task form, under More details.
    await page.locator("summary", { hasText: "More details" }).last().click();
    await expect(page.getByLabel("Notify before scheduled end").filter({ visible: true })).toBeVisible();
    await page.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
  }

  // Move the second task up: it now comes first.
  await page.getByRole("button", { name: "Move E2E P64 Move desks up" }).click();
  await expect(page.getByRole("link", { name: /E2E P64 (Pack|Move) desks/ }).first()).toHaveText("E2E P64 Move desks");

  // Its timer: start, then stop, and the time is on its worklogs.
  await page.getByRole("link", { name: "E2E P64 Move desks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P64 Move desks" })).toBeVisible();
  const task = new URL(page.url()).pathname;
  await page.getByRole("button", { name: "Start timer" }).click();
  await expect(page.getByText(/Your timer started/)).toBeVisible();
  await page.getByRole("button", { name: "Stop timer" }).click();
  await expect(page.getByRole("button", { name: "Start timer" })).toBeVisible();
  await page.goto(`${task}?tab=worklogs`);
  await expect(page.getByRole("cell", { name: "Timer" })).toBeVisible();
});
