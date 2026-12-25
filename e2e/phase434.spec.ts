// Phase 434: the calm look. One tinted frame carries the header and the light menu, the page sits on it
// as a white sheet edged by a thin line, statuses and priorities differ by shape, a record's tabs
// are underlined, and every visible word keeps a contrast of 4.5:1 in light, dark and each accent.
// Themes and accents are switched on the open page only, so nobody's own look is changed; the menu
// shape is chosen on My account and put back.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const ACCENTS = ["indigo", "blue", "teal", "violet", "rose"];

async function menuLook(page: Page, nav: string, bg: string) {
  await page.goto("/account");
  await page.getByLabel("Navigation menu").selectOption(nav);
  await page.getByLabel("Navigation background").selectOption(bg);
  await page.getByRole("button", { name: "Save appearance" }).click();
  await expect(page.getByText("Appearance saved.")).toBeVisible();
}

/** The colour the browser paints for a CSS colour, as "r,g,b,a". */
const painted = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = getComputedStyle(document.querySelector(sel)!).backgroundColor;
    g.fillRect(0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].join();
  }, selector);

/** Puts a theme and an accent on the open page, with nothing left moving between the two colours. */
const wear = (page: Page, theme: string, accent: string) =>
  page.evaluate(
    ([t, a]) => {
      Object.assign(document.documentElement.dataset, { theme: t, accent: a, motion: "reduce" });
      return new Promise((done) => setTimeout(done, 60));
    },
    [theme, accent],
  );

/** Visible words under 4.5:1 against the colour really behind them. Disabled controls and words over a picture or gradient are left out. */
const weakText = (page: Page) =>
  page.evaluate(() => {
    const g = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const over = (under: number[], colour: string) => {
      g.fillStyle = `rgb(${under.join()})`;
      g.fillRect(0, 0, 1, 1);
      g.fillStyle = colour;
      g.fillRect(0, 0, 1, 1);
      return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb: number[]) => {
      const [r, gr, b] = rgb.map((c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
    };
    const weak: string[] = [];
    let seen = 0;
    for (const el of document.querySelectorAll("body *")) {
      if (el.closest("svg, [aria-hidden=true], :disabled, option, .sr-only") || !el.checkVisibility({ opacityProperty: true })) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      const behind: string[] = [];
      let picture = false;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const style = getComputedStyle(e);
        behind.unshift(style.backgroundColor);
        if (style.backgroundImage !== "none") picture = true;
      }
      if (picture) continue;
      seen++;
      const back = behind.reduce(over, [255, 255, 255]);
      const [hi, lo] = [light(over(back, getComputedStyle(el).color)), light(back)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 4.5) weak.push(`${ratio.toFixed(2)} ${el.tagName} ${el.textContent!.trim().slice(0, 40)}`);
    }
    return { seen, weak };
  });

/** Opens each page and reads every word on it in light and dark, in each accent colour. */
async function readable(page: Page, paths: string[]) {
  for (const path of paths) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    for (const theme of ["light", "dark"])
      for (const accent of ACCENTS) {
        await wear(page, theme, accent);
        const { seen, weak } = await weakText(page);
        expect(seen, `${path}: words were read`).toBeGreaterThan(10);
        expect(weak, `${path}, ${theme}, ${accent}`).toEqual([]);
      }
  }
}

test("one frame carries the header and the menu, and the parts of a page read by shape", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/account");
  const navBefore = await page.getByLabel("Navigation menu").inputValue();
  const bgBefore = await page.getByLabel("Navigation background").inputValue();
  try {
    await menuLook(page, "sidebar", "white");
    await page.goto("/requests?view=all");
    // The header and the light menu are the frame itself, tinted by the accent.
    const frames: string[] = [];
    for (const accent of ACCENTS) {
      await wear(page, "light", accent);
      const frame = await painted(page, "body");
      expect(await painted(page, "header"), `${accent}: header`).toBe(frame);
      expect(await painted(page, "#module-menu"), `${accent}: menu`).toBe(frame);
      frames.push(frame);
    }
    expect(new Set(frames).size, "each accent tints the frame its own way").toBe(ACCENTS.length);
    // Where you are is a white tile in it.
    expect(await painted(page, "#module-menu a[aria-current=page]")).toBe("255,255,255,255");

    // A status has small corners and a square mark.
    const pill = page.locator("table.sd-cards td span[style*='color-mix']:not([role=img], [data-avatar])").first();
    await expect(pill).toBeVisible();
    const corners = await pill.evaluate((el) => [el, el.firstElementChild!].map((e) => parseFloat(getComputedStyle(e).borderRadius)));
    expect(corners[0]).toBeLessThanOrEqual(6);
    expect(corners[1]).toBeLessThanOrEqual(3);

    // A record: the open tab is underlined, not filled; a thin line edges the sheet.
    await page.locator("table.sd-cards a.text-sd-title[href^='/requests/']").first().click();
    await page.waitForURL(/\/requests\/\d+/);
    const tab = page.getByRole("navigation", { name: "Sections" }).locator("a[aria-current=page]");
    const look = await tab.evaluate((el) => {
      const s = getComputedStyle(el);
      return { line: s.borderBottomWidth, colour: s.borderBottomColor, fill: s.backgroundColor };
    });
    expect(look.line).toBe("2px");
    expect(look.colour).not.toBe("rgba(0, 0, 0, 0)");
    expect(look.fill).toBe("rgba(0, 0, 0, 0)");
    expect(await page.locator(".shadow-card").first().evaluate((el) => getComputedStyle(el).boxShadow)).toContain("0px 0px 0px 1px");
  } finally {
    await menuLook(page, navBefore, bgBefore);
  }
});

test("every word keeps its contrast in light, dark and each accent", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await readable(page, ["/", "/dashboard", "/requests?view=all", "/requests/new", "/problems", "/admin", "/account"]);
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await readable(portal, ["/portal", "/portal/requests"]);
  await context.close();
});

test("no screen scrolls sideways on a phone or a laptop", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  for (const [width, height] of [[375, 812], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    for (const path of ["/", "/dashboard", "/requests?view=all", "/requests/new", "/problems", "/admin", "/account"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});
