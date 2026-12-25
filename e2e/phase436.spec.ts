import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 436: a request slides over the list; the reports library narrows as one types; the sign-in page.
const admin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function pickRequester(page: Page, text: string) {
  await page.getByRole("combobox", { name: "Requester" }).fill(text);
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

async function twoRequests(page: Page) {
  const tag = `P436${Date.now().toString(36)}`;
  for (const n of ["first", "second"]) {
    await page.goto("/requests/new");
    await pickRequester(page, "E2E Requester");
    await page.getByLabel("Subject *").fill(`${tag} ${n}`);
    await page.getByRole("button", { name: "Create request" }).click();
    await expect(page.getByRole("heading", { level: 1, name: `${tag} ${n}` })).toBeVisible();
  }
  return tag;
}

test("a request slides over the list, and the list stays as it was", async ({ page }) => {
  test.setTimeout(120_000);
  await admin(page);
  const tag = await twoRequests(page);
  const list = `/requests?view=all&q=${tag}`;
  await page.goto(list);
  const row = (n: string) => page.getByRole("row").filter({ hasText: `${tag} ${n}` });
  const panel = page.getByRole("dialog");

  // The eye opens it; the newest is first, so the second request has nothing above it.
  await row("second").getByRole("link", { name: /Quick view/ }).click();
  await expect(panel.getByRole("heading", { level: 2, name: `${tag} second` })).toBeVisible();
  await expect(panel.getByTestId("request-preview")).toContainText("E2E Requester");
  await expect(panel).toContainText("1 of 2");
  await expect(panel.getByRole("button", { name: "Previous request" })).toBeDisabled();
  await expect(row("second")).toHaveAttribute("data-peeking", "");
  await expect(page).toHaveURL(new RegExp(`q=${tag}$`));

  // The next one with its button, back with the K key.
  await panel.getByRole("button", { name: "Next request" }).click();
  await expect(panel.getByRole("heading", { level: 2, name: `${tag} first` })).toBeVisible();
  await expect(row("second")).not.toHaveAttribute("data-peeking", "");
  await page.keyboard.press("k");
  await expect(panel.getByRole("heading", { level: 2, name: `${tag} second` })).toBeVisible();

  // Picked up from the panel: the list behind it shows it too, and the button is gone.
  await panel.getByRole("button", { name: "Pick up" }).click();
  await expect(panel.getByRole("button", { name: "Pick up" })).toHaveCount(0);
  await expect(panel.getByTestId("request-preview")).toContainText("E2E Admin");
  await expect(row("second")).toContainText("E2E Admin");

  // Escape closes it and gives the focus back to the row.
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(row("second").getByRole("link", { name: /Quick view/ })).toBeFocused();

  // An empty part of a row opens it too; the subject still opens the request's own page.
  await row("first").getByRole("cell").last().click();
  await expect(panel.getByRole("heading", { level: 2, name: `${tag} first` })).toBeVisible();
  await panel.getByRole("button", { name: "Close" }).click();
  await row("first").getByRole("link", { name: `${tag} first` }).click();
  await expect(page).toHaveURL(/\/requests\/\d+$/);
});

test("going on to the next request while Pick up is saved keeps the panel on one request", async ({ page }) => {
  test.setTimeout(120_000);
  await admin(page);
  const tag = await twoRequests(page);
  await page.goto(`/requests?view=all&q=${tag}`);
  const row = (n: string) => page.getByRole("row").filter({ hasText: `${tag} ${n}` });
  const panel = page.getByRole("dialog");
  await row("second").getByRole("link", { name: /Quick view/ }).click();
  await expect(panel.getByRole("button", { name: "Pick up" })).toBeVisible();
  // The answer to the pick-up is held back until the next request has been asked for.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let first = true;
  await page.route("**/requests?*", async (route) => {
    if (route.request().method() !== "POST" || !first) return route.continue();
    first = false;
    const answer = await route.fetch();
    await held;
    await route.fulfill({ response: answer });
  });
  await panel.getByRole("button", { name: "Pick up" }).click();
  await page.keyboard.press("j");
  await expect(row("first")).toHaveAttribute("data-peeking", "");
  release();
  await expect(row("second")).toContainText("E2E Admin");
  await expect(panel.getByRole("heading", { level: 2, name: `${tag} first` })).toBeVisible();
  const own = await row("first").getByRole("link", { name: `${tag} first` }).getAttribute("href");
  await expect(panel.getByRole("link", { name: "Open full page" })).toHaveAttribute("href", own!);
});

test("the panel fills a phone and never widens the page", async ({ page }) => {
  await admin(page);
  await page.goto("/requests?view=all");
  for (const [width, height] of [[1366, 768], [820, 1180], [375, 812]] as const) {
    await page.setViewportSize({ width, height });
    await page.getByRole("link", { name: /Quick view/ }).first().click();
    const panel = page.getByRole("dialog");
    await expect(panel.getByTestId("request-preview")).toBeVisible();
    expect(await sideways(page), `${width}px`).toBeLessThanOrEqual(0);
    const box = (await panel.boundingBox())!;
    if (width === 375) expect(Math.round(box.width)).toBe(375);
    else expect(box.width).toBeLessThan(width * 0.7);
    await panel.getByRole("button", { name: "Close" }).click();
    await expect(panel).toHaveCount(0);
  }
});

test("the reports library narrows down as one types", async ({ page }) => {
  await admin(page);
  await page.goto("/reports");
  const library = page.getByRole("region", { name: "Report library" });
  const reports = library.getByRole("listitem");
  const all = await reports.count();
  expect(all).toBeGreaterThan(20);
  await library.getByLabel("Find a report").fill("on-hold periods");
  await expect(reports).toHaveCount(1);
  await expect(library.getByRole("status")).toHaveText("1 report found");
  await library.getByLabel("Find a report").fill("no such report");
  await expect(library.getByText("No report matches “no such report”.")).toBeVisible();
  await library.getByLabel("Find a report").fill("");
  await expect(reports).toHaveCount(all);
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test("the sign-in page fits a phone and a laptop", async ({ page }) => {
  for (const width of [375, 820, 1366]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeInViewport();
    expect(await sideways(page), `${width}px`).toBeLessThanOrEqual(0);
  }
});
