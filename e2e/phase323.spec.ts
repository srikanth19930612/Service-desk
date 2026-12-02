import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 323: Hand over work on a project's Members tab gives a benched member's open tasks and
// milestones to another member in one step. Global setup removes the "E2E " projects.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "project-work", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P323 (.+)/.exec(s)![1]);

test("a benched member's open tasks and milestone are handed over to the manager", async ({ page }) => {
  test.setTimeout(180_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P323 ${run} Office move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P323 ${run} Office move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];
  const projectId = projectUrl.split("/").pop()!;

  await page.goto(`${projectUrl}?tab=members`);
  await page.getByRole("combobox", { name: "Person" }).fill("E2E Tech");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByRole("button", { name: "Add or change member" }).click();
  const row = page.getByRole("row").filter({ hasText: "E2E Tech" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  // E2E Tech's work, then on the bench.
  task("make", projectId);
  await page.reload();
  await expect(row).toContainText("Inactive");

  await row.getByRole("checkbox").check();
  await page.locator("summary").filter({ hasText: "Hand over work" }).click();
  const to = page.getByLabel("Give their open tasks and milestones to");
  // Only active members (and Nobody) are offered.
  await expect(to.locator("option")).toHaveText(["E2E Admin", "Nobody (unassigned)"]);
  await to.selectOption({ label: "E2E Admin" });
  await page.getByRole("button", { name: "Hand over the selected members' open tasks and milestones" }).click();
  await expect(page.getByText(/2 task/)).toBeVisible({ timeout: 15_000 });

  expect(out(task("read", projectId))).toEqual({
    "E2E P323 fit racks": "E2E Admin",
    "E2E P323 label racks": "E2E Admin",
    "E2E P323 order racks": "E2E Tech",
    "E2E P323 racks": "E2E Admin",
  });
});
