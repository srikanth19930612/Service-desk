import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 296: a change's stage status form listed the stage's active statuses only. A change on a status
// switched off since showed the first status instead, so "Update status" (to add a comment, say) moved
// it there. The form now lists the change's own status as current, and the save takes it as no change.
// Global setup removes "E2E " changes.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "stage-status-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P296 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a change on a status switched off since keeps it when its status form is sent", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P296 Status change");
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P296 Status change" })).toBeVisible();
  const number = new URL(page.url()).pathname.split("/").pop()!;
  try {
    const { status } = run("make", number) as { status: string };
    await page.reload();
    await expect(page.locator("#stage-status option:checked")).toHaveText("E2E P296 status (current)");
    await page.locator("#status-comment").fill("E2E P296 still on it");
    await page.getByRole("button", { name: "Update status" }).click();
    await expect(page.getByText("Status updated.")).toBeVisible();
    expect(run("read", number)).toEqual({ statusId: status });
  } finally {
    run("off");
  }
});
