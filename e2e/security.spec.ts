// Security checks (the 2026-11-08 VAPT): who may open what, one requester's request kept from
// another, text from requesters never run as script, the session cookie, and the sign-in lockout.
// Uses the run's throwaway users only.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const XSS = `<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>`;

/** The status a path answers with, without following redirects, and where it sends to. */
async function probe(request: APIRequestContext, path: string) {
  const res = await request.get(path, { maxRedirects: 0 });
  return { status: res.status(), location: res.headers()["location"] ?? "" };
}

async function raiseRequest(page: Page, subject: string) {
  await page.goto("/portal/catalog?q=install");
  await page.getByRole("link", { name: /Install software/ }).click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel("Software name and version *").fill(XSS);
  await page.getByLabel("Do you already have a licence? *").selectOption("no");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText(/your request .* has been received/)).toBeVisible();
  return Number(page.url().match(/requests\/(\d+)/)![1]);
}

test("a requester cannot open the console, Setup, exports or technician lookups", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  const paths = ["/", "/requests", "/requests/1", "/assets", "/reports", "/admin", "/admin/users", "/admin/mail-server", "/reports/export", "/timesheets/export", "/admin/audit-log/export", "/admin/system-log/export", "/admin/export-data/x/file", "/api/users/search?q=e2e"];
  for (const path of paths) {
    const { status, location } = await probe(page.request, path);
    expect.soft(status === 200 ? `${path} answered 200` : "kept out", path).toBe("kept out");
    if (status >= 300 && status < 400) expect.soft(location, path).not.toMatch(new RegExp(`${path.replace(/[?]/g, "\\?")}$`));
  }
});

// SEC-09, fixed in Phase 161: the console's CSV export (technician, group and SLA columns) is
// for technicians only.
test("a requester cannot use the console's request export", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  expect((await probe(page.request, "/requests/export")).status).not.toBe(200);
});

test("a technician without Setup rights is kept out of Setup", async ({ page }) => {
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  for (const path of ["/admin/mail-server", "/admin/users", "/admin/roles", "/admin/custom-actions", "/admin/audit-log/export", "/admin/export-data/x/file"]) {
    const { status } = await probe(page.request, path);
    expect.soft(status === 200 ? `${path} answered 200` : "kept out", path).toBe("kept out");
  }
});

test("one requester cannot see another's request, and requester text never runs", async ({ page, browser }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  const number = await raiseRequest(page, `VAPT ${XSS}`);
  await page.getByLabel("Add a message").fill(XSS);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText(XSS).first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

  // Another requester: not in the portal, not in the console.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  const res = await other.goto(`/portal/requests/${number}`);
  expect(res?.status() === 200 && (await other.getByText("VAPT").count()) > 0 ? "shown" : "hidden").toBe("hidden");
  expect((await probe(other.request, `/requests/${number}`)).status).not.toBe(200);

  // The technician sees it as text: nothing runs, in the request page or its conversation.
  const admin = await (await browser.newContext()).newPage();
  const dialogs: string[] = [];
  admin.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  for (const tab of ["", "?tab=details", "?tab=conversations", "?tab=history"]) {
    await admin.goto(`/requests/${number}${tab}`);
    await expect(admin.getByText(/VAPT/).filter({ visible: true }).first()).toBeVisible();
    expect(await admin.evaluate(() => (window as unknown as { __xss?: number }).__xss), tab).toBeUndefined();
  }
  await admin.goto(`/requests?q=VAPT`);
  expect(await admin.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(dialogs).toEqual([]);
});

test("the session cookie is HttpOnly and SameSite, and dies with sign-out", async ({ page, browser }) => {
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  const cookie = (await page.context().cookies()).find((c) => c.name === "sd_session")!;
  expect(cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe("Lax");
  expect(cookie.value.length).toBeGreaterThanOrEqual(40);
  // document.cookie cannot read it.
  expect(await page.evaluate(() => document.cookie)).not.toContain("sd_session");

  // Sign out, then replay the old cookie from elsewhere.
  await page.getByLabel("Account menu").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
  const replay = await browser.newContext();
  await replay.addCookies([{ ...cookie }]);
  const again = await replay.newPage();
  await again.goto("/requests");
  await expect(again).toHaveURL(/\/login/);
});

test("five wrong passwords hold sign-in back, with the same answer an unknown address gets", async ({ page }) => {
  // Its own account: in dev every browser shares one address, so locking a shared user would
  // hold back the other specs that sign in as it.
  const email = `e2e-lockout${E2E_DOMAIN}`;
  const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "user", email], { stdio: "inherit", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });

  const answer = async () => (await page.getByRole("alert").filter({ hasText: "Incorrect email or password" }).first().textContent())?.trim();
  await signIn(page, `nobody-here${E2E_DOMAIN}`, "Wrong-password-12345", true);
  const unknown = await answer();
  expect(unknown).toContain("Incorrect email or password.");
  for (let i = 0; i < 5; i++) {
    await signIn(page, email, "Wrong-password-12345", true);
    expect(await answer()).toBe(unknown);
  }
  // Even the right password is refused from here now, and the page says nothing different
  // (Phase 161, SEC-08: no "this account is locked" that would confirm the account exists).
  await signIn(page, email, password, true);
  expect(await answer()).toBe(unknown);
  await expect(page).toHaveURL(/\/login/);
});
