import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 279: a technician group's form lists only active technicians, and a technician's form only
// active groups. Saving either replaced every membership with the boxes ticked, so an inactive
// member (and their place on the group's notify list) or an inactive group's membership was lost
// unasked. They now stay. Global setup removes "E2E " records and the run's users.

const email = `e2e-p279${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P279 (\{.*\})/.exec(out)![1]);
};

test("saving a group or a technician keeps the memberships their forms do not list", async ({ page }) => {
  test.setTimeout(180_000);
  const ids = run("memberships", email) as { group: string; old: string; tech: string; gone: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The group's form lists E2E Tech (ticked) but not the inactive member; a new description is saved.
  await page.goto(`/admin/technician-groups/${ids.group}`);
  await expect(page.getByRole("checkbox", { name: "E2E Tech", exact: true })).toBeChecked();
  // Not among the boxes to tick (Phase 310 names them with a Remove box of their own).
  await expect(page.getByRole("checkbox", { name: "E2E P279 Gone", exact: true })).toHaveCount(0);
  await page.getByLabel("Description").fill("E2E P279 saved");
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/admin\/technician-groups$/, { timeout: 30_000 });
  // Both members stay, and the inactive one is still on the notify list.
  expect(run("members-of", ids.group)).toEqual({ members: [ids.tech, ids.gone].sort(), notifyNewIds: [ids.gone] });

  // E2E Tech's own form lists the active group (ticked) but not the inactive one; saved as it is.
  await page.goto(`/admin/users/${ids.tech}`);
  await expect(page.getByRole("checkbox", { name: /E2E P279 group/ })).toBeChecked();
  // Not among the boxes to tick (Phase 311 names it with a Remove box of its own).
  await expect(page.getByRole("checkbox", { name: /^E2E P279 old/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/\/admin\/users\?/, { timeout: 30_000 });
  expect(run("members-of", ids.old).members).toEqual([ids.tech]);
  expect(run("members-of", ids.group).members).toEqual([ids.tech, ids.gone].sort());

  // Unticking the group on E2E Tech's form removes that membership, and only it.
  await page.goto(`/admin/users/${ids.tech}`);
  await page.getByRole("checkbox", { name: /E2E P279 group/ }).uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/\/admin\/users\?/, { timeout: 30_000 });
  expect(run("members-of", ids.group).members).toEqual([ids.gone]);
  expect(run("members-of", ids.old).members).toEqual([ids.tech]);
});
