import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN, E2E_EDITOR_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 334: someone who may edit a record but not assign it has an edit page open; meanwhile an
// administrator assigns the record. Their page still holds the old assignment, and saving it used to
// stop on "You cannot change who …" (they had changed nothing of it). The save now leaves the new
// assignment as it is and saves what they changed. Global setup removes "E2E " records.

const email = `e2e-p334${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

const task = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "stale-assignment", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  return JSON.parse(/P334 (\{.*\})/.exec(out)![1]);
};

/** An administrator, in their own session, sets the record's technician to E2E Tech on its edit page. */
async function adminAssigns(browser: Browser, url: string) {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto(`${url}/edit`);
  const technician = admin.getByLabel("Technician", { exact: true });
  const value = await technician.locator("option", { hasText: "E2E Tech" }).first().getAttribute("value");
  await technician.selectOption(value!);
  await admin.getByRole("button", { name: "Save changes" }).click();
  await admin.waitForURL(new RegExp(`${url}(\\?|$)`), { timeout: 30_000 });
  await ctx.close();
}

async function renameAndSave(page: Page, field: string, renamed: string) {
  await page.getByLabel(field, { exact: field === "Title" }).fill(renamed);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: renamed })).toBeVisible({ timeout: 30_000 });
}

test("a problem editor's page opened before an assignment saves and keeps it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const made: { number: number; title: string } = task("make", email);
  const url = `/problems/${made.number}`;

  // The technician may edit but not assign: their page holds the assignment as it was (none).
  await signIn(page, email, password);
  await page.goto(`${url}/edit`);
  await expect(page.getByLabel("Technician", { exact: true })).toHaveCount(0);

  await adminAssigns(browser, url);

  // They save their new title: it is saved, and the technician the administrator gave stays.
  await renameAndSave(page, "Title", `${made.title} renamed`);
  expect(task("read", "problem", String(made.number))).toEqual({ title: `${made.title} renamed`, technician: "E2E Tech" });
});

test("a request editor's page opened before an assignment saves and keeps it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const subject = `E2E P334 request ${Date.now().toString(36)}`;
  // An administrator raises an unassigned request.
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/requests/new");
  await admin.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await admin.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await admin.getByLabel("Subject *").fill(subject);
  await admin.getByRole("button", { name: "Create request" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const number = /requests\/(\d+)/.exec(admin.url())![1];
  await ctx.close();
  const url = `/requests/${number}`;

  // The editor (who may edit requests, not assign them) opens its edit page; then it is assigned.
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await page.goto(`${url}/edit`);
  await expect(page.getByLabel("Subject *")).toHaveValue(subject);
  await adminAssigns(browser, url);

  await renameAndSave(page, "Subject *", `${subject} renamed`);
  expect(task("read", "request", number)).toEqual({ title: `${subject} renamed`, technician: "E2E Tech" });
});
