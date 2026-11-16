// Phase 193: Table settings' Refresh frequency, as the reference has it: Never, 3, 5, 10, 15 or 30
// minutes, kept for the person across reloads and apart for each list; the list then reloads itself,
// waiting while rows are ticked, and Never stops it (global setup removes the "E2E " projects). The
// browser's clock is faked so minutes pass at once.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

async function createProject(page: Page, title: string) {
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible({ timeout: 30_000 });
}

/** Someone else adds a project meanwhile, in their own browser (whose clock is real). */
async function elsewhere(browser: Browser, title: string) {
  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await signIn(other, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProject(other, title);
  await ctx.close();
}

async function setRefresh(page: Page, label: string) {
  await openDetails(menu(page, "table-settings"));
  await menu(page, "table-settings").getByLabel("Refresh frequency").selectOption({ label });
  await menu(page, "table-settings").getByRole("button", { name: "Save", exact: true }).click();
}

test("Table settings: the refresh frequency, kept per list, reloads the list by itself", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const run = Date.now().toString(36).slice(-5);
  const [alpha, bravo, charlie, delta] = ["Alpha", "Bravo", "Charlie", "Delta"].map((t) => `E2E P193 ${run} ${t}`);
  // Installed before the first page; time runs as usual until it is moved on.
  await page.clock.install();
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await createProject(page, alpha);
  const list = `/projects?view=all&layout=table&q=${encodeURIComponent(`E2E P193 ${run}`)}`;
  const link = (title: string) => page.getByRole("link", { name: title, exact: true });

  // The reference's choices, Never until one is saved.
  await page.goto(list);
  await expect(link(alpha)).toBeVisible();
  await openDetails(menu(page, "table-settings"));
  const refresh = menu(page, "table-settings").getByLabel("Refresh frequency");
  await expect(refresh.locator("option")).toHaveText(["Never", "3 minutes", "5 minutes", "10 minutes", "15 minutes", "30 minutes"]);
  // Reset first: the shared E2E admin may have one left from an earlier run.
  await setRefresh(page, "Never");
  await expect(menu(page, "table-settings").getByText("Refresh turned off.")).toBeVisible({ timeout: 15_000 });
  await setRefresh(page, "3 minutes");
  await expect(menu(page, "table-settings").getByText("Refreshes every 3 minutes.")).toBeVisible({ timeout: 15_000 });

  // Kept across a reload; another list keeps its own.
  await page.reload();
  await openDetails(menu(page, "table-settings"));
  await expect(menu(page, "table-settings").getByLabel("Refresh frequency")).toHaveValue("3");
  await page.goto("/purchases");
  await openDetails(menu(page, "table-settings"));
  await expect(menu(page, "table-settings").getByLabel("Refresh frequency")).toHaveValue("0");

  // The list reloads itself once the minutes have passed, with nothing else done.
  await page.goto(list);
  await expect(link(alpha)).toBeVisible();
  await elsewhere(browser, bravo);
  await expect(link(bravo)).toHaveCount(0);
  await page.clock.fastForward("03:00");
  await expect(link(bravo)).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(new RegExp(`layout=table`));

  // Ticked rows hold it back, so the selection is not lost; it comes once they are unticked.
  await elsewhere(browser, charlie);
  const alphaRow = page.getByRole("row").filter({ hasText: alpha });
  await alphaRow.getByRole("checkbox").check();
  await page.clock.fastForward("03:00");
  await page.waitForTimeout(3_000);
  await expect(link(charlie)).toHaveCount(0);
  await expect(alphaRow.getByRole("checkbox")).toBeChecked();
  await alphaRow.getByRole("checkbox").uncheck();
  await page.clock.fastForward("00:20");
  await expect(link(charlie)).toBeVisible({ timeout: 15_000 });

  // An open menu holds it back too, so it does not close under the person.
  const echo = `E2E P193 ${run} Echo`;
  await elsewhere(browser, echo);
  await openDetails(menu(page, "columns"));
  await page.clock.fastForward("03:00");
  await page.waitForTimeout(3_000);
  await expect(link(echo)).toHaveCount(0);
  await expect(menu(page, "columns")).toHaveAttribute("open", "");
  await menu(page, "columns").locator(":scope > summary").click();
  await page.clock.fastForward("00:20");
  await expect(link(echo)).toBeVisible({ timeout: 15_000 });

  // A tab in the background waits, and refreshes as soon as it is looked at again.
  const foxtrot = `E2E P193 ${run} Foxtrot`;
  await elsewhere(browser, foxtrot);
  const tab = (state: "hidden" | "visible") =>
    page.evaluate((s) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => s });
      document.dispatchEvent(new Event("visibilitychange"));
    }, state);
  await tab("hidden");
  await page.clock.fastForward("03:00");
  await page.waitForTimeout(3_000);
  await expect(link(foxtrot)).toHaveCount(0);
  await tab("visible");
  await expect(link(foxtrot)).toBeVisible({ timeout: 15_000 });

  // Never stops it.
  await setRefresh(page, "Never");
  await expect(menu(page, "table-settings").getByText("Refresh turned off.")).toBeVisible({ timeout: 15_000 });
  await page.goto(list);
  await expect(link(charlie)).toBeVisible();
  await elsewhere(browser, delta);
  await page.clock.fastForward("30:00");
  await page.waitForTimeout(3_000);
  await expect(link(delta)).toHaveCount(0);
  await page.reload();
  await expect(link(delta)).toBeVisible();
});
