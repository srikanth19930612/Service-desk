import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, signIn } from "./helpers";

// Phase 402: the request list and an open request redraw themselves within about ten seconds of a
// change made elsewhere, with no reload. Global setup removes "E2E " requests.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

test("the request list shows a new request by itself", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const tag = `P402L${Date.now().toString(36).slice(-5)}`;
  await page.goto(`/requests?q=${tag}`);
  const subject = `E2E ${tag} printer on floor 3`;
  await expect(page.getByRole("link", { name: subject })).toHaveCount(0);

  const other = await page.context().newPage();
  await newRequest(other, subject);
  await other.close();

  // No reload here: the list asks every ten seconds.
  await expect(page.getByRole("link", { name: subject })).toBeVisible({ timeout: 30_000 });
});

test("an open request shows what someone else saved, by itself", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = `${await newRequest(page, `E2E P402R${Date.now().toString(36).slice(-5)} scanner`)}?tab=details`;
  await page.goto(url);
  const resolution = page.getByLabel("Resolution", { exact: true });
  await expect(resolution).toBeVisible();

  const other = await page.context().newPage();
  await other.goto(url);
  await other.getByLabel("Resolution", { exact: true }).fill("Reseated the scanner cable.");
  const status = other.getByLabel("Request status", { exact: true });
  await status.selectOption({ label: (await status.locator("option", { hasText: "(as now)" }).textContent())! });
  await other.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(other.getByText("Resolution saved.")).toBeVisible({ timeout: 15_000 });
  await other.close();

  // This page was not touched: it redraws with the new resolution.
  await expect(resolution).toContainText("Reseated the scanner cable.", { timeout: 30_000 });
});

test("a change not saved here holds the page, which says that the request changed", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, `E2E P402H${Date.now().toString(36).slice(-5)} projector`);
  const priority = (p: Page) => p.locator('select[aria-label="Priority"]');
  await page.goto(url);
  // Chosen here and not saved; then the focus leaves the field, as when reading on.
  await priority(page).selectOption({ label: "Low" });
  await priority(page).evaluate((el: HTMLElement) => el.blur());

  const other = await page.context().newPage();
  await other.goto(url);
  await priority(other).selectOption({ label: "High" });
  await other.getByRole("button", { name: "Update", exact: true }).click();
  await expect(other.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await other.close();

  // The page says so, and the choice stays.
  const notice = page.getByText("This request changed after you opened it.");
  await expect(notice).toBeVisible({ timeout: 30_000 });
  await expect(priority(page).locator("option:checked")).toHaveText("Low");

  // Saving still asks before replacing the other change.
  await page.getByRole("button", { name: "Update", exact: true }).click();
  const refusal = page.getByRole("region", { name: "Changed since you opened this page" });
  await expect(refusal).toContainText("High", { timeout: 15_000 });
  await refusal.getByLabel("Save anyway, replacing those changes with the values here").check();
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(notice).toHaveCount(0);
  await expect(priority(page).locator("option:checked")).toHaveText("Low");
});

test("a choice made while the page was still loading holds it too", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, `E2E P402E${Date.now().toString(36).slice(-5)} badge printer`);
  const priority = (p: Page) => p.locator('select[aria-label="Priority"]');

  // The page's scripts come three seconds late, and the choice is made before them.
  const late = await page.context().newPage();
  await late.route("**/_next/static/**/*.js*", async (route) => {
    await new Promise((done) => setTimeout(done, 3_000));
    await route.continue();
  });
  await late.goto(url, { waitUntil: "commit" });
  await priority(late).selectOption({ label: "Low" });
  await priority(late).evaluate((el: HTMLElement) => el.blur());
  // Its first question to the server: the scripts run now.
  await late.waitForResponse(/\/api\/requests\/live/, { timeout: 60_000 });

  await page.goto(url);
  await holdStill(page);
  await expect(async () => {
    await priority(page).selectOption({ label: "High" });
    await page.getByRole("button", { name: "Update", exact: true }).click();
    await expect(page.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 40_000 });

  await late.bringToFront();
  await expect(late.getByText("This request changed after you opened it.")).toBeVisible({ timeout: 30_000 });
  await expect(priority(late).locator("option:checked")).toHaveText("Low");
});

test("a list that was searched goes on updating", async ({ page }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const tag = `P402S${Date.now().toString(36).slice(-5)}`;
  await page.goto("/requests");
  const box = page.getByRole("searchbox", { name: "Search requests" });
  if (!(await box.isVisible())) await page.getByLabel("Search requests").first().click();
  await box.fill(tag);
  await box.press("Enter");
  await expect(page).toHaveURL(new RegExp(`q=${tag}`), { timeout: 15_000 });
  await box.evaluate((el: HTMLElement) => el.blur());

  const other = await page.context().newPage();
  const subject = `E2E ${tag} label printer`;
  await newRequest(other, subject);
  await other.close();
  await expect(page.getByRole("link", { name: subject })).toBeVisible({ timeout: 30_000 });
});
