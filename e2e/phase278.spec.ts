import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 278: "Assets involved" and "CIs involved" on a problem's edit page offer only what the person
// may see. Saving used to replace the problem's links with what the form chose, so links to assets and
// CIs the person could not see were removed unasked. They now stay. Global setup removes "E2E " records.

const email = `e2e-p278${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

/** The choices a tick list offers and the ones ticked, by their text. */
async function picked(page: Page, label: string) {
  const list = page.getByRole("group", { name: label, exact: true });
  await expect(list).toBeVisible();
  return {
    offered: (await list.locator("label").allTextContents()).filter((t) => t.includes("E2E P278")),
    chosen: (await list.locator("label:has(:checked)").allTextContents()).filter((t) => t.includes("E2E P278")),
  };
}

test("a problem keeps the assets and CIs its editor cannot see", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "involved", email], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const number = /P278 (\d+)/.exec(out)?.[1];
  expect(number).toBeTruthy();

  // The technician sees only their own asset and CI, chosen; they change the title and save.
  await signIn(page, email, password);
  await page.goto(`/problems/${number}/edit`);
  const assets = await picked(page, "Assets involved");
  expect(assets.offered).toHaveLength(1);
  expect(assets.offered[0]).toContain("E2E P278 mine");
  expect(assets.chosen).toEqual(assets.offered);
  const cis = await picked(page, "CIs involved");
  expect(cis.offered).toHaveLength(1);
  expect(cis.offered[0]).toContain("E2E P278 mine");
  const title = page.getByLabel("Title", { exact: true });
  const renamed = `${await title.inputValue()} (renamed)`;
  await title.fill(renamed);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/problems/${number}(\\?|$)`), { timeout: 30_000 });
  await expect(page.getByRole("heading", { level: 1, name: renamed })).toBeVisible();

  // An administrator still finds all four links: the two the technician could not see were kept.
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto(`/problems/${number}/edit`);
  const all = await picked(admin, "Assets involved");
  expect(all.chosen).toHaveLength(2);
  expect(all.chosen.join(" ")).toContain("E2E P278 theirs");
  const allCis = await picked(admin, "CIs involved");
  expect(allCis.chosen).toHaveLength(2);
  expect(allCis.chosen.join(" ")).toContain("E2E P278 theirs");
  await ctx.close();

  // Unticking their own asset unlinks it, and only it.
  await page.goto(`/problems/${number}/edit`);
  await page.getByRole("group", { name: "Assets involved", exact: true }).getByRole("checkbox", { name: /E2E P278 mine/ }).uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(new RegExp(`/problems/${number}(\\?|$)`), { timeout: 30_000 });
  const ctx2 = await browser.newContext();
  const admin2 = await ctx2.newPage();
  await signIn(admin2, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin2.goto(`/problems/${number}/edit`);
  const left = await picked(admin2, "Assets involved");
  expect(left.chosen).toHaveLength(1);
  expect(left.chosen[0]).toContain("E2E P278 theirs");
  await ctx2.close();
});
