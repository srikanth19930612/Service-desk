// Phases 449 to 452 on the screen: a request whose mail did not arrive says so and where to correct the
// address; a request closes only with its RCA report, which the portal does not show; the feedback mail's
// moment is a setting; and the ready-made access form asks only what an answer makes necessary.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = (mode: string) => execFileSync("node", ["node_modules/tsx/dist/cli.mjs", "e2e/db-tasks.ts", "p448", mode], { encoding: "utf8" });
const shot = async (page: Page, name: string) => {
  if (process.env.P448_SHOTS) await page.screenshot({ path: `${process.env.P448_SHOTS}/${name}.png` });
};
const report = { name: "rca-printer.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%cause\n") };
let made: { number: number; portal: number; bare: number; template: string; person: string };

test.beforeAll(() => {
  made = JSON.parse(/P448 (\{.*\})/.exec(run("make"))![1]);
});
test.afterAll(() => {
  run("off");
});

test("a mail that did not arrive is shown on the request, on the person and in the mailbox", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/requests/${made.number}`);
  const band = page.locator('[data-band="undelivered"]');
  await expect(band).toContainText("Emails do not reach e2e-p448-priya@e2e.test. The email address is wrong or no longer exists.");
  await shot(page, "1-not-delivered");
  await band.getByRole("link", { name: "Correct the address" }).click();
  await expect(page.locator("[data-undelivered]")).toContainText("Emails to this address do not arrive.");
  await shot(page, "2-person");
  await page.goto("/requesters?q=e2e-p448-priya");
  await expect(page.getByText("Emails do not arrive")).toBeVisible();
  await page.goto("/admin/mailbox?tab=returned");
  await expect(page.getByText("e2e-p448-priya@e2e.test: The email address is wrong or no longer exists.").first()).toBeVisible();
  await shot(page, "3-mailbox");
  await page.getByRole("link", { name: "E2E P448 no toner" }).first().click();
  await expect(page.locator("[data-returned]")).toContainText("(5.1.10)");
});

test("a request closes only with its RCA report, and the portal does not show the report", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/closure-rules");
  await page.getByLabel("A request closes only after its RCA report is uploaded").selectOption("ALL");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Closure rules saved.")).toBeVisible();
  await shot(page, "4-closure-rule");

  await page.goto(`/requests/${made.portal}?tab=details`);
  const card = page.locator("[data-rca]");
  await expect(card).toContainText("This request cannot be closed until the report is uploaded.");
  await card.scrollIntoViewIfNeeded();
  await shot(page, "5-details");
  const close = page.locator("details[name='record-actions']").filter({ has: page.locator("summary", { hasText: /^Close$/ }) });
  await close.locator("summary").click();
  await close.getByRole("button", { name: "Close request" }).click();
  await expect(close.getByText("Upload the RCA report before closing.").first()).toBeVisible();
  await shot(page, "6-close-refused");
  await close.getByLabel("RCA report").setInputFiles(report);
  await close.getByRole("button", { name: "Close request" }).click();
  await expect(card.getByRole("link", { name: "rca-printer.pdf" })).toBeVisible();
  await page.goto(`/requests/${made.portal}?tab=details`);
  await expect(card.getByRole("link", { name: "rca-printer.pdf" })).toBeVisible();
  // Closed: there is nothing left to close.
  await expect(close).toHaveCount(0);
  const file = await card.getByRole("link", { name: "rca-printer.pdf" }).getAttribute("href");
  expect((await page.request.get(file!)).status()).toBe(200);

  // Refused for something else: the report is kept once, and the box no longer asks for it.
  await page.goto(`/requests/${made.bare}?tab=details`);
  await close.locator("summary").click();
  await close.getByLabel("RCA report").setInputFiles(report);
  await close.getByRole("button", { name: "Close request" }).click();
  await expect(close.getByText(/Add a resolution/).first()).toBeVisible();
  await expect(close.getByLabel("RCA report")).toHaveCount(0);
  await close.getByRole("button", { name: "Close request" }).click();
  await expect(card.getByRole("link", { name: "rca-printer.pdf" })).toHaveCount(1);
  await page.reload();
  await expect(card.getByRole("link", { name: "rca-printer.pdf" })).toHaveCount(1);

  const ctx = await browser.newContext();
  const portal = await ctx.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/requests/${made.portal}`);
  await expect(portal.getByRole("heading", { level: 1 })).toContainText("E2E P448 printer");
  await expect(portal.getByText("rca-printer.pdf")).toHaveCount(0);
  expect((await portal.request.get(file!)).status()).toBe(404);
  await ctx.close();
});

test("Setup: when the feedback mail goes out", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/portal-settings");
  const when = page.getByLabel("When to send it");
  await expect(when).toHaveValue("CLOSED");
  await expect(when.locator("option")).toHaveText(["When the request is closed", "Already when it is resolved"]);
  await when.scrollIntoViewIfNeeded();
  await shot(page, "7-feedback");
});

test("the access form: made in Setup with one press, and it asks only what an answer needs", async ({ page, browser }) => {
  test.setTimeout(200_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/admin/templates/${made.template}`);
  await page.getByRole("button", { name: "Use the ready-made access form" }).click();
  const first = page.locator("[data-question]").first();
  // The desk's own list, typed one per line with commas and spaces as they come.
  const choices = first.getByLabel("Choices");
  await choices.fill("");
  await choices.pressSequentially("Tally Prime, accounts | Invoices, stock and ledgers\nNot in the list");
  await expect(choices).toHaveValue("Tally Prime, accounts | Invoices, stock and ledgers\nNot in the list");
  // The second question waited on choices that are gone but one: set it again.
  const second = page.locator("[data-question]").nth(1);
  await second.getByLabel("Ask it", { exact: true }).selectOption("");
  await second.getByLabel("Ask it", { exact: true }).selectOption({ index: 1 });
  await second.getByLabel("Not in the list").check();
  await second.getByLabel("Tally Prime, accounts").uncheck();
  await first.scrollIntoViewIfNeeded();
  await shot(page, "8-editor");
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await page.waitForURL(/\/admin\/templates$/);

  const ctx = await browser.newContext();
  const portal = await ctx.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/new/${made.template}`);
  const field = (label: string) => portal.getByLabel(label, { exact: false });
  await expect(field("Name of the application or folder")).toHaveCount(0);
  await expect(field("Level of access")).toHaveCount(0);
  await field("Application or system").selectOption("Tally Prime, accounts");
  await expect(portal.getByText("Invoices, stock and ledgers")).toBeVisible();
  await field("Application or system").selectOption("Not in the list");
  await field("Name of the application or folder").fill("Bank portal");
  await field("What do you need?").selectOption("New access");
  await field("Level of access").selectOption("Read only");
  await expect(portal.getByText("Open and read. You cannot change anything.")).toBeVisible();
  await field("How long do you need it?").selectOption("Until a date");
  await expect(field("Access until")).toBeVisible();
  await field("Application or system").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await shot(portal, "9-portal-form");
  await portal.setViewportSize({ width: 390, height: 844 });
  await field("What do you need?").evaluate((e) => e.scrollIntoView({ block: "start" }));
  await shot(portal, "10-portal-phone");
  await portal.setViewportSize({ width: 1280, height: 720 });
  // A refused form keeps what was filled in, the waiting questions too.
  await portal.getByRole("button", { name: /Submit|Send|Raise|Create/ }).last().click();
  await expect(portal.getByText("Required.").first()).toBeVisible();
  await expect(field("Name of the application or folder")).toHaveValue("Bank portal");
  await field("Access until").fill("2030-01-31");
  await field("Why do you need it?").fill("Month end payments.");
  const subject = portal.getByLabel("Subject", { exact: false });
  if (await subject.count()) await subject.first().fill("E2E P448 access please");
  await portal.getByRole("button", { name: /Submit|Send|Raise|Create/ }).last().click();
  await portal.waitForURL(/\/portal\/requests\/\d+/);
  await expect(portal.getByText("Bank portal").first()).toBeVisible();
  await expect(portal.getByText("Month end payments.").first()).toBeVisible();
  await ctx.close();
});
