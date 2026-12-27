// Phase 508: how pages look at the sizes people use. No page wider than a phone, one menu at a time
// on an upright tablet, a change's details inside their card on a laptop, room for a task's name in
// its table, the chat button beside a form's Cancel and not on it. And a status changed in Properties
// without Update: the button is in sight, and leaving asks first.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `P508-${randomBytes(12).toString("hex")}`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p508-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
const said = (out: string) => JSON.parse(out.split("\n").find((l) => l.startsWith("P508 "))!.slice(5));
let made: { email: string; request: number; requestId: string; change: number; order: string; draft: string };

test.beforeAll(() => {
  made = said(task("on", run));
});
test.afterAll(() => {
  task("off");
});

/** What makes the page wider than the screen: how far, and the elements that stick out. */
const tooWide = (page: Page) =>
  page.evaluate(() => {
    const room = document.documentElement.clientWidth;
    const over = document.documentElement.scrollWidth - room;
    if (over <= 0) return [];
    const inScroller = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return true;
      return false;
    };
    const out = [...document.body.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > room + 1 && !inScroller(el));
    return [`${over}px`, ...out.slice(-4).map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").slice(0, 60)}`)];
  });

test("no page is wider than a phone", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, made.email, password);
  const wide: Record<string, string[]> = {};
  for (const path of ["/admin/checklist-items", "/admin/closure-rules", "/admin/instance", "/admin/users/import", "/admin/work-templates", `/purchases/${made.order}`, `/purchases/${made.draft}/edit`, "/purchases/new", "/notifications", `/changes/${made.change}`, `/requests/${made.request}?tab=tasks`]) {
    expect((await page.goto(path))!.status(), path).toBe(200);
    const found = await tooWide(page);
    if (found.length) wide[path] = found;
  }
  expect(wide).toEqual({});
});

test("an upright tablet shows one menu, and the page has the room", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 768, height: 1024 });
  await signIn(page, made.email, password);
  for (const [path, menu] of [["/assets", "Asset types"], ["/cmdb", ""], ["/solutions", ""], ["/admin/instance", "Setup"]] as const) {
    await page.goto(path);
    expect([path, await tooWide(page)]).toEqual([path, []]);
    // The second menu is a line that opens, over the page and not beside it.
    const fold = page.locator("main nav > details").first();
    await expect(fold).toBeVisible();
    await fold.locator(":scope > summary").click();
    await expect(fold.getByRole("link").first()).toBeVisible();
    if (menu) await expect(page.getByRole("navigation", { name: menu })).toBeVisible();
    const box = (await fold.boundingBox())!;
    expect([path, box.width > 400]).toEqual([path, true]);
  }
});

test("on a laptop a change's details stay in their card and a task's name has room", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, made.email, password);
  await page.goto(`/changes/${made.change}`);
  const cut = await page.locator("main").evaluate((main) =>
    [...main.querySelectorAll("[data-empty], .grid > div")]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX === "visible" && el.textContent!.length < 200)
      .map((el) => el.textContent),
  );
  expect(cut).toEqual([]);
  for (const path of [`/requests/${made.request}?tab=tasks`, `/changes/${made.change}?tab=tasks`]) {
    await page.goto(path);
    const cell = page.locator("tbody tr").filter({ has: page.getByRole("button", { name: "Complete" }) }).locator("td").first();
    expect((await cell.boundingBox())!.width).toBeGreaterThan(170);
    // Its buttons are all in sight, without scrolling the table sideways.
    const table = page.locator("table").filter({ has: page.getByRole("button", { name: "Complete" }) });
    expect([path, await table.evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth <= 1)]).toEqual([path, true]);
  }
});

test("the chat button stands at a phone page's end, off the form's buttons", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal/catalog");
  const form = await page.locator('a[href^="/portal/new/"]').first().getAttribute("href");
  await page.goto(form!);
  await expect(page.getByRole("link", { name: "Cancel" }).or(page.getByRole("button", { name: "Cancel" })).first()).toBeAttached();
  const chat = page.getByRole("link", { name: "Chat with us" });
  await expect(chat).toHaveCSS("position", "static");
  await chat.scrollIntoViewIfNeeded();
  await expect(chat).toBeInViewport();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(chat).toHaveCSS("position", "fixed");
});

test("a status changed in Properties shows Update and asks before the page is left", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, made.email, password);
  await page.goto(`/requests/${made.request}`);
  const status = page.locator('aside select[name="statusId"]');
  const was = await status.evaluate((s: HTMLSelectElement) => s.selectedOptions[0].text);
  const options = await status.locator("option").allTextContents();
  const other = options.find((o) => /progress|hold/i.test(o) && o !== was)!;
  const update = page.locator("aside").getByRole("button", { name: "Update" });
  await expect(async () => {
    await status.selectOption({ label: other });
    await expect(update).toBeInViewport({ timeout: 2000 });
  }).toPass();

  // Another tab of the same request keeps the change and asks nothing.
  let asked = 0;
  let answer = false;
  page.on("dialog", (d) => {
    asked += 1;
    expect(d.message()).toContain("not saved yet");
    void (answer ? d.accept() : d.dismiss());
  });
  await page.getByRole("link", { name: "History" }).first().click();
  await expect(page).toHaveURL(/tab=history/);
  expect([asked, await status.evaluate((s: HTMLSelectElement) => s.selectedOptions[0].text)]).toEqual([0, other]);

  // Another page asks: Cancel stays, OK leaves.
  const away = page.getByRole("link", { name: "Dashboards" }).first();
  await away.click();
  await expect.poll(() => asked).toBe(1);
  await expect(page).toHaveURL(new RegExp(`/requests/${made.request}`));
  answer = true;
  await away.click();
  await expect(page).not.toHaveURL(new RegExp(`/requests/${made.request}`));
  expect(asked).toBe(2);
  expect(said(task("status", made.requestId))).toBe(was);

  // Saved: no question.
  await page.goto(`/requests/${made.request}`);
  await expect(async () => {
    await status.selectOption({ label: other });
    await expect(update).toBeInViewport({ timeout: 2000 });
  }).toPass();
  await update.click();
  await expect.poll(() => said(task("status", made.requestId))).toBe(other);
  await expect(update).toBeHidden();
  await away.click();
  await expect(page).not.toHaveURL(new RegExp(`/requests/${made.request}`));
  expect(asked).toBe(2);
});