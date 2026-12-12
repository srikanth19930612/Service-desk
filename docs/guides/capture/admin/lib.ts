// Shared steps for the admin guide's captures (Setup pages). Uses the shared helpers in ../helpers.
import type { Locator, Page } from "@playwright/test";
import { settle, shot } from "../helpers";

export const GUIDE = "admin";

/** Opens a page (the first visit to a route can wait for the dev server to compile it). */
export async function open(page: Page, url: string) {
  await guard(page);
  await page.goto(url, { timeout: 180_000 });
  await settle(page);
  await hidePeople(page);
}

const guarded = new WeakSet<Page>();

/**
 * Installs the hiding rules below on every page load, before anything paints, and keeps them
 * applied while the page re-renders (a MutationObserver), so clips never show a hidden name.
 */
export async function guard(page: Page) {
  if (guarded.has(page)) return;
  guarded.add(page);
  await page.addInitScript(() => {
    const person = /^(Administrator( \(admin@[^)]*\))?|srikanth.*|E2E .*)$/i;
    const anywhere = /admin@svntech\.local|srikanth|E2E |Printer on 2nd floor|INTP\d|test\.p\d/i;
    const apply = () => {
      // The development server's own badge (bottom left) is not part of the desk.
      if (!document.getElementById("docs-hide-dev") && document.head) {
        const style = document.createElement("style");
        style.id = "docs-hide-dev";
        style.textContent = "nextjs-portal{display:none!important}";
        document.head.appendChild(style);
      }
      for (const o of Array.from(document.querySelectorAll("option"))) {
        if (person.test((o.textContent ?? "").trim()) && o.style.display !== "none") o.style.display = "none";
      }
      for (const r of Array.from(document.querySelectorAll("tr, li"))) {
        const el = r as HTMLElement;
        if (el.style.display !== "none" && anywhere.test(el.textContent ?? "")) el.style.display = "none";
      }
      for (const label of Array.from(document.querySelectorAll("label"))) {
        const el = label as HTMLElement;
        if (el.style.display === "none" || !person.test((el.textContent ?? "").trim())) continue;
        const legend = el.closest("fieldset")?.querySelector("legend")?.textContent ?? "";
        if (!/role/i.test(legend)) el.style.display = "none";
      }
    };
    const start = () => {
      apply();
      new MutationObserver(apply).observe(document.documentElement, { childList: true, subtree: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  });
}

/** The page's own area in the Setup frame: everything under the breadcrumb and the group's tabs. */
export function content(page: Page): Locator {
  return page.locator('nav[aria-label="Breadcrumb"]').locator("xpath=../../following-sibling::div[1]");
}

/** The white card (or section) that holds a heading with this text. */
export function cardOf(page: Page, heading: string | RegExp, level: "h2" | "h3" | "legend" = "h2"): Locator {
  return page.locator(level, { hasText: heading }).first().locator("xpath=ancestor::*[contains(@class,'rounded')][1]");
}

/**
 * Keeps the accounts that are not part of the fictional sample data off screen: the built-in
 * "Administrator" account, the owner's own account and test accounts, in lists, pickers and
 * tables. The Administrator *role* (a checkbox under Roles) is left alone.
 */
export async function hidePeople(page: Page) {
  await page.evaluate(() => {
    for (const p of Array.from(document.querySelectorAll("nextjs-portal"))) (p as HTMLElement).style.display = "none";
    const person = /^(Administrator( \(admin@[^)]*\))?|srikanth.*|E2E .*)$/i;
    const anywhere = /admin@svntech\.local|srikanth|E2E |Printer on 2nd floor|INTP\d|test\.p\d/i;
    for (const o of Array.from(document.querySelectorAll("option"))) {
      if (person.test((o.textContent ?? "").trim())) (o as HTMLElement).style.display = "none";
    }
    for (const r of Array.from(document.querySelectorAll("tr, li"))) {
      if (anywhere.test(r.textContent ?? "")) (r as HTMLElement).style.display = "none";
    }
    for (const label of Array.from(document.querySelectorAll("label"))) {
      const text = (label.textContent ?? "").trim();
      if (!person.test(text)) continue;
      const legend = label.closest("fieldset")?.querySelector("legend")?.textContent ?? "";
      if (/role/i.test(legend)) continue;
      (label as HTMLElement).style.display = "none";
    }
  });
}

/**
 * A picture of one part of the page, taken with the window made tall enough to hold it whole, so
 * the top bar that stays in view never lies over a tall part. The window is put back afterwards.
 */
export async function part(page: Page, name: string, of: Locator, opts: { width?: number } = {}) {
  const size = page.viewportSize() ?? { width: 1440, height: 900 };
  if (opts.width) {
    await page.setViewportSize({ width: opts.width, height: size.height });
    await page.waitForTimeout(400);
  }
  await of.first().waitFor();
  const bottom = await of.first().evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY);
  const width = opts.width ?? size.width;
  if (bottom + 40 > size.height) await page.setViewportSize({ width, height: Math.ceil(bottom + 40) });
  await page.evaluate(() => window.scrollTo(0, 0));
  try {
    return await shot(page, GUIDE, name, of.first());
  } finally {
    await page.setViewportSize(size);
  }
}

/** Keeps only the first rows of each table in the page's area, so a long list makes a readable picture. */
export async function firstRows(page: Page, n: number) {
  await page.locator("main tbody").evaluateAll(
    (bodies, keep) => bodies.forEach((b) => Array.from(b.children).slice(keep).forEach((r) => ((r as HTMLElement).style.display = "none"))),
    n,
  );
}

/** Hides the elements matched (for a picture), such as a line naming the built-in account. */
export async function hide(locator: Locator) {
  const n = await locator.count();
  for (let i = 0; i < n; i++) await locator.nth(i).evaluate((el) => ((el as HTMLElement).style.visibility = "hidden"));
}

/** Types like a person, so a clip can be followed. */
export async function typeSlowly(locator: Locator, text: string) {
  await locator.click();
  await locator.pressSequentially(text, { delay: 45 });
}

/** Accepts the browser's "Are you sure?" box for the next action (only for undoing our own changes). */
export function acceptNextConfirm(page: Page) {
  page.once("dialog", (d) => d.accept());
}
