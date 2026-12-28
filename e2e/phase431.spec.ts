// Phase 431: the vault's key page, as its keeper uses it. Values kept before a value named its
// key are counted there; "Seal everything with the key in use" needs the vault unlocked, moves
// them to the key in use, and leaves every password and note what it was.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const email = `e2e-vaultkey-${run}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const system = `E2E P422 ${run} Key test switch`;

const task = (args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p422", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
const answer = (out: string) => JSON.parse(out.split("\n").find((l) => l.startsWith("P422 "))!.slice(5));
/**
 * The next code the app would show that has not been used yet. A code works once, and only the present 30 seconds
 * and their neighbours are accepted, so a third code has to wait until the clock has caught up with the second.
 */
let lastStep = 0;
async function nextCode(key: string) {
  while (lastStep > totpStep()) await new Promise((r) => setTimeout(r, 1000));
  lastStep = Math.max(lastStep + 1, totpStep());
  return totpCode(base32Decode(key.replace(/\s/g, "")), lastStep);
}

async function unlock(page: Page, code: string) {
  await page.getByLabel("Code from your phone app").fill(code);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator("[data-vault=open]")).toContainText("Open until");
}

test("a keeper seals older values with the key in use, and every password stays what it was", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const made = answer(task(["make", email, run]));
  await signIn(page, email, password);
  await page.goto("/account");
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  const key = (await page.getByTestId("setup-key").textContent())!.trim();
  await page.getByLabel("Your current password").fill(password);
  await page.getByLabel("Code from the app").fill(await nextCode(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on. Other sessions were signed out.")).toBeVisible();

  // One login with a password and notes.
  await page.goto("/passwords");
  await unlock(page, await nextCode(key));
  await page.getByRole("navigation", { name: "Sites" }).getByRole("link", { name: new RegExp(made.site) }).click();
  await page.getByRole("link", { name: "Add hardware" }).click();
  await page.getByLabel("Name", { exact: true }).fill(system);
  await page.getByLabel("User name").fill("admin");
  const secret = `Key-Test-${randomBytes(6).toString("hex")}!`;
  await page.getByLabel("Password", { exact: true }).fill(secret);
  const note = `Console PIN ${randomBytes(3).toString("hex")}`;
  await page.getByLabel("Notes").fill(note);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: `${system} is added.` })).toBeVisible();
  await page.locator("[data-login]").getByRole("link", { name: system }).click();
  await expect(page.getByRole("heading", { name: system, level: 1 })).toBeVisible();
  const detail = page.url().replace(/\?.*$/, "");
  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.locator("[data-vault=locked]")).toBeVisible();

  // As if both values had been kept before a value named its key.
  expect(answer(task(["older", run])).changed).toBe(2);

  // The key page is for whoever looks after the server: named in Setup, not over the list (Phase 512).
  await page.goto("/passwords");
  await expect(page.getByRole("link", { name: "Vault key" })).toHaveCount(0);
  await page.goto("/passwords/key");
  await expect(page.getByRole("heading", { name: "Vault key", level: 1 })).toBeVisible();
  const card = page.locator("[data-vault-key]");
  await expect(card).toHaveAttribute("data-vault-key", "older");
  // At least this login's two; a run that broke off earlier may have left more, and sealing takes those too.
  const older = Number((await card.locator('tr[data-key-row="older"] td').last().textContent())!.trim());
  expect(older).toBeGreaterThanOrEqual(2);
  await expect(card).toContainText("nothing here shows which key sealed");
  // Neither key nor password is on the page: only the key's short name.
  expect(await page.content()).not.toContain(secret);
  await expect(card.locator('tr[data-key-row="current"]')).toContainText(/\([0-9a-f]{8}\)/);

  // Locked: nothing is sealed again.
  const seal = card.getByRole("button", { name: "Seal everything with the key in use" });
  await seal.click();
  await expect(card.getByRole("alert")).toContainText("Type the 6-digit code from your phone app first.");
  await expect(card).toHaveAttribute("data-vault-key", "older");

  await unlock(page, await nextCode(key));
  await seal.click();
  // Nothing is left to seal, so the button goes with its form and the card says where things stand.
  await expect(card).toHaveAttribute("data-vault-key", "settled");
  await expect(card.locator('tr[data-key-row="older"]')).toHaveCount(0);
  await expect(card).toContainText("Everything is sealed with the key in use. Nothing to do.");
  await expect(card.getByRole("button", { name: "Seal everything with the key in use" })).toHaveCount(0);

  // The password and the notes are what was typed, and the login's own log has no entry for it.
  await page.goto(detail);
  const current = page.locator("[data-secret]").first();
  await current.getByRole("button", { name: `Show the password of ${system}` }).click();
  await expect(current.locator("[data-secret-value]")).toHaveText(secret);
  await page.getByRole("button", { name: "Show notes" }).click();
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue(note);
  const kept = answer(task(["read", run]));
  expect(kept.logins).toEqual([[system, "admin", 1, 1, true, true]]);
  expect(kept.actions.filter((a: string) => a === "CHANGED" || a === "EDITED")).toEqual([]);

  // System status says the vault's key opens everything.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/system-status");
  const check = admin.locator('tr[data-check="vaultKey"]');
  await expect(check).toContainText("Password vault key");
  await expect(check).toContainText("Every kept value opens with the key in use.");
  await admin.context().close();

  // A technician without the right has no key page.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await other.goto("/passwords/key");
  await expect(other).toHaveURL(/\/forbidden/);
  await other.context().close();
});