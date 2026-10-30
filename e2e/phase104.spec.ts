// Phase 104: a person's own date and time format (My account). Their pages follow it while
// someone else's pages keep the organisation's format; put back afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const ISO = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const STANDARD = /^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{1,2}:\d{2} [ap]m$/;

async function choose(page: Page, label: string | RegExp) {
  await page.goto("/account");
  const select = page.getByLabel("My date and time format");
  const value = await select.locator("option").filter({ hasText: label }).first().getAttribute("value");
  await select.selectOption(value ?? "");
  await page.getByRole("button", { name: "Save format" }).click();
  await expect(page.getByText("Date and time format saved.")).toBeVisible();
}

test("a person's own date and time format applies to their pages only", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  try {
    await choose(page, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    await expect(page.getByLabel("My date and time format").locator("option:checked")).toHaveText(ISO);
    await page.goto("/requests");
    await expect(page.getByRole("cell", { name: ISO }).first()).toBeVisible();

    // The requester has not picked one: the organisation's format.
    const context = await browser.newContext();
    const portal = await context.newPage();
    await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await portal.goto("/portal/requests");
    await portal.getByRole("link", { name: "E2E needs approval" }).first().click();
    const raised = portal.locator("aside").getByText("Raised on").locator("xpath=../div");
    await expect(raised).toHaveText(STANDARD);
    await context.close();
  } finally {
    await choose(page, /^Organisation's format/);
  }
  await page.goto("/requests");
  await expect(page.getByRole("cell", { name: STANDARD }).first()).toBeVisible();
});
