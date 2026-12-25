import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/requests");
  await expect(page).toHaveURL(/\/login\?next=%2Frequests/);
});

test("wrong password shows an error", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, "definitely-wrong-1", true);
  await expect(page.getByText("Incorrect email or password.")).toBeVisible();
});

test("technician signs in, sees the console and signs out", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // Home is the person's own work; the dashboards are the next item of the menu (Phase 435).
  await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  await page.getByRole("link", { name: "Dashboards", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Helpdesk Dashboard" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Customise" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin", exact: true })).toBeVisible();
  await page.getByLabel("Account menu").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
});

test("requester lands on the portal and cannot open the console", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await expect(page).toHaveURL(/\/portal/);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/portal/);
});

test("forgot password always shows the same confirmation", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill("nobody@e2e.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();
});

test("pages send a nonce-based Content Security Policy and break none of it", async ({ page }) => {
  const violations: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  const res = await page.goto("/login");
  const csp = res?.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  expect(csp).toContain("frame-ancestors 'none'");
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  // A page with client components, charts and forms.
  for (const path of ["/", "/dashboard", "/requests/new", "/reports", "/admin/form-rules/new"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
  }
  expect(violations).toEqual([]);
});

test("the sign-in page never redirects off the site", async ({ page }) => {
  await page.goto("/login?next=%2F%5Cevil.example");
  await page.getByLabel("Email").fill(E2E_ADMIN_EMAIL);
  await page.getByLabel("Password").fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Home is the person's own work; the dashboards are the next item of the menu (Phase 435).
  await expect(page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening), / })).toBeVisible();
  await page.getByRole("link", { name: "Dashboards", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Helpdesk Dashboard" })).toBeVisible();
  expect(page.url()).not.toContain("evil");
});
