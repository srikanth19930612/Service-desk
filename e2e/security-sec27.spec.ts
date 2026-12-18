// SEC-27 (security review 2026-12-12): password reset and invite links carried their token in the
// query string, so it landed in Caddy's request log. The token now goes after "#", which the
// browser never sends; the page reads it, clears it from the address bar and posts it in the body.
// Uses the run's throwaway user only.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const email = `e2e-sec27${E2E_DOMAIN}`;
const newPassword = () => `E2e-${randomBytes(12).toString("base64url")}1a`;

/** The reset link of the user's last reset mail, and a fresh link in the old "?token=" form. */
function links() {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "sec27", email], { encoding: "utf8", shell: true, env: process.env });
  return JSON.parse(/SEC27 (.*)/.exec(out)![1]) as { link: string | null; legacy: string };
}

/** Every address the page asks the server for, and every Referer it sends, from now on. */
function watch(page: Page) {
  const seen: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    seen.push(u.pathname + u.search); // what reaches the server: the part after "#" never does
    const referer = r.headers()["referer"];
    if (referer) seen.push(referer);
  });
  return seen;
}

async function choosePassword(page: Page, password: string) {
  await page.getByLabel("New password").fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL(/\/login\?reset=1/);
  await expect(page.getByText("Your password was changed.")).toBeVisible();
}

test.beforeAll(() => {
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "user", email], { stdio: "inherit", env: { ...process.env, E2E_TMP_PASSWORD: newPassword() }, shell: true });
});

test("a reset link's token is never sent to the server, and the password is set", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();

  const { link } = links();
  expect(link).toMatch(/^\/reset-password#token=[A-Za-z0-9_-]{40,}$/);
  const token = link!.split("#token=")[1];

  const seen = watch(page);
  const res = await page.goto(link!);
  expect(res!.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByLabel("New password")).toBeVisible();
  // The address bar (and so history and the form's post address) no longer holds the token.
  expect(page.url()).toMatch(/\/reset-password$/);

  const password = newPassword();
  await choosePassword(page, password);
  expect(seen.filter((s) => s.includes(token))).toEqual([]);
  expect(seen.some((s) => s.startsWith("/reset-password"))).toBe(true);

  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/portal/);
});

test("a link sent before the change still works, and the token leaves the address bar", async ({ page }) => {
  const { legacy } = links();
  const token = legacy.split("?token=")[1];
  const seen = watch(page);
  await page.goto(legacy);
  await expect(page).toHaveURL(/\/reset-password$/);
  await expect(page.getByLabel("New password")).toBeVisible();

  const password = newPassword();
  await choosePassword(page, password);
  // Only the opening request carried it (that is how the old link was written); nothing after it.
  expect(seen.filter((s) => s.includes(token))).toEqual([`/reset-password?token=${token}`]);

  await signIn(page, email, password);
  await expect(page).toHaveURL(/\/portal/);
});

test("without a token the page says so", async ({ page }) => {
  await page.goto("/reset-password");
  await expect(page.getByText("This link is missing its token.")).toBeVisible();
});
