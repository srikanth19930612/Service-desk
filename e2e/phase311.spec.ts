import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 311: a technician's form names their memberships of switched-off groups (kept on save since
// Phase 279), each with a Remove box; ticking it and saving takes them out of that group only. The
// Phase 279 set-up is reused under this run's own address.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P279 (\{.*\})/.exec(out)![1]);
};

test("Remove takes a technician out of a switched-off group", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("memberships", `e2e-p311${E2E_DOMAIN}`) as { group: string; old: string; tech: string; gone: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto(`/admin/users/${ids.tech}`);
  await expect(page.getByRole("group", { name: /Also in groups that are switched off/ })).toContainText("E2E P279 old");
  await page.getByRole("checkbox", { name: "Remove E2E P279 old" }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/\/admin\/users\?/, { timeout: 30_000 });
  // Out of the switched-off group; still in the active one.
  expect(run("members-of", ids.old).members).toEqual([]);
  expect(run("members-of", ids.group).members).toEqual([ids.tech, ids.gone].sort());
});
