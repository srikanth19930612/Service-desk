import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

async function writeSolution(page: Page, title: string, content: string, opts: { isPublic: boolean; button: string }) {
  await page.goto("/solutions/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Solution", { exact: true }).fill(content);
  if (opts.isPublic) await page.getByLabel("Show to requesters in the self-service portal once published").check();
  await page.getByRole("button", { name: opts.button }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
}

test("a technician submits a solution and an approver publishes it", async ({ page, browser }) => {
  await asTech(page);
  await writeSolution(page, "E2E Reconnect the conference room display", "Hold the input button for five seconds, then choose HDMI 2.", {
    isPublic: true,
    button: "Submit for approval",
  });
  await expect(page.getByText("Pending approval", { exact: true })).toBeVisible();
  const url = page.url();

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto("/solutions?view=pending");
  await admin.getByRole("link", { name: "E2E Reconnect the conference room display" }).click();
  await admin.getByRole("button", { name: "Submit review" }).click();
  await expect(admin.getByText("Published", { exact: true })).toBeVisible();
  await ctx.close();

  await page.goto(url);
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
});

test("an author revises a draft, gets it sent back, fixes it and resubmits", async ({ page, browser }) => {
  const title = "E2E Map a network drive";
  await asTech(page);
  await writeSolution(page, title, "Open Explorer.", { isPublic: false, button: "Save draft" });
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  const url = page.url();

  // Pressing Enter in the title saves a draft; it never submits.
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("Title").press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("Solution", { exact: true }).fill("Open Explorer, choose This PC, then Map network drive.");
  await page.getByRole("button", { name: "Save and submit for approval" }).click();
  await expect(page.getByText("Pending approval", { exact: true })).toBeVisible();

  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await admin.goto(url);
  await admin.getByLabel("Decision").selectOption("REJECTED");
  await admin.getByLabel("Review comment").fill("Add the server path to use.");
  await admin.getByRole("button", { name: "Submit review" }).click();
  await expect(admin.getByText("Sent back", { exact: true })).toBeVisible();

  await page.goto(url);
  await expect(page.getByText("Sent back: Add the server path to use.")).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("Solution", { exact: true }).fill("Open Explorer, choose This PC, Map network drive, and enter \\\\files\\shared.");
  await page.getByRole("button", { name: "Save and submit for approval" }).click();
  await expect(page.getByText("Pending approval", { exact: true })).toBeVisible();

  await admin.goto(url);
  await admin.getByRole("button", { name: "Submit review" }).click();
  await expect(admin.getByText("Published", { exact: true })).toBeVisible();
  await ctx.close();

  // Once published, only editors may change it.
  await page.goto(url);
  await expect(page.getByRole("link", { name: "Edit", exact: true })).toHaveCount(0);
  await page.goto(`${url}/edit`);
  await expect(page).toHaveURL(/\/forbidden/);
});

test("internal solutions are linked to a request, never copied into the resolution", async ({ page }) => {
  await asAdmin(page);
  await writeSolution(page, "E2E Internal badge printer reset", "Badge printer service code is in the vault.", { isPublic: false, button: "Publish" });

  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E badge printer broken");
  await page.getByRole("button", { name: "Create request" }).click();
  await page.getByRole("link", { name: "Details" }).click();
  await page.getByLabel("Search solutions").fill("badge printer reset");
  await page.getByRole("button", { name: "Search solutions" }).click();
  const row = page.getByRole("listitem").filter({ hasText: "E2E Internal badge printer reset" });
  await expect(row.getByText("Internal: not shown to the requester")).toBeVisible();
  await row.getByRole("button", { name: "Link only" }).click();
  await expect(page.getByText("used to resolve")).toBeVisible();
  // The resolution is a rich-text editor (Phase 169): its text, not a value.
  await expect(page.getByLabel("Resolution", { exact: true })).not.toHaveText(/vault/);
});

test("search finds published solutions and a technician applies one to a request", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/solutions?view=published&q=paper%20jam");
  await expect(page.getByRole("link", { name: "Clear a paper jam" })).toBeVisible();

  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E printer paper jam again");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E printer paper jam again" })).toBeVisible();

  await page.getByRole("link", { name: "Details" }).click();
  await page.getByRole("button", { name: "Search solutions" }).click();
  await expect(page.getByRole("link", { name: /Clear a paper jam/ })).toBeVisible();
  await page.getByRole("button", { name: "Use this" }).first().click();
  await expect(page.getByText("used to resolve")).toBeVisible();
  await expect(page.getByLabel("Resolution", { exact: true })).toHaveText(/Switch the printer off/);
  await expect(page.getByRole("link", { name: "Save this resolution as a solution" })).toBeVisible();
});

test("requesters read public articles, vote, and never see internal ones", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  await writeSolution(admin, "E2E Internal firewall runbook", "Steps for the network team only.", { isPublic: false, button: "Publish" });
  const internalNumber = admin.url().match(/solutions\/(\d+)/)![1];
  await ctx.close();

  await asRequester(page);
  await page.goto("/portal/solutions?q=paper%20jam");
  await page.getByRole("link", { name: "Clear a paper jam" }).click();
  await expect(page.getByText("Switch the printer off")).toBeVisible();
  await page.getByRole("button", { name: "Yes" }).click();
  await expect(page.getByText("Thanks for the feedback.")).toBeVisible();
  // The answer given stays pressed, also after a reload.
  await page.reload();
  await expect(page.getByRole("button", { name: "Yes" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "No" })).toHaveAttribute("aria-pressed", "false");

  await page.goto("/portal/solutions?q=firewall%20runbook");
  await expect(page.getByRole("link", { name: "E2E Internal firewall runbook" })).toHaveCount(0);
  expect((await page.goto(`/portal/solutions/${internalNumber}`))?.status()).toBe(404);
  // Console solution pages are off limits to requesters too.
  await page.goto(`/solutions/${internalNumber}`);
  await expect(page).toHaveURL(/\/portal/);
});

test("the portal suggests articles while a requester describes a problem", async ({ page }) => {
  await asRequester(page);
  await page.goto("/portal");
  await page.getByRole("link", { name: /^Something not working/ }).click();
  await page.getByLabel("Subject *").fill("My VPN will not connect from home");
  await expect(page.getByText("These articles might solve it:")).toBeVisible();
  await expect(page.getByRole("link", { name: "VPN will not connect" })).toBeVisible();
});

test("portal search covers services and articles", async ({ page }) => {
  await asRequester(page);
  await page.goto("/portal");
  await page.getByLabel("Search the help center").fill("software");
  await page.getByLabel("Search the help center").press("Enter");
  await expect(page.getByRole("link", { name: "Request new software" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Install software" })).toBeVisible();
});

test("solution topics page renders and adds a topic", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/solutions/topics");
  await page.getByLabel("Name").fill("E2E Topic");
  await page.getByRole("button", { name: "Add topic" }).click();
  await expect(page.getByRole("link", { name: /E2E Topic/ })).toBeVisible();
});

test("an edit to a published solution waits for approval while the published text stays live", async ({ page, browser }) => {
  const title = "E2E Reset a desk phone";
  await asAdmin(page);
  await writeSolution(page, title, "Unplug the phone.\nWait ten seconds.\nPlug it back in.", { isPublic: true, button: "Publish" });
  const url = page.url();

  const ctx = await browser.newContext();
  const editor = await ctx.newPage();
  await signIn(editor, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await editor.goto(url);
  await editor.getByRole("link", { name: "Edit", exact: true }).click();
  await expect(editor.getByRole("button", { name: "Save draft" })).toHaveCount(0);
  await editor.getByLabel("Solution", { exact: true }).fill("Unplug the phone.\nWait thirty seconds.\nPlug it back in.");
  await editor.getByRole("button", { name: "Propose changes for approval" }).click();
  await expect(editor.getByRole("heading", { name: "Proposed changes waiting for approval" })).toBeVisible();
  // The published text is unchanged; the comparison shows what would change.
  await expect(editor.getByText("Wait ten seconds.").first()).toBeVisible();
  await expect(editor.getByText("Added:")).toHaveCount(1);
  await expect(editor.getByRole("button", { name: "Submit review" })).toHaveCount(0);
  await ctx.close();

  await page.goto("/solutions?view=pending");
  await page.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Submit review" }).click();
  // The review card goes away once the changes are published.
  await expect(page.getByRole("heading", { name: "Proposed changes waiting for approval" })).toHaveCount(0);
  await expect(page.getByText("Wait thirty seconds.")).toBeVisible();
  await expect(page.getByText("Version 2")).toBeVisible();

  // Compare with version 1 and bring it back as version 3.
  await page.getByRole("link", { name: "Compare" }).click();
  await expect(page.getByRole("heading", { name: "Version 1 compared with the published text" })).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText("The earlier version is published again.")).toBeVisible();
  await expect(page.getByText("Version 3")).toBeVisible();
  await expect(page.getByText("Restored from version 1")).toBeVisible();

  // Sent-back changes keep their reason on the page and their text in the editor.
  const ctx2 = await browser.newContext();
  const editor2 = await ctx2.newPage();
  await signIn(editor2, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await editor2.goto(`${url}/edit`);
  // Filled once the page's scripts have settled: an early fill can be undone by hydration in dev.
  await editor2.waitForLoadState("networkidle");
  const content = editor2.getByLabel("Solution", { exact: true });
  await expect(async () => {
    await content.fill("Hold the hook switch for five seconds.");
    await expect(content).toHaveText("Hold the hook switch for five seconds.", { timeout: 1000 });
  }).toPass();
  await editor2.getByRole("button", { name: "Propose changes for approval" }).click();
  await expect(editor2.getByRole("heading", { name: "Proposed changes waiting for approval" })).toBeVisible();

  await page.goto(url);
  await page.getByLabel("Decision").selectOption("REJECTED");
  await page.getByLabel("Review comment").fill("Say which model this applies to.");
  await page.getByRole("button", { name: "Submit review" }).click();
  await expect(page.getByText("were sent back: Say which model this applies to.")).toBeVisible();

  await editor2.goto(url);
  await expect(editor2.getByText("were sent back: Say which model this applies to.")).toBeVisible();
  await editor2.goto(`${url}/edit`);
  await expect(editor2.getByLabel("Solution", { exact: true })).toHaveText("Hold the hook switch for five seconds.");
  await ctx2.close();
});
