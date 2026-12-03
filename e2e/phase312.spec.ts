import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 312: a problem's edit page says how many of its assets and CIs are linked outside the editor's
// access (not offered, and kept when saved since Phase 278). Someone who sees them all gets no note.
// The Phase 278 set-up is reused under this run's own address. Global setup removes "E2E " records.

const email = `e2e-p312${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

test("the edit page says how many links are outside the editor's access", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "involved", email], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const number = /P278 (\d+)/.exec(out)?.[1];
  expect(number).toBeTruthy();

  // The technician sees one of the two assets and one of the two CIs.
  await signIn(page, email, password);
  await page.goto(`/problems/${number}/edit`);
  await expect(page.locator('[data-unseen="assetIds"]')).toHaveText("1 more linked asset is outside your access: it is not listed here and stays linked when you save.");
  await expect(page.locator('[data-unseen="ciIds"]')).toHaveText("1 more linked CI is outside your access: it is not listed here and stays linked when you save.");

  // An administrator sees all four: no note.
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto(`/problems/${number}/edit`);
  await expect(admin.getByLabel("Assets involved", { exact: true })).toBeVisible();
  await expect(admin.locator("[data-unseen]")).toHaveCount(0);
  await ctx.close();
});
