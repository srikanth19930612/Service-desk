import { expect, type Locator, type Page } from "@playwright/test";

/** Submits the login form. Waits until signed in unless `expectFailure` is set. */
export async function signIn(page: Page, email: string, password: string, expectFailure = false) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (!expectFailure) await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** Opens a <details> drop-down unless it is open already (a click on an open one would close it). */
export async function openDetails(details: Locator) {
  if (!(await details.evaluate((d) => (d as HTMLDetailsElement).open))) await details.locator(":scope > summary").click();
}

/** Opens a record's "Actions" menu. */
export async function openActions(page: Page) {
  await openDetails(page.locator('details[data-menu="actions"]'));
}

/** Opens an entry of a record's "Actions" menu that holds a small form: "reminder", "share", "send-back"... */
export async function openMenuItem(page: Page, item: string) {
  await openActions(page);
  await openDetails(page.locator(`details[data-menu="actions"] details[data-item="${item}"]`));
}

/**
 * Picks an option in a select that sends its form as soon as it changes, then waits for the
 * address to show it. A pick made before the page has hydrated sends nothing, so it is repeated.
 */
export async function pickAndWait(page: Page, select: Locator, label: string, url: RegExp) {
  await expect(async () => {
    await select.selectOption({ label });
    await expect(page).toHaveURL(url, { timeout: 3000 });
  }).toPass();
}

/** Fills a new-record form from a template through the header's "Select template" picker. */
export async function pickTemplate(page: Page, name: string) {
  await pickAndWait(page, page.getByLabel("Select template"), name, /template=/);
}

/** Adds a person to a searchable people picker (MultiUserPicker): types, then clicks the match. */
export async function pickPerson(page: Page, label: string, query: string) {
  const box = page.getByRole("combobox", { name: label });
  await box.fill(query);
  await page.getByRole("option").filter({ hasText: query }).first().getByRole("button").click();
}

/** Phase 394: ticks choices of a tick list (CheckList), found by its field's name. */
export async function tick(within: Page | Locator, list: string, ...choices: string[]) {
  const group = within.getByRole("group", { name: list, exact: true });
  for (const c of choices) await group.getByRole("checkbox", { name: c }).check();
}

/**
 * Phase 402: the request pages redraw themselves after a change made elsewhere. For tests of a page
 * drawn BEFORE such a change: keeps `page` as it was drawn, however long the test takes.
 */
export async function holdStill(page: Page) {
  await page.route("**/api/requests/live*", (route) => route.abort());
}

/** Phase 425: searches a list through its magnifier: opens the box when it is folded away, types and presses Enter. */
export async function toolbarSearch(page: Page, label: string, text: string) {
  const box = page.getByRole("searchbox", { name: label });
  if (!(await box.isVisible())) await page.locator(`summary[aria-label="${label}"]`).click();
  await box.fill(text);
  await box.press("Enter");
}