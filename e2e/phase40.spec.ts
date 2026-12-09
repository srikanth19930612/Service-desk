// Phase 40: unread requests in bold for their technician, and long numbers that match nothing.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

test("long numbers in console addresses, searches and pages match nothing instead of failing", async ({ page }) => {
  // Fourteen pages, some opened for the first time.
  test.setTimeout(180_000);
  await asAdmin(page);
  for (const path of ["/requests/12345678901", "/problems/12345678901", "/changes/12345678901", "/releases/12345678901", "/solutions/12345678901", "/print/requests/12345678901"]) {
    expect((await page.goto(path))?.status(), path).toBe(404);
  }
  for (const path of ["/requests?q=INC-12345678901", "/problems?q=12345678901", "/changes?q=CH-12345678901", "/releases?q=12345678901", "/requests?page=1e20", "/changes?page=1e20", "/assets?page=99999999999", "/admin/audit-log?page=1e20"]) {
    expect((await page.goto(path))?.status(), path).toBe(200);
  }
});

test("a request assigned to a technician is bold in their list until they open it", async ({ page, browser }) => {
  // Two sign-ins and seven page loads: on the dev server each takes 3 to 5 s.
  test.setTimeout(90_000);
  // A subject of its own, so a retry or a repeat in the same run (global setup clears
  // "E2E " requests only once per run) does not find the earlier attempt's request too.
  const subject = `E2E P40 Badge reader offline ${Date.now().toString(36)}`;
  const mine = `/requests?view=mine&q=${encodeURIComponent(subject)}`;

  await asAdmin(page);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel("Technician", { exact: true }).selectOption({ label: "E2E Tech" });
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 15_000 });

  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asTech(tech);
  await tech.goto(mine);
  const link = tech.getByRole("link", { name: subject, exact: true });
  await expect(link).toHaveClass(/font-semibold/);
  await expect(tech.getByRole("row").filter({ has: link }).getByText("Unread:")).toHaveCount(1);
  await link.click();
  await expect(tech.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 15_000 });
  await tech.goto(mine);
  await expect(link).toHaveClass(/font-normal/);
  await expect(tech.getByRole("row").filter({ has: link }).getByText("Unread:")).toHaveCount(0);
  await ctx.close();
});
