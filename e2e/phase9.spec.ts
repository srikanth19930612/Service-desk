import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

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

test("global search finds records by words and by reference, from the header", async ({ page }) => {
  await asAdmin(page);
  const number = await newRequest(page, "E2E quokka printer smudges");
  await page.goto("/");
  // "/" jumps to the search box (pressed again if the page had not finished loading its scripts).
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(page.getByLabel("Search everything")).toBeFocused({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type("quokka printer");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=quokka/);
  // Phase 405: exactly "Requests" ("Archived requests" is a group of its own).
  await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "E2E quokka printer smudges" }).click();
  await expect(page).toHaveURL(new RegExp(`/requests/${number}$`));

  // A bare number finds the request too.
  await page.goto(`/search?q=${number}`);
  await expect(page.getByRole("link", { name: "E2E quokka printer smudges" })).toBeVisible();
  await page.goto("/search?q=zzzz-nothing-like-this");
  await expect(page.getByText(/Nothing found for/)).toBeVisible();
});

test("the New menu opens with N and lists what the person may create", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/");
  const menu = page.getByRole("menu", { name: "Create new" });
  // "n" opens the menu (pressed again if the page had not finished loading its scripts).
  await expect(async () => {
    await page.keyboard.press("n");
    await expect(menu).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(menu.getByRole("menuitem", { name: "Change" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Technician" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Problem" }).click();
  await expect(page).toHaveURL(/\/problems\/new/);
});

test("the bell shows news for requesters and opens the request", async ({ page, browser }) => {
  await asAdmin(page);
  const number = await newRequest(page, "E2E bell check for the requester");

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await expect(requester.getByRole("link", { name: /Notifications, \d+ unread/ })).toBeVisible();
  await requester.getByRole("link", { name: /Notifications/ }).click();
  await expect(requester.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  await requester.getByRole("button", { name: /E2E bell check for the requester/ }).first().click();
  await expect(requester).toHaveURL(new RegExp(`/portal/requests/${number}$`));
  // Opening it marked it read.
  await requester.goto("/portal/notifications");
  await expect(requester.getByRole("button", { name: /Unread: .*E2E bell check for the requester/ })).toHaveCount(0);
  await ctx.close();
});
