import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 218: the reference's favourite views and Search Views in a list's view menu. A star beside a
// view (built-in or custom) adds it to the person's Favourites at the top of the menu; the search
// box hides the views whose name does not hold what is typed.

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("favourite views and the view search in the problem list's view menu", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const name = `E2E P218 ${run} Pending`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/problems");
  await expect(page.getByRole("heading", { level: 1, name: "Open problems" })).toBeVisible({ timeout: 30_000 });
  const views = page.getByRole("navigation", { name: "Problem views" });
  const favourites = page.getByRole("navigation", { name: "Favourite views" });

  // Search Views: only the views holding the words stay.
  await openDetails(menu(page, "views"));
  const search = views.getByRole("searchbox", { name: "Search views" });
  await search.fill("pend");
  await expect(views.getByRole("link", { name: "Pending problems", exact: true })).toBeVisible();
  await expect(views.getByRole("link", { name: "My pending problems", exact: true })).toBeVisible();
  await expect(views.getByRole("link", { name: "Open problems", exact: true })).toBeHidden();
  await expect(views.getByRole("link", { name: "Known errors", exact: true })).toBeHidden();
  await search.fill("");
  await expect(views.getByRole("link", { name: "Known errors", exact: true })).toBeVisible();

  // No favourites yet: the section says so (Phase 219). A star adds Pending problems to it.
  await expect(favourites).toContainText("No favourites yet");
  await views.getByRole("button", { name: "Add Pending problems to favourites" }).click();
  await expect(async () => {
    await openDetails(menu(page, "views"));
    await expect(favourites.getByRole("link", { name: "Pending problems", exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(favourites.getByRole("button", { name: "Remove Pending problems from favourites" })).toHaveAttribute("aria-pressed", "true");
  await favourites.getByRole("link", { name: "Pending problems", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pending problems" })).toBeVisible();

  // A custom view saved as private can be a favourite too, after the built-in one.
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await form.getByLabel("Column 1").selectOption({ label: "Status" });
  await form.getByLabel("Operator 1").selectOption({ label: "is" });
  await form.getByLabel("Values 1").selectOption({ label: "Pending" });
  await form.getByLabel("View name").fill(name);
  await form.getByLabel("Make this view private").check();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/saved=/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await openDetails(menu(page, "views"));
  await page.getByRole("navigation", { name: "My views" }).getByRole("button", { name: `Add ${name} to favourites` }).click();
  await expect(async () => {
    await openDetails(menu(page, "views"));
    await expect(favourites.getByRole("link", { name, exact: true })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(favourites.getByRole("link")).toHaveText(["Pending problems", name]);

  // The search reaches Favourites and custom views as well.
  await views.getByRole("searchbox", { name: "Search views" }).fill(`P218 ${run}`);
  await expect(favourites.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "My views" }).getByRole("link", { name, exact: true })).toBeVisible();
  await expect(favourites.getByRole("link", { name: "Pending problems", exact: true })).toBeHidden();
  await expect(views.getByRole("link", { name: "Open problems", exact: true })).toBeHidden();

  // Favourites are the person's own: another technician has none.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/problems");
  await openDetails(menu(tech, "views"));
  await expect(tech.getByRole("navigation", { name: "Problem views" }).getByRole("button", { name: "Add Pending problems to favourites" })).toBeVisible();
  await expect(tech.getByRole("navigation", { name: "Favourite views" })).toContainText("No favourites yet");
  await ctx.close();

  // Taking both stars off empties Favourites; then the view goes.
  await page.reload();
  await openDetails(menu(page, "views"));
  await favourites.getByRole("button", { name: "Remove Pending problems from favourites" }).click();
  await expect(async () => {
    await openDetails(menu(page, "views"));
    await expect(favourites.getByRole("link", { name: "Pending problems", exact: true })).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await favourites.getByRole("button", { name: `Remove ${name} from favourites` }).click();
  await expect(async () => {
    await openDetails(menu(page, "views"));
    await expect(favourites).toContainText("No favourites yet", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(views.getByRole("button", { name: "Add Pending problems to favourites" })).toHaveAttribute("aria-pressed", "false");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Delete view ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Open problems" })).toBeVisible();
});
