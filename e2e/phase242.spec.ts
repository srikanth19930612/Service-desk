import { expect, test, type Page } from "@playwright/test";
import { E2E_EDITOR_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 242: the request list's view menu in the reference's sections: My groups, Public views (by
// name) and Shared requests, with Trash and Archived requests at the foot. A search hides the
// sections left without a match; the foot stays.

const viewMenu = (page: Page) => page.locator('details[data-menu="views"]');
const menu = (page: Page) => page.getByRole("navigation", { name: "Request views" });
const sectionNames = (page: Page) => page.locator("[data-view-menu] nav[data-view-section]").evaluateAll((navs) => navs.map((n) => n.getAttribute("aria-label")));

test("the request list's views sit in the reference's sections", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await page.goto("/requests");
  await openDetails(viewMenu(page));

  expect((await sectionNames(page)).slice(0, 3)).toEqual(["My groups", "Public views", "Shared requests"]);
  const publicViews = menu(page).getByRole("navigation", { name: "Public views" });
  const names = await publicViews.getByRole("link").allTextContents();
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" })));
  expect(names).toContain("Open requests");
  await expect(menu(page).getByRole("navigation", { name: "Shared requests" }).getByRole("link")).toHaveText(["Pending requests shared with me", "Shared with me"]);
  await expect(publicViews.getByRole("link", { name: "Shared with me", exact: true })).toHaveCount(0);

  // Trash and Archived requests at the foot, after everything else, without stars.
  const foot = page.locator("[data-view-foot]");
  await expect(foot.getByRole("link")).toHaveText(["Trash", "Archived requests"]);
  await expect(publicViews.getByRole("link", { name: "Trash", exact: true })).toHaveCount(0);
  await expect(foot.getByRole("button")).toHaveCount(0);

  // A search leaves only the sections with a match; the foot stays.
  const search = menu(page).getByRole("searchbox", { name: "Search views" });
  await search.fill("shared");
  await expect(menu(page).getByRole("navigation", { name: "Shared requests" })).toBeVisible();
  await expect(menu(page).getByRole("navigation", { name: "Public views" })).toBeHidden();
  await expect(menu(page).getByRole("navigation", { name: "My groups" })).toBeHidden();
  await expect(foot.getByRole("link", { name: "Trash" })).toBeVisible();
  await search.fill("");
  await expect(menu(page).getByRole("navigation", { name: "Public views" })).toBeVisible();
  await expect(menu(page).getByRole("navigation", { name: "My groups" })).toBeVisible();

  // The foot's links open their views.
  await foot.getByRole("link", { name: "Trash" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Trash" })).toBeVisible();
  await openDetails(viewMenu(page));
  await expect(foot.getByRole("link", { name: "Trash" })).toHaveAttribute("aria-current", "page");
  await foot.getByRole("link", { name: "Archived requests" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Archived requests" })).toBeVisible();
});

test("a person in no group has no My groups section", async ({ page }) => {
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await page.goto("/requests");
  await openDetails(viewMenu(page));
  const sections = await sectionNames(page);
  expect(sections).not.toContain("My groups");
  expect(sections.slice(0, 2)).toEqual(["Public views", "Shared requests"]);
});
