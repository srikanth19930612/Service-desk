// Phase 164: two-factor sign-in, on a throwaway account of its own. The person sets it up in My
// account, signs in with a recovery code and with an app code, makes new recovery codes; an
// administrator resets it; the person sets it up again and turns it off. The Setup rule is never
// changed here: specs run side by side, and a rule that asked administrators for a code would
// stop every other spec signing in (phase164.int.test.ts covers the rule).
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

const email = `e2e-two-factor${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

/** The code the app would show, for this step or the next (the next one is still accepted). */
const appCode = (key: string, ahead = 0) => totpCode(base32Decode(key.replace(/\s/g, "")), totpStep() + ahead);

async function freshPage(browser: Browser) {
  return (await browser.newContext()).newPage();
}

/** Password sign-in that stops at the code page. */
async function toCodePage(page: Page) {
  await signIn(page, email, password, true);
  await expect(page).toHaveURL(/\/login\/two-factor$/);
  await expect(page.getByRole("heading", { name: "Two-factor sign-in" })).toBeVisible();
}

async function enrolInAccount(page: Page) {
  await page.goto("/account");
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  const key = (await page.getByTestId("setup-key").textContent())!.trim();
  // The QR code really draws (a broken image would still take its width and height).
  const qr = page.getByRole("img", { name: "QR code for your authenticator app" });
  await expect(qr).toBeVisible();
  expect(await qr.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  // The password is asked first: a wrong one is refused.
  await page.getByLabel("Your current password").fill("Not-the-password-1");
  await page.getByLabel("Code from the app").fill(appCode(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Your current password is not right.")).toBeVisible();
  await page.getByLabel("Your current password").fill(password);
  await page.getByLabel("Code from the app").fill(appCode(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on. Other sessions were signed out.")).toBeVisible();
  const codes = await page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem").allTextContents();
  expect(codes).toHaveLength(10);
  return { key, codes };
}

test("a person sets up two-factor sign-in, signs in with it, and an administrator resets it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "user", email], { stdio: "inherit", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });

  // Set up in My account.
  await signIn(page, email, password);
  const { key, codes } = await enrolInAccount(page);
  await page.reload();
  await expect(page.getByText(/On since .*10 recovery codes are left\./)).toBeVisible();

  // A password alone no longer signs in: a wrong code is refused, a recovery code works once.
  const second = await freshPage(browser);
  await toCodePage(second);
  await expect(second.locator("main").getByRole("alert")).toHaveCount(0);
  await second.getByLabel("Code", { exact: true }).fill(appCode(key, -5));
  await second.getByRole("button", { name: "Sign in" }).click();
  await expect(second.locator("main").getByRole("alert")).toContainText("That code is not right.");
  await second.getByLabel("Code", { exact: true }).fill(codes[0]);
  await second.getByRole("button", { name: "Sign in" }).click();
  await expect(second).toHaveURL(/\/portal/);

  const third = await freshPage(browser);
  await toCodePage(third);
  await third.getByLabel("Code", { exact: true }).fill(codes[0]);
  await third.getByRole("button", { name: "Sign in" }).click();
  await expect(third.locator("main").getByRole("alert")).toContainText("That code is not right.");
  // The next step's code from the app (the one just used to turn it on cannot sign in again).
  await third.getByLabel("Code", { exact: true }).fill(appCode(key, 1));
  await third.getByRole("button", { name: "Sign in" }).click();
  await expect(third).toHaveURL(/\/portal/);

  // New recovery codes, made with an old one; the old set stops working.
  await third.goto("/account");
  await expect(third.getByText(/9 recovery codes are left\./)).toBeVisible();
  await third.getByLabel(/New recovery codes/).fill(codes[1]);
  await third.getByRole("button", { name: "Make new codes" }).click();
  await expect(third.getByText("New recovery codes made; the old ones no longer work.")).toBeVisible();
  await expect(third.getByRole("list", { name: "Recovery codes" }).getByRole("listitem")).toHaveCount(10);
  await expect(third.locator("body")).not.toContainText(codes[2]);

  // An administrator resets it: the person is signed out, and the password alone works again.
  const admin = await freshPage(browser);
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/two-factor");
  await expect(admin.getByRole("heading", { name: "Two-factor sign-in" })).toBeVisible();
  await expect(admin.getByLabel("Who must use two-factor sign-in")).toBeVisible();
  await admin.goto(`/admin/users?type=REQUESTER&q=${encodeURIComponent(email)}`);
  await admin.getByRole("link", { name: "E2E Throwaway" }).first().click();
  await expect(admin.getByText("Two-factor sign-in is on", { exact: false })).toBeVisible();
  admin.once("dialog", (d) => d.accept());
  await admin.getByRole("button", { name: "Reset two-factor sign-in" }).click();
  // The page shows the account as it is now: no longer on, so nothing left to reset.
  await expect(admin.getByRole("button", { name: "Reset two-factor sign-in" })).toHaveCount(0);
  await expect(admin.getByText("Two-factor sign-in is on", { exact: false })).toHaveCount(0);
  await third.goto("/account");
  await expect(third).toHaveURL(/\/login/);

  const fourth = await freshPage(browser);
  await signIn(fourth, email, password);
  await expect(fourth).toHaveURL(/\/portal/);

  // Set up again, then turned off by its owner with a recovery code.
  const again = await enrolInAccount(fourth);
  await fourth.reload();
  await fourth.getByLabel(/Turn off/).fill(again.codes[3]);
  await fourth.getByRole("button", { name: "Turn off" }).click();
  await expect(fourth.getByRole("button", { name: "Set up two-factor sign-in" })).toBeVisible();
  await fourth.reload();
  await expect(fourth.getByText(/Two-factor sign-in is off\. With it on/)).toBeVisible();
});

test("the code page sends anyone without a password sign-in in progress back to sign in", async ({ page }) => {
  await page.goto("/login/two-factor");
  await expect(page).toHaveURL(/\/login$/);
});
