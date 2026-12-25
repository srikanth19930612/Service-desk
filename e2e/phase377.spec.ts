// Phase 377: the dashboard's drill-down pop-up. The administrator clicks the Unassigned number on the
// Helpdesk dashboard: a pop-up lists exactly those requests (its total is the number clicked), picks
// one up and assigns another to the E2E technician in place, and "Go to list" opens the list the
// number links to. A click with Ctrl still opens the list itself.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p377", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P377 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

const run = Date.now().toString(36);
test.afterAll(() => {
  task("off", run);
});

const unassigned = (page: Page) => page.getByRole("link", { name: /^\d+ Unassigned$/ });

test("a dashboard number opens its requests in a pop-up, with Pick up and Assign in place", async ({ page }) => {
  test.setTimeout(240_000);
  const made = task<{ pick: string; give: string; tech: string }>("on", run);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/dashboard?dashboard=helpdesk");
  const tile = unassigned(page);
  await expect(tile).toBeVisible({ timeout: 60_000 });
  const href = (await tile.getAttribute("href"))!;
  const count = Number((await tile.innerText()).match(/\d+/)![0]);

  await tile.click();
  const dialog = page.getByRole("dialog", { name: `${count} Unassigned` });
  await expect(dialog).toBeVisible();
  // The page stays: the pop-up is over the dashboard.
  await expect(page).toHaveURL(/\/dashboard\?dashboard=helpdesk$/);
  await expect(dialog.getByText(new RegExp(`^${count} requests`))).toBeVisible();
  const row = (subject: string) => dialog.getByRole("row").filter({ hasText: subject });
  await expect(row(made.pick)).toBeVisible();
  await expect(row(made.give)).toBeVisible();

  // Pick up: the request is the administrator's, and leaves the unassigned ones.
  await row(made.pick).getByRole("button", { name: /^Pick up / }).click();
  await expect(dialog.getByRole("status")).toContainText("1 request(s) updated.");
  await expect(row(made.pick)).toHaveCount(0);
  await expect(dialog.getByText(new RegExp(`^${count - 1} requests?`))).toBeVisible();

  // Assign to the E2E technician.
  await row(made.give).getByRole("combobox", { name: /^Technician for / }).selectOption(made.tech);
  await row(made.give).getByRole("button", { name: /^Assign / }).click();
  await expect(dialog.getByRole("status")).toContainText("1 request(s) updated.");
  await expect(row(made.give)).toHaveCount(0);
  const who = task<Record<string, string | null>>("who", run);
  expect(who).toEqual({ [made.pick]: E2E_ADMIN_EMAIL, [made.give]: E2E_TECH_EMAIL });

  // The dashboard's number follows.
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(unassigned(page)).toHaveText(new RegExp(`^${count - 2}\\s*Unassigned$`));

  // Escape closes it too; "Go to list" opens the list the number links to.
  await unassigned(page).click();
  await expect(dialog.or(page.getByRole("dialog"))).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await unassigned(page).click();
  await page.getByRole("dialog").getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL((url) => url.pathname + url.search === href, { timeout: 60_000 });

  // With Ctrl, the number opens the list itself (here in a new tab), as a link does.
  await page.goto("/dashboard?dashboard=helpdesk");
  const [popup] = await Promise.all([page.context().waitForEvent("page"), unassigned(page).click({ modifiers: ["Control"] })]);
  await expect(popup).toHaveURL((url) => url.pathname === "/requests", { timeout: 60_000 });
  await expect(page.getByRole("dialog")).toBeHidden();
});
