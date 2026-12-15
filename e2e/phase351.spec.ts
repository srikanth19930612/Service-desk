// Phase 351: a requester follows and unfollows an announcement from the portal home's widget and
// from the announcements list, without opening it.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

test("a requester follows from the home widget and unfollows from the list", async ({ page, browser }) => {
  test.setTimeout(120_000);
  // A title of this run's own: a retry must not find the first attempt's announcement.
  const title = `E2E P351 Lift maintenance ${Date.now()}`;
  await asAdmin(page);
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Message").fill("The east lift is out of service on Saturday.");
  await page.getByLabel("Public", { exact: true }).check();
  // The editor is slow to wake: press Save until the list opens.
  await expect(async () => {
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/admin\/announcements$/, { timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);

  // Home: the widget's row has the button, named after the announcement.
  await requester.goto("/portal");
  const widget = requester.getByRole("region", { name: "Announcements" });
  await expect(widget.getByRole("link", { name: title })).toBeVisible();
  await widget.getByRole("button", { name: `Follow ${title}`, exact: true }).click();
  await expect(widget.getByText("You are following this announcement.")).toBeVisible();
  await expect(widget.getByRole("button", { name: `Following ${title}: stop following` })).toBeVisible();

  // The list shows the same state, and so does the announcement's own page.
  await requester.goto("/portal/announcements");
  const row = requester.getByRole("row").filter({ hasText: title });
  await expect(row.getByRole("button", { name: `Following ${title}: stop following` })).toBeVisible();
  const href = await row.getByRole("link", { name: title }).getAttribute("href");
  await requester.goto(href!);
  await expect(requester.getByRole("button", { name: /^Following/ })).toBeVisible();

  // Unfollow from the list; the question is asked first.
  await requester.goto("/portal/announcements");
  requester.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: `Following ${title}: stop following` }).click();
  await expect(row.getByText("You no longer follow this announcement.")).toBeVisible();
  await expect(row.getByRole("button", { name: `Follow ${title}`, exact: true })).toBeVisible();

  // And the home widget is back to Follow.
  await requester.goto("/portal");
  await expect(widget.getByRole("button", { name: `Follow ${title}`, exact: true })).toBeVisible();
  await ctx.close();
});
