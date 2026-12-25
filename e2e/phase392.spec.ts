// Phase 392: clear messages with the field brought into view, pages that fit a phone, and friendly
// pages for an address that leads nowhere.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

/** What makes the page wider than the window: nothing, or the elements that reach furthest past its edge. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    return [...document.querySelectorAll<HTMLElement>("body *")]
      .map((el) => ({ el, past: Math.round(el.getBoundingClientRect().right - width) }))
      // The innermost ones: an element around them is only as wide as they make it.
      .filter((x) => x.past > 0 && ![...x.el.children].some((c) => c.getBoundingClientRect().right > width + 0.5))
      .sort((a, b) => b.past - a.past)
      .slice(0, 6)
      .map(({ el, past }) => `+${past} <${el.tagName.toLowerCase()}${el.id ? ` id=${el.id}` : ""} class="${el.className}">`);
  });

test("a refused form says what is wrong in plain words and goes to the first field", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.locator("#subject").fill("E2E P392 no requester");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByText("Choose a requester.")).toBeVisible();
  await expect(page.getByText(/Invalid input|expected string/)).toHaveCount(0);
  const requester = page.getByRole("combobox", { name: "Requester" });
  await expect(requester).toBeFocused();
  await expect(requester).toBeInViewport();
  await expect(requester).toHaveAttribute("aria-invalid", "true");
  await expect(requester).toHaveAccessibleDescription(/Choose a requester\./);
  // What was typed is still there.
  await expect(page.locator("#subject")).toHaveValue("E2E P392 no requester");

  // A long form whose empty field is at the top, sent from the bottom.
  await page.goto("/problems/new");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Title", { exact: true })).toBeInViewport();
});

test("an address that leads nowhere shows a friendly page with ways on", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const heading = (p: Page) => p.getByRole("heading", { level: 1, name: "We can't find this page" });
  // Outside every page.
  expect((await page.goto("/no-such-page"))?.status()).toBe(404);
  await expect(heading(page)).toBeVisible();
  await expect(page).toHaveTitle(/Page not found/);
  // A record that is not there keeps the menu.
  expect((await page.goto("/problems/99999999"))?.status()).toBe(404);
  await expect(heading(page)).toBeVisible();
  await expect(page.locator("header").first()).toBeVisible();
  await page.getByRole("link", { name: "Back to home" }).click();
  await expect(page).toHaveURL(/\/$/);

  const portal = await (await browser.newContext()).newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  expect((await portal.goto("/portal/requests/99999999"))?.status()).toBe(404);
  await expect(heading(portal)).toBeVisible();
  await portal.getByRole("link", { name: "Back to home" }).click();
  await expect(portal).toHaveURL(/\/portal$/);
});

test("the main pages fit a phone, and a drop-down opens inside it", async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage();
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  for (const path of ["/", "/dashboard", "/search?q=E2E", "/requests", "/requests/new", "/problems", "/problems/new", "/changes", "/changes/new", "/releases", "/projects", "/projects/gantt", "/assets", "/solutions", "/contracts", "/purchases", "/admin/users"]) {
    await page.goto(path);
    await page.waitForLoadState("load");
    expect.soft(await tooWide(page), `${path} scrolls sideways`).toEqual([]);
  }
  // A record of each kind that has stages or a side panel.
  for (const kind of ["problems", "changes", "releases", "projects", "assets", "requests"]) {
    await page.goto(kind === "requests" ? "/requests?view=all" : `/${kind}`);
    const record = page.locator(`table.sd-cards > tbody a[href^="/${kind}/"]`).first();
    if (!(await record.count())) continue;
    const path = (await record.getAttribute("href"))!;
    await page.goto(path);
    await page.waitForLoadState("load");
    expect.soft(await tooWide(page), `${path} scrolls sideways`).toEqual([]);
  }

  // Every drop-down of a list page, one after another.
  await page.goto("/requests");
  const menus = page.locator("main details:visible");
  const count = await menus.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const menu = menus.nth(i);
    await menu.locator(":scope > summary").click();
    await expect(menu).toHaveAttribute("open", "");
    // It is moved when the browser says it opened, a moment after the attribute is there.
    const outside = () => menu.evaluate((d) =>
      [...d.children]
        .filter((c) => c.tagName !== "SUMMARY" && getComputedStyle(c).position === "absolute")
        .map((c) => c.getBoundingClientRect())
        .filter((r) => r.left < 0 || r.right > document.documentElement.clientWidth + 0.5)
        .map((r) => `${d.querySelector("summary")?.getAttribute("aria-label") ?? d.querySelector("summary")?.textContent}: ${Math.round(r.left)} to ${Math.round(r.right)}`),
    );
    await expect.poll(outside, `drop-down ${i + 1} leaves the window`).toEqual([]);
    await page.keyboard.press("Escape");
    if (await menu.evaluate((d) => (d as HTMLDetailsElement).open)) await menu.locator(":scope > summary").click();
  }

  const portal = await (await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true })).newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  for (const path of ["/portal", "/portal/search?q=E2E", "/portal/assets", "/portal/requests", "/portal/solutions"]) {
    await portal.goto(path);
    await portal.waitForLoadState("load");
    expect.soft(await tooWide(portal), `${path} scrolls sideways`).toEqual([]);
  }
});
