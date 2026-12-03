import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 309: "Still with this person" also lists the CAB votes waiting on the person (and stage
// sign-offs, covered by the integration test), each linked to its change. Global setup removes "E2E " changes.

const email = `e2e-p309${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "work-votes", ...args], { encoding: "utf8", shell: true });
  const m = /P309 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a person's page lists the CAB votes waiting on them", async ({ page }) => {
  test.setTimeout(180_000);
  const title = `E2E P309 ${Date.now().toString(36).slice(-5)} Core switch`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const number = page.url().split("?")[0].split("/").pop()!;
  const ids = run("make", email, number) as { tech: string };
  try {
    await page.goto(`/admin/users/${ids.tech}`);
    const panel = page.getByRole("region", { name: "Still with this person" });
    await expect(panel.locator('[data-work="cabVotes"]')).toContainText("CAB votes waiting on them: 1");

    // The change's link opens it.
    await panel.getByRole("link", { name: new RegExp(title) }).click();
    await expect(page).toHaveURL(new RegExp(`/changes/${number}`));
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  } finally {
    run("off", email);
  }
});
