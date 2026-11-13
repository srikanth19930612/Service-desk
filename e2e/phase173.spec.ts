import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

// Phase 173: custom views on the change and release lists (the reference's "New custom view"):
// conditions applied from the address, saved for everyone or privately, edited and deleted.

async function createChange(page: Page, title: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Workflow").selectOption({ label: "Standard change" });
  await page.getByRole("button", { name: "Create change" }).click();
  // The first save after the dev server recompiles can take longer than the usual wait.
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

/** The control is on top where it is drawn (not clipped or covered), so a person can click it. */
async function reachable(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  return control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el === hit || el.contains(hit);
  });
}

test("a custom view filters the change list, is shared, edited and deleted", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const web = `E2E P173 ${run} Web certificates`;
  const mail = `E2E P173 ${run} Mail relay`;
  const name = `E2E P173 ${run} Web or mail`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createChange(page, web);
  await createChange(page, mail);

  // The filter icon next to the title opens the builder; Apply filters through the address.
  await page.goto("/changes");
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await expect(await reachable(form.getByRole("button", { name: "Save", exact: true }))).toBe(true);
  await form.getByLabel("Column 1").selectOption({ label: "Title" });
  await form.getByLabel("Operator 1").selectOption({ label: "contains" });
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(form.getByRole("alert")).toHaveText("Row 1: enter a value.");
  await form.getByLabel("Value 1").fill(`${run} web`);
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=/);
  await expect(page.getByRole("heading", { level: 1, name: "Custom view" })).toBeVisible();
  await expect(page.getByRole("link", { name: web })).toBeVisible();
  await expect(page.getByRole("link", { name: mail })).toHaveCount(0);

  // The builder opens on the conditions shown: add one with OR, a date, then save it for everyone.
  await openDetails(menu(page, "custom-view"));
  await form.getByRole("button", { name: "Add a condition after 1" }).click();
  await form.getByLabel("Column 2").selectOption({ label: "Title" });
  await form.getByLabel("Operator 2").selectOption({ label: "ends with" });
  await form.getByLabel("Value 2").fill(`${run} Mail relay`);
  await form.getByLabel("Match", { exact: true }).selectOption("any");
  await expect(form.getByText("OR", { exact: true })).toBeVisible();
  await form.getByLabel("View name").fill(name);
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/saved=/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  await expect(page.getByRole("link", { name: web })).toBeVisible();
  await expect(page.getByRole("link", { name: mail })).toBeVisible();
  // It stays the view through the List view's layout.
  await page.getByRole("navigation", { name: "Layout" }).getByRole("link", { name: "List view" }).click();
  await expect(page).toHaveURL(/saved=.*layout=table|layout=table.*saved=/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();

  // The view menu lists it under Public views, with Edit and Delete for its owner.
  await openDetails(menu(page, "views"));
  const shared = page.getByRole("navigation", { name: "Public views" });
  await expect(shared.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(shared.getByRole("link", { name: `Edit view ${name}` })).toBeVisible();

  // Another technician sees it, by its owner's name, and cannot change it.
  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/changes");
  await openDetails(menu(tech, "views"));
  const theirs = tech.getByRole("navigation", { name: "Public views" }).getByRole("link", { name: `${name} · E2E Admin` });
  await expect(theirs).toBeVisible();
  await expect(tech.getByRole("link", { name: `Edit view ${name}` })).toHaveCount(0);
  await expect(tech.getByRole("button", { name: `Delete view ${name}` })).toHaveCount(0);
  await theirs.click();
  await expect(tech.getByRole("heading", { level: 1, name })).toBeVisible();
  await ctx.close();

  // Edit: back to one condition plus a date, and private.
  await page.getByRole("navigation", { name: "Public views" }).getByRole("link", { name: `Edit view ${name}` }).click();
  await expect(page).toHaveURL(/edit=1/);
  const edit = page.getByRole("form", { name: "Edit view" });
  await expect(edit.getByLabel("View name")).toHaveValue(name);
  await edit.getByRole("button", { name: "Remove condition 2" }).click();
  await edit.getByLabel("Match", { exact: true }).selectOption("all");
  await edit.getByRole("button", { name: "Add a condition after 1" }).click();
  await edit.getByLabel("Column 2").selectOption({ label: "Created time" });
  await edit.getByLabel("Operator 2").selectOption({ label: "is" });
  await edit.getByLabel("Period 2").selectOption({ label: "Today" });
  await edit.getByLabel("Make this view private").check();
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("link", { name: web })).toBeVisible();
  await expect(page.getByRole("link", { name: mail })).toHaveCount(0);
  await openDetails(menu(page, "views"));
  await expect(page.getByRole("navigation", { name: "My views" }).getByRole("link", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Public views" }).getByRole("link", { name, exact: true })).toHaveCount(0);

  // Delete: the list goes back to its first view.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Delete view ${name}` }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Open changes" })).toBeVisible();
  await openDetails(menu(page, "views"));
  await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
});

test("the release list takes custom views too, and the builder fits a narrow screen", async ({ page }) => {
  test.setTimeout(120_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.setViewportSize({ width: 420, height: 860 });
  await page.goto("/releases?layout=table");
  await openDetails(menu(page, "custom-view"));
  const form = page.getByRole("form", { name: "New custom view" });
  await expect(form.getByLabel("Column 1").locator("option", { hasText: "Release engineer" })).toHaveCount(1);
  await form.getByLabel("Column 1").selectOption({ label: "Title" });
  await form.getByLabel("Operator 1").selectOption({ label: "contains" });
  await form.getByLabel("Value 1").fill(`no such release ${run}`);
  await expect(await reachable(form.getByRole("button", { name: "Apply" }))).toBe(true);
  await form.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/cv=.*layout=table|layout=table.*cv=/);
  // The list table (the column chooser holds a table of its own).
  const list = page.locator("table").filter({ has: page.getByRole("columnheader", { name: "Release ID" }) });
  await expect(list.locator("tbody")).toHaveText("No releases here.");
  // A view the person cannot open says so and shows the list's own view.
  await page.goto("/releases?saved=not-a-view");
  await expect(page.getByRole("status").filter({ hasText: "That view is no longer available" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Open releases" })).toBeVisible();
});
