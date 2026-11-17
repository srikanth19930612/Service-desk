import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 230: the reference's worklog timer in the request's Properties: Start my timer with
// comments, the request list's Worklog timer and Tasks columns, Add my worklog (Log time filled
// from the timer, which stops it) and Stop my timer (no time logged).

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

const timer = (page: Page) => page.locator("details[data-worklog-timer]");

test("a technician starts, logs and stops their worklog timer from the request's Properties", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const subject = `E2E P230 ${run} Timed`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);

  // Nobody yet; the person starts their timer with comments.
  await expect(timer(page).locator("summary")).toContainText("No one is working on this request");
  await expect(async () => {
    await openDetails(timer(page));
    await expect(timer(page).getByLabel("Add comments")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await timer(page).getByLabel("Add comments").fill("E2E checking the switch");
  await timer(page).getByRole("button", { name: "Start my timer" }).click();
  await expect(timer(page).locator("summary")).toContainText("I am working on this request", { timeout: 15_000 });
  await expect(timer(page).locator("[data-timer]")).toContainText("Started on");
  await expect(timer(page).getByRole("button", { name: "Start my timer" })).toHaveCount(0);

  // The list's Worklog timer column shows it, worded for the viewer, beside the Tasks column.
  await page.goto(`/requests?view=all&q=${encodeURIComponent(subject)}&col=status&col=tasks&col=worklogTimer`);
  const row = page.locator("tbody tr").filter({ has: page.getByRole("link", { name: subject }) });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(row.getByRole("img", { name: "I am working on this request" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Tasks" })).toBeVisible();

  // Add my worklog: Log time is filled from the timer, and logging stops it.
  await page.goto(url);
  await openDetails(timer(page));
  await timer(page).getByRole("link", { name: "Add my worklog" }).click();
  await expect(page).toHaveURL(/tab=worklogs/);
  await expect(page.getByText(/Adding the worklog stops your worklog timer/)).toBeVisible();
  await expect(page.locator("#log-time").getByLabel("Description")).toHaveValue("E2E checking the switch");
  await page.getByRole("button", { name: "Log time" }).click();
  await expect(page.getByText("Time logged.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("cell", { name: "E2E checking the switch" })).toBeVisible();
  await expect(timer(page).locator("summary")).toContainText("No one is working on this request", { timeout: 15_000 });

  // Stop my timer logs nothing.
  await openDetails(timer(page));
  await timer(page).getByRole("button", { name: "Start my timer" }).click();
  await expect(timer(page).locator("summary")).toContainText("I am working on this request", { timeout: 15_000 });
  page.once("dialog", (d) => d.accept());
  await timer(page).getByRole("button", { name: "Stop my timer" }).click();
  await expect(timer(page).locator("summary")).toContainText("No one is working on this request", { timeout: 15_000 });
  await page.reload();
  await expect(page.locator("tbody tr").filter({ hasText: "E2E checking the switch" })).toHaveCount(1);
  await expect(page.getByText("Running", { exact: true })).toHaveCount(0);
});
