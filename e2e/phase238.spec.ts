import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, openDetails, signIn } from "./helpers";

// Phase 238: the reference's Time Filter on the request list: its choices, on each request's last
// activity, kept for the person on every view until they change it; a range in the address wins
// for that page; the trash is never filtered.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

const menu = (page: Page) => page.locator('details[data-menu="range"]');
const summary = (page: Page) => page.locator('details[data-menu="range"] > summary');

/** Chooses a Time Filter from the menu and waits for the list to show it. */
async function choose(page: Page, name: string) {
  await openDetails(menu(page));
  await menu(page).getByRole("button", { name, exact: true }).click();
  await expect(summary(page)).toHaveAttribute("aria-label", `Time filter: ${name}`, { timeout: 15_000 });
}

// The choice is the E2E admin's own: put it back to All whatever happened, for the specs after this one.
test.afterEach(async ({ page }) => {
  await page.goto("/requests?view=all").catch(() => undefined);
  if (await menu(page).count()) await choose(page, "All").catch(() => undefined);
});

test("the request list's Time Filter is kept for the person on every view", async ({ page }) => {
  test.setTimeout(240_000);
  const subject = `E2E P238 ${Date.now().toString(36).slice(-5)} Fresh`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  const row = page.getByRole("link", { name: subject });

  // All at first: the icon alone, and the reference's choices in its order.
  await page.goto("/requests?view=all");
  await expect(summary(page)).toHaveAttribute("aria-label", "Time filter: All");
  await expect(summary(page)).toHaveText("");
  await openDetails(menu(page));
  await expect(menu(page).locator('button[name="range"]')).toHaveText(["Last 30 days", "Last 24 hours", "This week", "Last week", "Last 90 days", "This month", "This quarter", "This year", "Last quarter", "Last year", "All"]);

  // A choice is kept: on the address without a range, after a reload and on another view.
  await choose(page, "Last 90 days");
  await expect(summary(page)).toHaveText("Last 90 days");
  expect(new URL(page.url()).searchParams.get("range")).toBeNull();
  await expect(row).toBeVisible();
  await page.reload();
  await expect(summary(page)).toHaveText("Last 90 days");
  await page.goto("/requests?view=open");
  await expect(summary(page)).toHaveText("Last 90 days");
  await expect(row).toBeVisible();

  // A range in the address wins for that page only (an older link, a saved view).
  await page.goto("/requests?view=all&range=last_year");
  await expect(summary(page)).toHaveText("Last year");
  await expect(row).toHaveCount(0);
  await page.goto("/requests?view=all");
  await expect(summary(page)).toHaveText("Last 90 days");

  // A period that leaves the new request out hides it on every view.
  await choose(page, "Last quarter");
  await expect(row).toHaveCount(0);
  await page.goto("/requests?view=open");
  await expect(row).toHaveCount(0);

  // The trash has no Time Filter and keeps everything.
  await page.goto(url);
  await openActions(page);
  page.once("dialog", (d) => d.accept());
  await page.locator('details[data-menu="actions"]').getByRole("button", { name: "Delete" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith(new URL(url).pathname), { timeout: 15_000 });
  await page.goto("/requests?view=trash");
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByText(subject).first()).toBeVisible();
});
