// Phase 45: solution configuration and solution comments.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
/** A comment as shown (not the text in its hidden Edit form). */
const said = (page: Page, text: string) => page.getByRole("paragraph").filter({ hasText: text });

async function setPrefix(page: Page, prefix: string) {
  await page.goto("/admin/solution-settings");
  await page.getByLabel("Solution ID prefix").fill(prefix);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Settings saved/)).toBeVisible();
}

test("the solution ID prefix set in Setup is used for every solution", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/solution-settings");
  await expect(page.getByLabel("Do not show the Solutions module to requesters")).not.toBeChecked();
  try {
    await setPrefix(page, "KB-");
    await page.goto("/solutions?view=all");
    await expect(page.getByText(/^KB-\d+$/).first()).toBeVisible();
    // A wrong prefix is refused.
    await page.goto("/admin/solution-settings");
    await page.getByLabel("Solution ID prefix").fill("K B");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Letters and digits/)).toBeVisible();
  } finally {
    await setPrefix(page, "SOL-");
  }
});

test("a solution's comments: shown ones reach the portal, a requester's stays with the desk", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await page.goto("/solutions/new");
  await page.getByLabel("Title").fill("E2E P45 Fix the Wi-Fi certificate prompt");
  await page.getByLabel("Solution", { exact: true }).fill("Accept the certificate named Corp-Radius once.");
  await page.getByLabel("Show to requesters in the self-service portal once published").check();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P45 Fix the Wi-Fi certificate prompt" })).toBeVisible();
  const path = new URL(page.url()).pathname;

  // Comments is the first tab, as in the reference.
  await expect(page.getByRole("link", { name: "Comments", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("textbox", { name: "Comment" }).fill("The prompt comes back after a password change.");
  await page.getByRole("checkbox", { name: "Show this comment to requesters" }).first().check();
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText("Comment added.")).toBeVisible();

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await requester.goto(`/portal${path}`);
  await expect(said(requester, "The prompt comes back after a password change.")).toBeVisible();
  await requester.getByRole("textbox", { name: "Comment" }).fill("Does this work on phones too?");
  await requester.getByRole("button", { name: "Add comment" }).click();
  await expect(said(requester, "Does this work on phones too?")).toBeVisible();
  await ctx.close();

  // The requester's comment is private to the desk until shown.
  await page.goto(`${path}?tab=comments&view=private`);
  await expect(said(page, "Does this work on phones too?")).toBeVisible();
  await expect(said(page, "The prompt comes back after a password change.")).toHaveCount(0);
  await page.goto(`${path}?tab=history`);
  await expect(page.getByText("Solution created")).toBeVisible();
  await page.goto("/solutions?view=all&q=Wi-Fi%20certificate");
  // The row's details line (it may be cut off on narrow screens) counts the comments.
  await expect(page.getByRole("row").filter({ hasText: "E2E P45 Fix the Wi-Fi certificate prompt" }).getByText("Comments :")).toBeAttached();
});
