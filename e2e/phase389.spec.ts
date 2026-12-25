// Phase 389: the drill-down pop-up for problems. On a site of its own with two open, unassigned
// problems, the administrator clicks "Unassigned and open" on the Problems dashboard: a pop-up lists
// exactly those problems, picks one up and assigns the other to the E2E technician in place, and
// "Go to list" opens the problems list the number links to.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p389", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P389 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

const run = Date.now().toString(36);
test.afterAll(() => {
  task("off", run);
});

const unassigned = (page: Page) => page.getByRole("link", { name: /^\d+ Unassigned and open$/ });

test("a Problems dashboard number opens its problems in a pop-up, with Pick up and Assign in place", async ({ page }) => {
  test.setTimeout(240_000);
  const made = task<{ site: string; pick: string; give: string; tech: string }>("on", run);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const home = `/dashboard?dashboard=problems&site=${made.site}`;
  await page.goto(home);
  const tile = unassigned(page);
  await expect(tile).toHaveAccessibleName("2 Unassigned and open", { timeout: 60_000 });
  const href = (await tile.getAttribute("href"))!;
  expect(href).toMatch(/^\/problems\?/);

  await tile.click();
  const dialog = page.getByRole("dialog", { name: "2 Unassigned and open" });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL((url) => url.pathname === "/dashboard" && url.searchParams.get("dashboard") === "problems");
  await expect(dialog.getByText(/^2 problems\.$/)).toBeVisible();
  await expect(dialog.getByRole("columnheader")).toHaveText(["Problem", "Title", "Status", "Technician", "Due by", "Actions"]);
  const row = (title: string) => dialog.getByRole("row").filter({ hasText: title });
  await expect(row(made.pick)).toBeVisible();
  await expect(row(made.give)).toBeVisible();

  // Pick up: the problem is the administrator's, and leaves the unassigned ones.
  await row(made.pick).getByRole("button", { name: /^Pick up / }).click();
  await expect(dialog.getByRole("status")).toContainText("updated");
  await expect(row(made.pick)).toHaveCount(0);
  await expect(dialog.getByText(/^1 problem\.$/)).toBeVisible();

  // Assign to the E2E technician, through the problems list's own Assign.
  await row(made.give).getByRole("combobox", { name: /^Technician for / }).selectOption(made.tech);
  await row(made.give).getByRole("button", { name: /^Assign / }).click();
  await expect(dialog.getByText("No problems.")).toBeVisible();
  const who = task<Record<string, string | null>>("who", run);
  expect(who).toEqual({ [made.pick]: E2E_ADMIN_EMAIL, [made.give]: E2E_TECH_EMAIL });

  // The dashboard's number follows; "Go to list" opens the list the number links to.
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(unassigned(page)).toHaveAccessibleName("0 Unassigned and open");
  await unassigned(page).click();
  await page.getByRole("dialog").getByRole("link", { name: "Go to list" }).click();
  await expect(page).toHaveURL((url) => url.pathname + url.search === href, { timeout: 60_000 });
});
