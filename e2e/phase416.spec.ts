import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Browser } from "@playwright/test";
import { E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 416: a sign-in from a browser the person has not used before is told to them under the
// bell, and the security contact file is public. The technician is this test's own (global setup
// removes it), so the notice reaches no other test.

const email = `e2e-p416${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:141.0) Gecko/20100101 Firefox/141.0";
const TITLE = "New sign-in to your account: Firefox on Linux";

async function noticesAfterSignIn(browser: Browser, userAgent?: string) {
  const context = await browser.newContext(userAgent ? { userAgent } : {});
  const page = await context.newPage();
  await signIn(page, email, password);
  await page.goto("/notifications");
  const items = page.getByRole("listitem").filter({ hasText: TITLE });
  const count = await items.count();
  const text = count ? await items.first().innerText() : "";
  await context.close();
  return { count, text };
}

test("a sign-in from a new browser is told under the bell, once", async ({ browser }) => {
  test.setTimeout(180_000);
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p416", email], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });

  // The first browser the account is ever seen on is kept without a word, and so is the same one again.
  expect((await noticesAfterSignIn(browser)).count).toBe(0);
  expect((await noticesAfterSignIn(browser)).count).toBe(0);

  // Another browser: one notice, which says what to do if it was not them.
  const told = await noticesAfterSignIn(browser, FIREFOX);
  expect(told.count).toBe(1);
  expect(told.text).toContain("If this was not you");

  // That browser is known now, and the first one still is.
  expect((await noticesAfterSignIn(browser, FIREFOX)).count).toBe(1);
  expect((await noticesAfterSignIn(browser)).count).toBe(1);
});

test("the security contact file needs no sign-in", async ({ request }) => {
  // The test server names a contact (SECURITY_CONTACT in the runner's settings).
  const res = await request.get("/.well-known/security.txt", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/plain");
  const text = await res.text();
  expect(text).toMatch(/^Contact: mailto:security@e2e\.test\n/);
  expect(text).toMatch(/\nExpires: \d{4}-\d{2}-\d{2}T00:00:00\.000Z\n/);
  // Anything else under .well-known still asks for a sign-in.
  expect((await request.get("/.well-known/other", { maxRedirects: 0 })).status()).toBe(307);
});
