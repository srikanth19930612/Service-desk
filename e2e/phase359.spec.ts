// Phase 359: the Accessibility options in My account. Each person switches them on for themself
// and every page they open carries them: underlined links, a stronger focus ring, more contrast,
// reduced motion, a reading mask, and (technicians) how long self-closing messages stay.
// The two fixture people are put back to "all off" when the file ends, pass or fail.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const shot = async (page: Page, name: string) => {
  if (process.env.P359_SHOTS) await page.screenshot({ path: `${process.env.P359_SHOTS}/p359-${name}.png` });
};

const SWITCHES = ["Underline links", "Stronger focus ring", "More contrast", "Reduce motion", "Reading mask"] as const;
type Switch = (typeof SWITCHES)[number];
const ATTRIBUTES = ["data-links", "data-focus", "data-contrast", "data-motion", "data-messages"];

/** Ticks exactly these options in My account (and picks a message duration, where offered) and saves. */
async function setOptions(page: Page, on: Switch[], messages?: "standard" | "long" | "stay") {
  await page.goto("/account");
  for (const name of SWITCHES) await page.getByRole("checkbox", { name, exact: true }).setChecked(on.includes(name));
  if (messages) await page.getByLabel("Message duration").selectOption(messages);
  await page.getByRole("button", { name: "Save accessibility options" }).click();
  await expect(page.getByText("Accessibility options saved.")).toBeVisible();
}

/** Everything off again for one fixture person, in a browser of its own. */
async function reset(browser: Browser, email: string, password: string, technician: boolean) {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, email, password);
    await setOptions(page, [], technician ? "standard" : undefined);
  } finally {
    await context.close();
  }
}

test.afterAll(async ({ browser }) => {
  await reset(browser, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!, false);
  await reset(browser, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!, true);
});

type ColourOf = "backgroundColor" | "color" | "borderTopColor";

/** Relative luminance of one computed colour of an element (the browser resolves oklch). */
async function luminance(page: Page, selector: string, prop: ColourOf) {
  return page.evaluate(
    ([sel, p]) => {
      const el = document.querySelector(sel) as HTMLElement;
      const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      canvas.fillStyle = getComputedStyle(el)[p as "color"];
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
      const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    },
    [selector, prop],
  );
}
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

const HINT = "#access-underlineLinks-hint";
const FIELD = "#delegation-from";
const SAVE = `form:has(${HINT}) button[type="submit"]`;

/** The contrast of what My account draws: body text, small grey text, a field's border, a primary button. */
async function contrasts(page: Page) {
  const lum = (selector: string, prop: ColourOf) => luminance(page, selector, prop);
  const pageBg = await lum("body", "backgroundColor");
  return {
    text: ratio(await lum("body", "color"), pageBg),
    hint: ratio(await lum(HINT, "color"), pageBg),
    border: ratio(await lum(FIELD, "borderTopColor"), await lum(FIELD, "backgroundColor")),
    button: ratio(await lum(SAVE, "color"), await lum(SAVE, "backgroundColor")),
  };
}

/** A request's title in the portal's list: a link in text. */
const ROW_LINK = "a.text-sd-title[href^='/portal/requests/']";
const decoration = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).textDecorationLine);

test("a requester switches accessibility options on, and every page carries them", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

  // Nothing chosen: the page carries no accessibility attribute, and looks as it always did.
  await setOptions(page, []);
  const html = page.locator("html");
  for (const a of ATTRIBUTES) await expect(html).not.toHaveAttribute(a, /.*/);
  // No requester page has a self-closing message, so a requester is not asked how long they stay.
  await expect(page.getByLabel("Message duration")).toHaveCount(0);
  const before = await contrasts(page);
  expect(before.border, "a standard field border is faint").toBeLessThan(3);
  await page.goto("/portal/requests");
  expect(await decoration(page, ROW_LINK)).toBe("none");

  // Four options on. Saving redraws this very page with them.
  await setOptions(page, ["Underline links", "Stronger focus ring", "More contrast", "Reduce motion"]);
  await expect(html).toHaveAttribute("data-links", "underline");
  await expect(html).toHaveAttribute("data-focus", "strong");
  await expect(html).toHaveAttribute("data-contrast", "more");
  await expect(html).toHaveAttribute("data-motion", "reduce");
  await expect(html).not.toHaveAttribute("data-messages", /.*/);
  await shot(page, "account");

  // More contrast, in light: text and controls reach WCAG AA (4.5:1 text, 3:1 field borders).
  const check = async (label: string) => {
    const c = await contrasts(page);
    expect(c.text, `${label}: body text`).toBeGreaterThanOrEqual(7);
    expect(c.hint, `${label}: small grey text`).toBeGreaterThanOrEqual(4.5);
    expect(c.border, `${label}: field border`).toBeGreaterThanOrEqual(3);
    expect(c.button, `${label}: primary button label`).toBeGreaterThanOrEqual(4.5);
    return c;
  };
  const light = await check("light");
  expect(light.hint).toBeGreaterThan(before.hint);
  expect(light.border).toBeGreaterThan(before.border);
  // The same in dark, and in "follow my device" on a device set to dark. The theme itself is
  // Phase 16's; here only the attribute it puts on the page is switched.
  const theme = await html.getAttribute("data-theme");
  await html.evaluate((el) => el.setAttribute("data-theme", "dark"));
  expect(await luminance(page, "body", "backgroundColor")).toBeLessThan(0.05);
  await check("dark");
  await shot(page, "account-dark");
  await page.emulateMedia({ colorScheme: "dark" });
  await html.evaluate((el) => el.setAttribute("data-theme", "system"));
  expect(await luminance(page, "body", "backgroundColor")).toBeLessThan(0.05);
  await check("device dark");
  await page.emulateMedia({ colorScheme: "light" });
  await html.evaluate((el, t) => el.setAttribute("data-theme", t ?? "light"), theme);

  // Another page, after a fresh load: links in text are underlined; buttons, tabs and menus are not.
  await page.goto("/portal/requests");
  await expect(html).toHaveAttribute("data-links", "underline");
  expect(await decoration(page, ROW_LINK)).toContain("underline");
  expect(await decoration(page, "nav a[href='/portal']")).toBe("none");
  expect(await page.getByRole("link", { name: "Raise a request", exact: true }).first().evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("none");

  // Stronger focus ring: 3px solid on whatever the keyboard reaches, here the first thing Tab finds.
  await page.keyboard.press("Tab");
  const ring = await page.evaluate(() => {
    const cs = getComputedStyle(document.activeElement!);
    return { tag: document.activeElement!.tagName, width: cs.outlineWidth, style: cs.outlineStyle, halo: cs.boxShadow };
  });
  expect(ring.tag).not.toBe("BODY");
  expect(ring).toMatchObject({ width: "3px", style: "solid" });
  expect(ring.halo).toContain("7px");
  await shot(page, "focus");

  // Reduce motion: a tile that slides up under the pointer no longer takes any time to do so.
  await page.goto("/portal");
  const tile = page.locator("a.transition-transform").first();
  await expect(tile).toBeVisible();
  const slide = () => tile.evaluate((el) => parseFloat(getComputedStyle(el).transitionDuration));
  expect(await slide()).toBeLessThan(0.001);
  // Without the option (and on a device that does not ask for less motion) it does.
  await html.evaluate((el) => el.removeAttribute("data-motion"));
  expect(await slide()).toBeGreaterThan(0.05);
  // The device's own setting is followed even then.
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await slide()).toBeLessThan(0.001);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // Off again: the attributes go.
  await setOptions(page, []);
  for (const a of ATTRIBUTES) await expect(html).not.toHaveAttribute(a, /.*/);
});

test("the reading mask follows the pointer and the keyboard, takes no clicks, and Esc hides it", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await setOptions(page, ["Reading mask"]);
  await page.goto("/portal");
  const mask = page.locator("[data-reading-mask]");
  await expect(mask).toHaveCount(1);
  const open = () => mask.evaluate((el) => el.matches(":popover-open"));
  const middle = () => mask.evaluate((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2));

  // The band comes with the pointer, and stays with it. (Moved again until the page has loaded its script.)
  await expect(async () => {
    await page.mouse.move(390, 290);
    await page.mouse.move(400, 300);
    expect(await open()).toBe(true);
  }).toPass();
  expect(Math.abs((await middle()) - 300)).toBeLessThanOrEqual(1);
  await page.mouse.move(420, 520);
  await expect.poll(async () => Math.abs((await middle()) - 520)).toBeLessThanOrEqual(1);
  // It spans the window, dims the rest, and takes no pointer events.
  const look = await mask.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { events: cs.pointerEvents, shadow: cs.boxShadow, width: el.getBoundingClientRect().width, window: document.documentElement.clientWidth };
  });
  expect(look.events).toBe("none");
  expect(look.shadow).not.toBe("none");
  expect(look.width).toBeGreaterThanOrEqual(look.window);
  await shot(page, "mask");

  // Typing and clicks go to the page beneath, wherever the band is.
  const search = page.getByPlaceholder(/^Search/).first();
  await search.click();
  await search.fill("paper jam");
  await expect(search).toHaveValue("paper jam");
  await search.fill("");

  // The keyboard moves it too: with the pointer left far below, the band goes to whatever Tab reaches.
  await page.mouse.move(420, 560);
  await expect.poll(async () => Math.abs((await middle()) - 560)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Tab");
  const focusY = await page.evaluate(() => {
    const box = document.activeElement!.getBoundingClientRect();
    return Math.round(box.top + box.height / 2);
  });
  expect(Math.abs(focusY - 560)).toBeGreaterThan(100);
  await expect.poll(async () => Math.abs((await middle()) - focusY)).toBeLessThanOrEqual(1);

  // A click on a link under the band opens it.
  const requests = page.locator("nav a[href='/portal/requests']").first();
  await requests.hover();
  expect(await open()).toBe(true);
  await requests.click();
  await expect(page).toHaveURL(/\/portal\/requests/);
  await expect(mask).toHaveCount(1);

  // An open menu takes Escape first: it closes, and the mask stays.
  const menu = page.locator('details[data-menu="account"]');
  await expect(async () => {
    if (!(await menu.evaluate((d) => (d as HTMLDetailsElement).open))) await menu.locator("summary").click();
    expect(await open()).toBe(true);
  }).toPass();
  await expect(menu).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");
  expect(await open()).toBe(true);

  // Escape with nothing else open hides the mask, here and on the next pages of this tab.
  const back = page.getByRole("button", { name: "Show reading mask" });
  await expect(back).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(back).toBeVisible();
  expect(await open()).toBe(false);
  await page.mouse.move(300, 200);
  expect(await open()).toBe(false);
  await page.goto("/portal/solutions");
  await expect(back).toBeVisible();
  await page.mouse.move(300, 300);
  expect(await open()).toBe(false);
  await shot(page, "mask-hidden");

  // The button brings it back.
  await back.click();
  await expect(back).toHaveCount(0);
  await expect(async () => {
    await page.mouse.move(300, 300);
    await page.mouse.move(310, 310);
    expect(await open()).toBe(true);
  }).toPass();

  // Switched off in My account, it is gone altogether.
  await setOptions(page, []);
  await expect(mask).toHaveCount(0);
  await expect(back).toHaveCount(0);
  await page.goto("/portal");
  await expect(mask).toHaveCount(0);
});

test("in the console the mask stays above a dialog, and a menu or a dialog takes Escape first", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setOptions(page, ["Reading mask"], "standard");
  await page.goto("/requests");
  const mask = page.locator("[data-reading-mask]");
  const open = () => mask.evaluate((el) => el.matches(":popover-open"));
  await expect(async () => {
    await page.mouse.move(590, 290);
    await page.mouse.move(600, 300);
    expect(await open()).toBe(true);
  }).toPass();

  // The header's New menu closes on Escape; the mask stays.
  const create = page.getByRole("menu", { name: "Create new" });
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(create).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(create).toHaveCount(0);
  expect(await open()).toBe(true);

  // A dialog that opens over the page (the list's Row colours editor): the mask is still on, the
  // dialog can be used under it, and Escape closes the dialog only.
  const colours = page.locator('details[data-menu="row-colours"]');
  await colours.locator("summary").click();
  await colours.getByRole("button", { name: "Edit row colours" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.mouse.move(640, 330);
  await page.mouse.move(640, 340);
  expect(await open()).toBe(true);
  await shot(page, "mask-dialog");
  const opacity = dialog.getByRole("spinbutton", { name: "Opacity (%)" });
  const was = await opacity.inputValue();
  await opacity.fill("37");
  await expect(opacity).toHaveValue("37");
  await opacity.fill(was);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await open()).toBe(true);
  // Whatever menu that left open goes first, too.
  if (await colours.evaluate((d) => (d as HTMLDetailsElement).open)) await page.keyboard.press("Escape");
  await expect(colours).not.toHaveAttribute("open", "");
  expect(await open()).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Show reading mask" })).toBeVisible();
  await setOptions(page, [], "standard");
  await expect(mask).toHaveCount(0);
});

test("a technician chooses how long the Activities board's messages stay", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const title = `E2E P359 Check the rack fans ${Date.now().toString(36)}`;
  await page.goto("/activities/new");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create activity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();

  const html = page.locator("html");
  const said = page.locator('p[role="status"][aria-live="polite"]');
  const close = page.getByRole("button", { name: "Close message" });
  const card = page.getByRole("listitem").filter({ hasText: title });
  const board = async () => {
    await page.goto("/activities?view=all&showing=tasks&mode=board&group=status");
    await expect(page.locator('[role="group"][data-ready="true"]')).toBeVisible();
  };
  const moveTo = async (status: string) => {
    await card.getByRole("combobox", { name: `Move ${title} to` }).selectOption({ label: status });
    await expect(said).toHaveText(`Status updated to ${status}`);
  };

  // Until I close them: the message is still there long after its six seconds, with a button to close it.
  await setOptions(page, [], "stay");
  await expect(html).toHaveAttribute("data-messages", "stay");
  await board();
  await expect(close).toHaveCount(0);
  await moveTo("In Progress");
  await expect(close).toBeVisible();
  await page.waitForTimeout(8000);
  await expect(said).toHaveText("Status updated to In Progress");
  await shot(page, "message-stays");
  await close.click();
  await expect(said).toHaveText("");
  await expect(close).toHaveCount(0);

  // Longer: still there after the standard time, gone by itself later.
  await setOptions(page, [], "long");
  await expect(html).toHaveAttribute("data-messages", "long");
  await board();
  await moveTo("On Hold");
  await expect(close).toHaveCount(0);
  await page.waitForTimeout(9000);
  await expect(said).toHaveText("Status updated to On Hold");
  await expect(said).toHaveText("", { timeout: 20_000 });

  // Standard: gone after about six seconds, as before this phase.
  await setOptions(page, [], "standard");
  await expect(html).not.toHaveAttribute("data-messages", /.*/);
  await board();
  await moveTo("Open");
  await expect(close).toHaveCount(0);
  await expect(said).toHaveText("", { timeout: 9000 });
});
