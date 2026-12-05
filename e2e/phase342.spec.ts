// Phase 342: a department head gets a read-only "My department's assets" view on the portal's
// Assets tab; someone who heads nothing does not, even by typing the address.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

/** Runs the p342 database task and returns what it printed after "P342 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p342", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P342 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

test("a department head sees the department's assets, read only; others never get the view", async ({ page }) => {
  test.setTimeout(120_000);
  const r = task<{ tag: string; department: string; printer: string; projector: string }>("make");
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/assets");
    await openDetails(page.locator('details[data-menu="views"]'));
    await page.getByRole("link", { name: "My department's assets" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "My department's assets" })).toBeVisible();
    await expect(page.getByText(`Equipment assigned to ${r.department}`)).toBeVisible();

    // What is assigned to the department, and what is lent to it with its return date.
    await expect(page.getByRole("row").filter({ hasText: r.printer })).toContainText(r.department);
    await expect(page.getByRole("row").filter({ hasText: r.projector })).toContainText(`${r.department} (department)`);
    // Read only: nothing to confirm and no "Report an issue" for the department's things.
    await expect(page.getByRole("link", { name: /Report an issue/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Yes, I have it" })).toHaveCount(0);
  } finally {
    task("off", r.tag);
  }

  // Heading nothing again, the address falls back to the person's own assets.
  await page.goto("/portal/assets?view=department");
  await expect(page.getByRole("heading", { level: 1, name: "My assets" })).toBeVisible();
  await expect(page.getByText(r.printer)).toHaveCount(0);
});
