import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 283: a purchase approval level's form lists only active technicians who may approve purchases,
// and a user group's form only active people. Saving either replaced the list with what was picked,
// so an approver or member switched off since was dropped; a level whose only approver was dropped
// then let anyone who may approve purchases decide it. They now stay. Global setup removes "E2E " records.

const email = `e2e-p283${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P283 (\{.*\})/.exec(out)![1]);
};

test("saving an approval level or a user group keeps the people their forms do not list", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("inactive", email) as { level: string; group: string; gone: string; requester: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The level's form does not list the inactive approver, says they are still named, and keeps them.
  await page.goto(`/admin/purchase-approvals/${ids.level}`);
  // Not among the boxes to tick (Phase 310 names them with a Remove box of their own).
  await expect(page.getByRole("checkbox", { name: "E2E P283 Gone", exact: true })).toHaveCount(0);
  await expect(page.getByRole("group", { name: /Also named, but switched off or no longer able to approve purchases \(kept when you save\)/ })).toContainText("E2E P283 Gone");
  await page.getByLabel("Level name").fill("E2E P283 level");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/admin\/purchase-approvals$/, { timeout: 30_000 });
  expect(run("inactive-read").approverIds).toEqual([ids.gone]);

  // The group's form lists E2E Requester (picked) but not the inactive member; saved as it is.
  await page.goto(`/admin/user-groups/${ids.group}`);
  await expect(page.getByLabel("Members").locator("option:checked")).toHaveCount(1);
  await page.getByLabel("Description").fill("E2E P283 saved");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/admin\/user-groups$/, { timeout: 30_000 });
  expect(run("inactive-read").members).toEqual([ids.gone, ids.requester].sort());
});
