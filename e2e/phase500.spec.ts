// Phase 500: a customer's people in the portal. On the customer's page an admin ticks who sees all of
// the company's requests; that person then reads a colleague's request, without the colleague's
// mobile number, and never another customer's. A form and a home page kept for the customer reach
// its people, and leave them again when they are given to the other customer.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn, tick } from "./helpers";

type Side = { customerId: string; customer: string; person: string; number: number; subject: string; mobile: string };
type Made = { ours: Side; other: Side; templateId: string; template: string; pageId: string; page: string };
const run = randomBytes(4).toString("hex");
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/p500-tasks.ts", ...args], { env: process.env, shell: true, encoding: "utf8" });
  const line = out.split("\n").find((l) => l.startsWith("P500 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}
let made: Made;
/** Pictures for the user, only when a folder is named. */
const shots = process.env.P500_SHOTS;

test.beforeAll(() => {
  made = task<Made>("on", run);
});
test.afterAll(() => {
  task("off");
});

test("a customer's person sees the company's requests, form and home page, and nothing of another customer", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const { ours, other } = made;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

  // Before anything is ticked: their own requests only.
  await page.goto("/portal/requests?tab=customer");
  await expect(page.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();
  expect((await page.goto(`/portal/requests/${ours.number}`))?.status()).toBe(404);

  // The customer's page lists its own people, not the other customer's.
  await admin.goto(`/admin/customers/${ours.customerId}`);
  const card = admin.locator("[data-company-viewers]");
  await expect(card).toContainText(ours.person);
  await expect(card).not.toContainText(other.person);
  await tick(card, "Who sees all of the company's requests", E2E_REQUESTER_EMAIL);
  if (shots) await card.screenshot({ path: `${shots}/1-customer-page.png` });
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByText("Saved. 1 of its people sees all of the company's requests.")).toBeVisible({ timeout: 60_000 });
  expect(task<{ scope: string | null }>("state").scope).toBe("customer");

  // The requester: the company's view, with who raised each request, and only this company's.
  await page.goto("/portal/requests");
  await openDetails(page.locator('details[data-menu="views"]'));
  await page.getByRole("navigation", { name: "Request views" }).getByRole("link", { name: "My company's requests" }).click();
  await expect(page).toHaveURL(/tab=customer/);
  await expect(page.getByRole("heading", { level: 1, name: "My company's requests" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: ours.subject })).toContainText(ours.person);
  await expect(page.getByText(other.subject)).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/2-company-requests.png` });

  // A colleague's request opens to read, says why, and keeps the colleague's mobile number to itself.
  expect((await page.goto(`/portal/requests/${ours.number}`))?.status()).toBe(200);
  await expect(page.getByText(/it was raised for your company/)).toBeVisible();
  await expect(page.getByText(ours.mobile)).toHaveCount(0);
  await expect(page.getByText("E2E P500 Mobile")).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/3-colleague-request.png` });
  // The other customer's request is not there, by its address or by search.
  expect((await page.goto(`/portal/requests/${other.number}`))?.status()).toBe(404);
  await page.goto(`/portal/search?q=${encodeURIComponent(`E2E P500 ${run}`)}`);
  await expect(page.getByText(ours.subject).first()).toBeVisible();
  await expect(page.getByText(other.subject)).toHaveCount(0);

  // The form: for everyone, then for the other customer only, then for this one.
  const formLink = page.locator(`a[href="/portal/new/${made.templateId}"]`);
  const offerTo = async (customer: string) => {
    await admin.goto(`/admin/templates/${made.templateId}`);
    await admin.locator('select[name="visCustomers"]').selectOption({ label: customer });
    await admin.getByRole("button", { name: /^Save/ }).first().click();
    await admin.waitForURL((u) => !u.pathname.endsWith(made.templateId) || u.searchParams.has("saved"), { timeout: 60_000 });
  };
  await page.goto("/portal/catalog");
  await expect(formLink.first()).toBeVisible();
  await offerTo(other.customer);
  await page.goto("/portal/catalog");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(formLink).toHaveCount(0);
  expect((await page.goto(`/portal/new/${made.templateId}`))?.status()).toBe(404);
  await offerTo(ours.customer);
  await page.goto("/portal/catalog");
  await expect(formLink.first()).toBeVisible();

  // The home page: shared with nobody at first, then with this customer.
  await admin.goto("/admin/portal-pages");
  const row = admin.locator(`tr[data-page="${made.page}"]`);
  await expect(row).toContainText("No one (nothing chosen)");
  await admin.goto(`/admin/portal-pages/${made.pageId}`);
  await tick(admin, "Customers", ours.customer);
  if (shots) await admin.screenshot({ path: `${shots}/4-home-page-setup.png`, fullPage: true });
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin).toHaveURL(/\/admin\/portal-pages$/, { timeout: 60_000 });
  await expect(row).toContainText(ours.customer);
  await page.goto("/portal");
  await expect(page.locator("[data-home-page]")).toHaveAttribute("data-home-page", made.page);

  // Unticked again, the colleague's request is closed to them.
  await admin.goto(`/admin/customers/${ours.customerId}`);
  await card.getByRole("checkbox", { name: E2E_REQUESTER_EMAIL }).uncheck();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByText("Saved. 0 of its people see all of the company's requests.")).toBeVisible({ timeout: 60_000 });
  expect((await page.goto(`/portal/requests/${ours.number}`))?.status()).toBe(404);
  await adminCtx.close();
});
