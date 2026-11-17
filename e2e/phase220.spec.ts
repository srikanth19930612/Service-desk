import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 220: the reference's pin on Favourites shows the favourites as quick links beside the
// list's title, kept per person and per list.

const viewMenu = (page: Page) => page.locator('details[data-menu="views"]');

/** Waits for the list to come back after a menu form, opening the menu again if it closed. */
async function inMenu(page: Page, check: () => Promise<void>) {
  await expect(async () => {
    await openDetails(viewMenu(page));
    await check();
  }).toPass({ timeout: 30_000 });
}

test("pinned favourites show as quick links beside the change list's title", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/changes");
  await expect(page.getByRole("heading", { level: 1, name: "Open changes" })).toBeVisible({ timeout: 30_000 });
  const views = page.getByRole("navigation", { name: "Change views" });
  const favourites = page.getByRole("navigation", { name: "Favourite views" });
  const quick = page.getByRole("navigation", { name: "Quick links" });

  // Two favourites; not pinned, so no quick links.
  await openDetails(viewMenu(page));
  await views.getByRole("button", { name: "Add All changes to favourites" }).click();
  await inMenu(page, () => expect(favourites.getByRole("link")).toHaveText(["All changes"], { timeout: 2_000 }));
  await views.getByRole("button", { name: "Add Open changes to favourites" }).click();
  await inMenu(page, () => expect(favourites.getByRole("link")).toHaveText(["All changes", "Open changes"], { timeout: 2_000 }));
  await expect(quick).toHaveCount(0);

  // Pin: the favourites show beside the title, in their order, the open view marked.
  const pin = favourites.getByRole("button", { name: "Pin favourites as quick links" });
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await pin.click();
  await expect(quick.getByRole("link")).toHaveText(["All changes", "Open changes"], { timeout: 30_000 });
  await expect(quick.getByRole("link", { name: "Open changes" })).toHaveAttribute("aria-current", "page");

  // A quick link opens its view, and the links stay through a reload.
  await quick.getByRole("link", { name: "All changes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "All changes" })).toBeVisible();
  await page.reload();
  await expect(quick.getByRole("link", { name: "All changes" })).toHaveAttribute("aria-current", "page");

  // Pinned on this list only: the problem list has none.
  await page.goto("/problems");
  await expect(page.getByRole("heading", { level: 1, name: "Open problems" })).toBeVisible();
  await expect(quick).toHaveCount(0);

  // Unpin, then the stars come off.
  await page.goto("/changes");
  await openDetails(viewMenu(page));
  await favourites.getByRole("button", { name: "Unpin favourites" }).click();
  await expect(quick).toHaveCount(0, { timeout: 30_000 });
  await inMenu(page, () => expect(favourites.getByRole("button", { name: "Pin favourites as quick links" })).toBeVisible({ timeout: 2_000 }));
  await favourites.getByRole("button", { name: "Remove All changes from favourites" }).click();
  await inMenu(page, () => expect(favourites.getByRole("link")).toHaveText(["Open changes"], { timeout: 2_000 }));
  await favourites.getByRole("button", { name: "Remove Open changes from favourites" }).click();
  await inMenu(page, () => expect(favourites).toContainText("No favourites yet", { timeout: 2_000 }));
});
