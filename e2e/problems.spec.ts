import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return Number(page.url().match(/requests\/(\d+)/)![1]);
}

test("a problem raised from an incident carries a known-error workaround back to it, never to the portal", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  const requestNumber = await newRequest(page, "E2E VPN drops every hour");

  await page.getByRole("link", { name: "Details" }).click();
  await page.getByRole("link", { name: "Create a problem from this request" }).click();
  await expect(page.getByLabel("Title")).toHaveValue("E2E VPN drops every hour");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E VPN drops every hour" })).toBeVisible();
  const problemUrl = page.url();

  await page.getByRole("navigation", { name: "Sections", exact: true }).getByRole("link", { name: "Associations", exact: true }).click();
  await expect(page.getByRole("cell", { name: "E2E VPN drops every hour" })).toBeVisible();

  // Resolving needs a root cause first.
  await page.goto(`${problemUrl}?tab=solution`);
  await page.getByRole("textbox", { name: "Workaround" }).fill("Reconnect with the backup gateway.");
  await page.getByLabel("This is a known error (root cause found, workaround documented)").check();
  await page.getByLabel("Status").selectOption("RESOLVED");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Record the root cause before resolving or closing." })).toBeVisible();
  await page.getByLabel("Status").selectOption("IN_PROGRESS");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  await page.goto(`/requests/${requestNumber}?tab=details`);
  await expect(page.getByTestId("problem-workaround")).toContainText("Reconnect with the backup gateway.");
  await expect(page.getByText("Known error")).toBeVisible();

  await page.goto(`${problemUrl}?tab=history`);
  await expect(page.getByText("Request linked")).toBeVisible();
  await expect(page.getByText("Workaround:")).toBeVisible();

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await requester.goto(`/portal/requests/${requestNumber}`);
  await expect(requester.getByRole("heading", { level: 1, name: "E2E VPN drops every hour" })).toBeVisible();
  await expect(requester.getByText("Reconnect with the backup gateway.")).toHaveCount(0);
  await expect(requester.getByText("Known error")).toHaveCount(0);
  // The console problem pages are off limits to requesters.
  await requester.goto(problemUrl);
  await expect(requester).toHaveURL(/\/portal/);
  await ctx.close();
});

test("technicians edit their own problems but only view other groups' problems", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto("/problems/new");
  await admin.getByLabel("Title").fill("E2E Group B problem");
  await admin.getByLabel("Group", { exact: true }).selectOption({ label: "E2E Group B" });
  await admin.getByRole("button", { name: "Create problem" }).click();
  await expect(admin.getByRole("heading", { level: 1, name: "E2E Group B problem" })).toBeVisible();
  const otherUrl = admin.url();
  await ctx.close();

  await asTech(page);
  await page.goto("/problems/new");
  await page.getByLabel("Title").fill("E2E Tech's own problem");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Tech's own problem" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toBeVisible();

  // The old Notes address opens Conversations, where notes are added.
  await page.goto(`${page.url()}?tab=notes`);
  // The tab's own Add note (the problem's Actions offer one too since Phase 197).
  await page.locator("#add-note > summary").click();
  await page.getByLabel("Note", { exact: true }).fill("Started looking at the logs.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Started looking at the logs.")).toBeVisible();

  await page.goto(otherUrl);
  await expect(page.getByRole("heading", { level: 1, name: "E2E Group B problem" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
  expect((await page.goto(`${otherUrl}/edit`))?.status()).toBe(404);
});

test("problem lists, admin settings and closure codes render", async ({ page }) => {
  await asAdmin(page);
  for (const path of ["/problems?view=known", "/problems?view=trash", "/admin/itsm-settings", "/admin/lookups/problem-closure-codes"]) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
  }
  await page.goto("/admin/lookups/problem-closure-codes");
  await expect(page.getByText("Root cause fixed")).toBeVisible();
});
