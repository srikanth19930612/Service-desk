import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 310: the technician group, user group and purchase approval level forms name the people they
// keep but cannot list (Phases 279 and 283), each with a Remove box; ticking it and saving takes them
// off. The Phase 279 and 283 set-ups are reused, under this run's own addresses.

const run = (marker: string, ...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(new RegExp(`${marker} (\\{.*\\})`).exec(out)![1]);
};

test("Remove takes a switched-off person off a group or an approval level", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A technician group: the switched-off member is named with a Remove box; removing them also takes
  // them off the list to notify.
  const t = run("P279", "memberships", `e2e-p310a${E2E_DOMAIN}`) as { group: string; tech: string; gone: string };
  await page.goto(`/admin/technician-groups/${t.group}`);
  await expect(page.getByRole("group", { name: /Also members, but switched off/ })).toContainText("E2E P279 Gone");
  await page.getByRole("checkbox", { name: "Remove E2E P279 Gone" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/admin\/technician-groups$/, { timeout: 30_000 });
  expect(run("P279", "members-of", t.group)).toEqual({ members: [t.tech], notifyNewIds: [] });

  // A purchase approval level and a user group.
  const ids = run("P283", "inactive", `e2e-p310b${E2E_DOMAIN}`) as { level: string; group: string; gone: string; requester: string };
  await page.goto(`/admin/purchase-approvals/${ids.level}`);
  const kept = page.getByRole("group", { name: /Also named, but switched off/ });
  await expect(kept).toContainText("With nobody named left, anyone who may approve purchases decides this level.");
  await kept.getByRole("checkbox", { name: "Remove E2E P283 Gone" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/admin\/purchase-approvals$/, { timeout: 30_000 });
  expect(run("P283", "inactive-read").approverIds).toEqual([]);

  await page.goto(`/admin/user-groups/${ids.group}`);
  await page.getByRole("checkbox", { name: "Remove E2E P283 Gone" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/\/admin\/user-groups$/, { timeout: 30_000 });
  expect(run("P283", "inactive-read").members).toEqual([ids.requester]);
});
