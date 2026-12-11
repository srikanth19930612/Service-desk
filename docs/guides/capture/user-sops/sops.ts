// Shared bits for the User SOP captures (docs/guides/user-sops). Not a capture file itself.
import { mkdirSync } from "node:fs";
import path from "node:path";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { pageAs, settle, shot } from "../helpers";

export const G = "user-sops";

/** Names that must never be in a picture. */
export const FORBIDDEN = /Administrator|srikanth|E2E |Printer on 2nd floor/i;

/**
 * Fails when a forbidden name is visible in the viewport (or in `part`): text on screen, and the
 * options of list boxes that show their options. Closed drop-downs show only their chosen value.
 */
export async function assertClean(page: Page, part?: Locator) {
  const root = part ? await part.first().elementHandle() : null;
  const found = await page.evaluate(
    ({ root, pattern }) => {
      const re = new RegExp(pattern, "i");
      const scope = (root as Element | null) ?? document.body;
      const hits: string[] = [];
      const inView = (r: DOMRect) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement;
        if (!el || !re.test(n.textContent ?? "")) continue;
        const sel = el.closest("select");
        if (sel && !(sel as HTMLSelectElement).multiple && (sel as HTMLSelectElement).size <= 1) {
          const chosen = (sel as HTMLSelectElement).selectedOptions[0];
          if (!chosen || !chosen.contains(n)) continue;
        }
        const style = getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none") continue;
        const box = (sel ?? el).getBoundingClientRect();
        if (inView(box)) hits.push((n.textContent ?? "").trim().slice(0, 60));
      }
      return hits;
    },
    { root, pattern: FORBIDDEN.source },
  );
  expect(found, "forbidden names on screen").toEqual([]);
}

/**
 * A picture of one part of the page, clear of the sticky top bar: the window is made tall enough for
 * the part, the part is scrolled to just under the bar, and the picture is cut to it (with a margin).
 */
export async function crop(page: Page, name: string, part: Locator, margin = 8) {
  await part.first().waitFor({ timeout: 30_000 });
  await settle(page);
  const before = page.viewportSize() ?? { width: 1440, height: 900 };
  const h = (await part.first().boundingBox())?.height ?? 600;
  if (h + 220 > before.height) await page.setViewportSize({ width: before.width, height: Math.ceil(h + 240) });
  await part.first().evaluate((el) => {
    el.scrollIntoView({ block: "start" });
    window.scrollBy(0, -170);
  });
  await page.waitForTimeout(300);
  // Near the foot of a page the scroll cannot lift the part; grow the window so it all shows.
  let box = (await part.first().boundingBox())!;
  if (box.y + box.height + margin > page.viewportSize()!.height) {
    await page.setViewportSize({ width: before.width, height: Math.ceil(box.y + box.height + margin + 16) });
    await page.waitForTimeout(300);
    box = (await part.first().boundingBox())!;
  }
  await assertClean(page, part);
  const vp = page.viewportSize()!;
  const x = Math.max(0, box.x - margin);
  const y = Math.max(0, box.y - margin);
  const file = path.resolve("docs/guides", G, "images", `${name}.png`);
  mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, clip: { x, y, width: Math.min(vp.width - x, box.width + 2 * margin), height: Math.min(vp.height - y, box.height + 2 * margin) } });
  if (vp.height !== before.height) await page.setViewportSize(before);
  return `images/${name}.png`;
}

/** A full-window picture, after checking no forbidden name is on screen. */
export async function snap(page: Page, name: string) {
  await settle(page);
  await assertClean(page);
  return shot(page, G, name);
}

/** Visits routes once so the dev server compiles them before a clip records them. */
export async function warm(page: Page, urls: string[]) {
  for (const url of urls) {
    await page.goto(url, { timeout: 180_000 });
    await settle(page);
  }
}

/** The request number from a /portal/requests/<n> or /requests/<n> address. */
export function numberFrom(url: string) {
  const m = /\/requests\/(\d+)/.exec(url);
  if (!m) throw new Error(`No request number in ${url}`);
  return m[1];
}

/** Types into a rich-text box (the editor is a contenteditable textbox labelled by its field). */
export async function typeRich(page: Page, label: string | RegExp, text: string, delay = 0) {
  const box = page.getByRole("textbox", { name: label }).first();
  await box.click();
  await box.pressSequentially(text, { delay });
}

/** A small text file for the attachment steps, made in memory (nothing written to disk). */
export function textFile(name: string, lines: string[]) {
  return { name, mimeType: "text/plain", buffer: Buffer.from(lines.join("\r\n") + "\r\n", "utf8") };
}

/** Fails loudly when a page shows an error instead of what the picture is meant to show. */
export async function noError(page: Page) {
  await expect(page.getByText(/Application error|Unhandled Runtime Error|This page could not be found/)).toHaveCount(0);
}

/**
 * Data set-up, no pictures: the desk's dispatcher (Asha, administrator) puts a new portal request in
 * the Service Desk group, as routing would, so the pictures show a routed request. (Priya could also
 * pick it up unrouted: technicians limited to their group see requests no one has routed yet.)
 */
export async function routeToServiceDesk(browser: Browser, number: string) {
  const { page, context } = await pageAs(browser, "admin");
  await page.goto(`/requests/${number}/edit`, { timeout: 180_000 });
  await page.getByLabel("Group", { exact: true }).selectOption({ label: "Service Desk" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL((u) => !u.pathname.endsWith("/edit"), { timeout: 60_000 });
  await context.close();
}

/** A slow, readable pace for clips. */
export const TYPE_DELAY = 35;
