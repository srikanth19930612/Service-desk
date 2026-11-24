import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 313: a release downtime's "Associated changes" lists only the release's changes the person may
// see that are not in the trash, and the save keeps the others (Phase 282). The edit form now says how
// many it keeps, and the downtime's row names only the listed ones, counting the rest.
// Global setup removes "E2E " records.

const email = `e2e-p313${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
const ids = (out: string) => JSON.parse(/P313 (.+)/.exec(out)![1]);
const note = (n: number) =>
  n === 1
    ? "1 more associated change is not listed here (outside your access, in the trash or no longer this release's) and stays associated when you save."
    : `${n} more associated changes are not listed here (outside your access, in the trash or no longer this release's) and stay associated when you save.`;

test("a release downtime says how many associated changes its form keeps unlisted", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const { release, mine, theirs, trashed } = ids(task("downtime-kept", email));

  // The planner sees only their own change: the other two are kept, and counted.
  await signIn(page, email, password);
  await page.goto(`/releases/${release}?tab=planning`);
  const row = page.getByRole("region", { name: "Downtime" }).getByRole("row").filter({ hasText: "E2E P313 Cut-over" });
  await expect(row).toContainText(new RegExp(`Changes: \\S*${mine}, 2 more not listed`));
  await row.locator("summary").filter({ hasText: "Edit" }).click();
  const form = row.locator("form");
  await expect(form.locator('[data-unseen="changeIds"]')).toHaveText(note(2));
  // Moving the time keeps all three, as the note says.
  await form.getByLabel("Scheduled end").fill("2031-07-03T12:00");
  await form.getByRole("button", { name: "Save downtime" }).click();
  await expect(page.getByText("Downtime saved.")).toBeVisible({ timeout: 15_000 });
  expect(ids(task("downtime-kept-read", String(release)))).toEqual([mine, theirs, trashed].sort((a, b) => a - b));

  // An administrator sees both live changes: only the trashed one is kept unlisted.
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto(`/releases/${release}?tab=planning`);
  const adminRow = admin.getByRole("region", { name: "Downtime" }).getByRole("row").filter({ hasText: "E2E P313 Cut-over" });
  await expect(adminRow).toContainText(new RegExp(`Changes: \\S*${mine}, \\S*${theirs}, 1 more not listed`));
  await adminRow.locator("summary").filter({ hasText: "Edit" }).click();
  await expect(adminRow.locator('[data-unseen="changeIds"]')).toHaveText(note(1));
  await ctx.close();
});
