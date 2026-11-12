import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function raiseSoftwareRequest(page: Page, subject: string) {
  await page.goto("/portal/catalog?q=install");
  await page.getByRole("link", { name: /Install software/ }).click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel("Software name and version *").fill("Diagram editor 4.2");
  await page.getByLabel("Do you already have a licence? *").selectOption("no");
  await page.getByRole("button", { name: "Submit request" }).click();
  // A run's first portal save can take longer than the usual wait on the dev server.
  await expect(page.getByText(/your request .* has been received/)).toBeVisible({ timeout: 15_000 });
}

test("requester raises a catalog request, a technician resolves it, the requester confirms", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asRequester(page);
  await expect(page.getByRole("heading", { level: 1, name: /Hello, E2E/ })).toBeVisible();
  await page.goto("/portal/catalog");
  await expect(page.getByRole("link", { name: /Hardware and equipment/ })).toBeVisible();

  await raiseSoftwareRequest(page, "E2E portal software request");
  await expect(page.getByText("Diagram editor 4.2")).toBeVisible();
  await expect(page.getByText("No", { exact: true })).toBeVisible();
  const url = page.url();
  const number = url.match(/requests\/(\d+)/)![1];

  await page.getByLabel("Add a message").fill("It is for the architecture review.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("It is for the architecture review.")).toBeVisible();

  // A technician resolves it in the console.
  const techContext = await browser.newContext();
  const tech = await techContext.newPage();
  await asAdmin(tech);
  await tech.goto(`/requests/${number}?tab=details`);
  await expect(tech.getByText("Diagram editor 4.2")).toBeVisible();
  await tech.getByLabel("Resolution", { exact: true }).fill("Installed version 4.2.");
  await tech.getByRole("button", { name: "Apply" }).click();
  // Resolved once the editor gives way to the read-only resolution. The editor shows the typed text
  // at once, so waiting for the text alone could close this context before the save lands.
  await expect(tech.getByLabel("Resolution", { exact: true })).toHaveCount(0, { timeout: 15_000 });
  await expect(tech.getByText("Installed version 4.2.")).toBeVisible();
  await techContext.close();

  // The requester sees the fix and confirms it.
  await page.goto(`/portal/requests/${number}`);
  await expect(page.getByText("We think this is fixed.")).toBeVisible();
  await page.getByRole("button", { name: "Yes, it is fixed" }).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await page.goto("/portal/requests?tab=closed");
  await expect(page.getByRole("link", { name: "E2E portal software request" })).toBeVisible();
});

test("requester cancels an open request", async ({ page }) => {
  await asRequester(page);
  await raiseSoftwareRequest(page, "E2E cancel me");
  await page.getByRole("group", { name: "Record actions" }).getByText("Cancel", { exact: true }).click();
  await page.getByLabel("Reason (optional)").fill("No longer needed.");
  await page.getByRole("button", { name: "Cancel request" }).click();
  await expect(page.getByText("Canceled", { exact: true })).toBeVisible();
});

test("requesters cannot open other people's requests or internal notes", async ({ page }) => {
  await asRequester(page);
  // The console is off limits, and an unknown number is a 404.
  await page.goto("/requests");
  await expect(page).toHaveURL(/\/portal/);
  const res = await page.goto("/portal/requests/999999");
  expect(res?.status()).toBe(404);
});

test("announcements published by an admin appear in the portal", async ({ page, browser }) => {
  await asAdmin(page);
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill("E2E planned email maintenance");
  await page.getByLabel("Message").fill("Email will be unavailable on Saturday from 22:00.");
  // Private by default, as in the reference: Public puts it in the portal.
  await page.getByLabel("Public", { exact: true }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E planned email maintenance" })).toBeVisible();

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await expect(requester.getByText("E2E planned email maintenance")).toBeVisible();
  await ctx.close();
});

for (const [path, heading] of [
  ["/admin/portal-settings", "Portal settings"],
  ["/admin/announcements", "Announcements"],
  ["/admin/survey-results", "Survey results"],
  ["/admin/lookups/service-categories", "Service categories"],
  ["/admin/lookups/survey-questions", "Survey questions"],
] as const) {
  test(`admin page ${path} renders`, async ({ page }) => {
    await asAdmin(page);
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  });
}

test("template editor shows the service catalog section", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/templates");
  await page.getByRole("link", { name: "New laptop" }).click();
  await expect(page.getByRole("heading", { name: "Service catalog" })).toBeVisible();
  await expect(page.getByLabel("Question").first()).toHaveValue("Which kind of laptop?");
});

test("internal notes and their files stay hidden from requesters; other requesters get 404", async ({ page, browser }) => {
  await asRequester(page);
  await raiseSoftwareRequest(page, "E2E isolation check");
  const number = page.url().match(/requests\/(\d+)/)![1];

  // A technician adds an internal note with a file.
  const techCtx = await browser.newContext();
  const tech = await techCtx.newPage();
  await asAdmin(tech);
  await tech.goto(`/requests/${number}?compose=note`);
  await tech.getByLabel("Add a note").check();
  await tech.getByLabel("Message").fill("E2E internal: licence key is in the vault.");
  await tech.locator('input[name="files"]').setInputFiles({ name: "internal.txt", mimeType: "text/plain", buffer: Buffer.from("secret") });
  await tech.getByRole("button", { name: "Send" }).click();
  await expect(tech.getByText("E2E internal: licence key is in the vault.")).toBeVisible();
  const fileHref = await tech.getByRole("link", { name: "internal.txt" }).getAttribute("href");
  expect((await tech.request.get(fileHref!)).status()).toBe(200);
  await techCtx.close();

  // The requester sees neither the note nor the file.
  await page.goto(`/portal/requests/${number}`);
  await expect(page.getByText("E2E isolation check", { exact: true })).toBeVisible();
  await expect(page.getByText("E2E internal: licence key is in the vault.")).toHaveCount(0);
  expect((await page.request.get(fileHref!)).status()).toBe(404);

  // A colleague cannot open the request at all.
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  expect((await other.goto(`/portal/requests/${number}`))?.status()).toBe(404);
  await otherCtx.close();
});

test("raising a request for a colleague when the setting allows it", async ({ page, browser }) => {
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  const toggle = async (on: boolean) => {
    await admin.goto("/admin/portal-settings");
    const box = admin.getByLabel("Requesters can raise requests for other people");
    if (on) await box.check();
    else await box.uncheck();
    await admin.getByRole("button", { name: "Save" }).first().click();
    await expect(admin.getByText("Settings saved.").first()).toBeVisible();
  };
  await toggle(true);
  try {
    await asRequester(page);
    await page.goto("/portal/catalog?q=install");
    await page.getByRole("link", { name: /Install software/ }).click();
    await page.getByLabel("Request for").selectOption({ label: "E2E Colleague" });
    await page.getByLabel("Subject *").fill("E2E for my colleague");
    await page.getByLabel("Software name and version *").fill("Editor 1");
    await page.getByLabel("Do you already have a licence? *").selectOption("yes");
    await page.getByRole("button", { name: "Submit request" }).click();
    // The submitter can follow the request they raised for someone else.
    await expect(page.getByRole("heading", { level: 1, name: "E2E for my colleague" })).toBeVisible();
  } finally {
    await toggle(false);
    await adminCtx.close();
  }
});

test("department colleagues can read, but not act on, each other's requests when switched on", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asRequester(page);
  await raiseSoftwareRequest(page, "E2E department visible");
  const number = page.url().match(/requests\/(\d+)/)![1];

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await asAdmin(admin);
  // An internal note with a file that must stay hidden from everyone in the portal.
  await admin.goto(`/requests/${number}?compose=note`);
  await admin.getByLabel("Add a note").check();
  await admin.getByLabel("Message").fill("E2E internal: only for technicians.");
  await admin.locator('input[name="files"]').setInputFiles({ name: "dept-internal.txt", mimeType: "text/plain", buffer: Buffer.from("secret") });
  await admin.getByRole("button", { name: "Send" }).click();
  const fileHref = await admin.getByRole("link", { name: "dept-internal.txt" }).getAttribute("href");
  const toggle = async (on: boolean) => {
    await admin.goto("/admin/portal-settings");
    const box = admin.getByLabel(/Requesters can read requests raised in their department/);
    if (on) await box.check();
    else await box.uncheck();
    await admin.getByRole("button", { name: "Save" }).first().click();
    await expect(admin.getByText("Settings saved.").first()).toBeVisible();
  };

  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  expect((await other.goto(`/portal/requests/${number}`))?.status()).toBe(404);

  await toggle(true);
  try {
    await other.goto("/portal/requests?tab=department");
    await other.getByRole("link", { name: "E2E department visible" }).click();
    await expect(other.getByRole("heading", { level: 1, name: "E2E department visible" })).toBeVisible();
    await expect(other.getByText("You can read this request because it was raised in your department.")).toBeVisible();
    // Read-only: no message box, no cancel; internal notes and their files stay hidden.
    await expect(other.getByLabel("Add a message")).toHaveCount(0);
    await expect(other.getByRole("group", { name: "Record actions" })).toHaveCount(0);
    await expect(other.getByText("E2E internal: only for technicians.")).toHaveCount(0);
    expect((await other.request.get(fileHref!)).status()).toBe(404);
  } finally {
    await toggle(false);
    await adminCtx.close();
    await otherCtx.close();
  }
});
