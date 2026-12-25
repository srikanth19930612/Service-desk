// Phase 386: a number of one priority or technician filters the whole dashboard from its pop-up
// (removable chips, kept when the period changes), and the numbers update on their own.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p386", ...args], { encoding: "utf8", shell: true });

test.afterAll(() => {
  task("off");
});

test("a number filters the dashboard, and the numbers update on their own", async ({ page }) => {
  test.setTimeout(240_000);
  const key = Date.now().toString(36);
  const out = task("on", key);
  const run = JSON.parse(out.slice(out.indexOf("P386 ") + 5).trim().split("\n")[0]) as { site: string; name: string; tech: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/dashboard?site=${run.site}`);
  const numbers = page.getByRole("region", { name: "Key numbers" });
  await expect(numbers.getByRole("link", { name: /^Open backlog: 3,/ })).toBeVisible();

  // High priority's bar: its pop-up filters the whole dashboard by it.
  await page.getByRole("list", { name: "Open requests by priority" }).getByRole("link", { name: "High", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Filter the dashboard by this" }).click();
  await expect(page).toHaveURL(/priority=/);
  const chips = page.getByRole("list", { name: "Dashboard filtered by" });
  await expect(chips.getByRole("link", { name: "Remove the filter Priority: High" })).toBeVisible();
  await expect(numbers.getByRole("link", { name: /^Open backlog: 2,/ })).toBeVisible();
  // Every widget follows, and its links keep the filter.
  await expect(numbers.getByRole("link", { name: /^Open backlog/ })).toHaveAttribute("href", /priority=.*&range=all/);

  // The technician's name in the workload adds a second filter; a number with only filters the
  // dashboard already has offers nothing.
  await page.getByRole("link", { name: `${run.tech}: 2 open, 0 overdue, oldest 0 days`, exact: true }).click();
  await dialog.getByRole("button", { name: "Filter the dashboard by this" }).click();
  await expect(chips.getByRole("link", { name: `Remove the filter Technician: ${run.tech}` })).toBeVisible();
  await page.getByRole("list", { name: "Open requests by priority" }).getByRole("link", { name: "High", exact: true }).click();
  await expect(dialog.getByRole("link", { name: "Go to list" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Filter the dashboard by this" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();

  // The period changes; the filters stay. Removing the priority chip widens the dashboard again.
  await page.getByLabel("Period", { exact: true }).selectOption("30d");
  await expect(page).toHaveURL(/period=30d/);
  await expect(page).toHaveURL(/priority=/);
  await expect(page).toHaveURL(/technician=/);
  await chips.getByRole("link", { name: "Remove the filter Priority: High" }).click();
  await expect(page).not.toHaveURL(/priority=/);
  await expect(numbers.getByRole("link", { name: /^Open backlog: 2,/ })).toBeVisible();

  // Live updates: a request raised elsewhere shows within a minute, without reloading.
  await page.goto(`/dashboard?site=${run.site}`);
  const live = page.getByRole("button", { name: "Live updates" });
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await expect(numbers.getByRole("link", { name: /^Open backlog: 3,/ })).toBeVisible();
  await page.evaluate(() => ((window as unknown as { __kept: boolean }).__kept = true));
  task("add", key);
  await expect(numbers.getByRole("link", { name: /^Open backlog: 4,/ })).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);

  // Switched off, it stays off after a reload.
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(page.getByRole("button", { name: "Live updates" })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Live updates" }).click();
  await expect(page.getByRole("button", { name: "Live updates" })).toHaveAttribute("aria-pressed", "true");
});
