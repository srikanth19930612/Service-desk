import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL, E2E_OTHER_EMAIL } from "./fixtures";
import { openMenuItem, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return Number(page.url().match(/requests\/(\d+)/)![1]);
}

test("a request shared with a colleague shows in their portal, read-only", async ({ page, browser }) => {
  page.on("dialog", (d) => d.accept());
  await asAdmin(page);
  const number = await newRequest(page, "E2E shared with a colleague");
  await openMenuItem(page, "share");
  await page.getByRole("combobox", { name: "Share with" }).fill("E2E Colleague");
  await page.getByRole("option", { name: /E2E Colleague/ }).first().getByRole("button").click();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("Shared.")).toBeVisible();

  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  await other.goto("/portal/requests?tab=shared");
  await other.getByRole("link", { name: "E2E shared with a colleague" }).click();
  await expect(other).toHaveURL(new RegExp(`/portal/requests/${number}$`));
  await expect(other.getByRole("heading", { name: "E2E shared with a colleague" })).toBeVisible();
  await expect(other.getByRole("button", { name: /Send|Reply/ })).toHaveCount(0);
  await ctx.close();
});

test("a technician customises their dashboard and goes back to the standard one", async ({ page }) => {
  page.on("dialog", (d) => d.accept());
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await page.goto("/");
  await page.getByRole("link", { name: "Customise" }).click();
  await page.getByRole("checkbox", { name: /^Requests approaching SLA violation/ }).uncheck();
  await page.getByRole("checkbox", { name: /^Open requests by mode/ }).check();
  await page.getByLabel("Order of Open requests by mode").fill("1");
  await page.getByLabel("Width of Open requests by mode").selectOption("full");
  await page.getByRole("button", { name: "Save dashboard" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { name: "Open requests by mode" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Requests approaching SLA violation", exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "Customise" }).click();
  await page.getByRole("button", { name: "Back to the standard layout" }).click();
  await expect(page.getByRole("heading", { name: "Requests approaching SLA violation", exact: true })).toBeVisible();
});

test("problems and changes have boards, and requests a by-template view", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/problems?view=all");
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "Board" }).click();
  await expect(page.getByRole("group", { name: "Problems by status" }).getByRole("region", { name: /^Open: \d+$/ })).toBeVisible();

  await page.goto("/changes?view=all&layout=board");
  await expect(page.getByRole("group", { name: "Changes by stage" }).getByRole("region", { name: /^Submission: \d+$/ })).toBeVisible();

  await page.goto("/requests?view=all");
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "By template" }).click();
  await expect(page).toHaveURL(/layout=templates/);
  const first = page.getByRole("region").first();
  await expect(first).toBeVisible();
  await first.getByRole("link", { name: /request/ }).first().click();
  await expect(page).toHaveURL(/template=/);
  await expect(page.getByRole("link", { name: "Clear the template filter" })).toBeVisible();
});

test("a report row opens the records behind it", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/reports/lib/open-by-priority");
  const firstRow = page.getByRole("table").getByRole("link").first();
  const label = (await firstRow.textContent())!.trim();
  await firstRow.click();
  await expect(page).toHaveURL(/\/reports\/drill\?c=/);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`Priority: ${label}`) })).toBeVisible();
  await expect(page.getByRole("table").or(page.getByText("Nothing matches.")).first()).toBeVisible();
});
