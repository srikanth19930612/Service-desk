// Shared bits for the operations guide captures (not a capture itself: no .capture.ts ending).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { settle } from "../helpers";

export const GUIDE = "operations";

/** Names that must never appear in a picture: test leftovers and real accounts. */
const FORBIDDEN = /E2E|INTP\d|p160|p88|srikanth|Administrator\b|Printer on 2nd floor/i;

/** Fails the capture when the part about to be pictured shows a forbidden name. */
export async function assertClean(target: Page | Locator, what: string) {
  const text = "goto" in target ? await target.locator("body").innerText() : await target.innerText();
  const hit = FORBIDDEN.exec(text);
  if (hit) throw new Error(`${what} shows "${hit[0]}": filter or crop it out before taking the picture`);
}

/**
 * Hides table rows left behind by automated test runs (for example a scheduled job named
 * "test.p88"), so a clip that scrolls past them never shows them. Real rows are untouched.
 */
export async function hideTestRows(page: Page) {
  await page.evaluate(() => {
    for (const row of Array.from(document.querySelectorAll("tr"))) {
      if (/E2E|INTP\d|^test\./i.test(row.textContent?.trim() ?? "")) (row as HTMLElement).style.display = "none";
    }
  });
}

/** Phase 366's staging helper (e2e/db-tasks.ts p366): on, timer, off. Never the backup scripts. */
export function p366(action: "on" | "timer" | "off") {
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "e2e/db-tasks.ts", "p366", action], { stdio: "inherit" });
}

/**
 * A picture of the area that holds every given part (for example a heading and the table under
 * it), with a margin, saved where shot() saves: docs/guides/operations/images/<name>.png.
 */
export async function shotAround(page: Page, name: string, parts: Locator[], pad = 12) {
  await settle(page);
  await parts[0].scrollIntoViewIfNeeded();
  // Boxes are relative to the viewport, so all are read after the one scroll.
  const all = [];
  for (const p of parts) {
    const b = await p.boundingBox();
    if (b) all.push(b);
  }
  if (!all.length) throw new Error(`${name}: nothing to picture`);
  const x = Math.max(0, Math.min(...all.map((b) => b.x)) - pad);
  const y = Math.min(...all.map((b) => b.y)) - pad;
  const right = Math.max(...all.map((b) => b.x + b.width)) + pad;
  const bottom = Math.max(...all.map((b) => b.y + b.height)) + pad;
  const scroll = await page.evaluate(() => window.scrollY);
  const file = path.resolve("docs/guides", GUIDE, "images", `${name}.png`);
  mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file, fullPage: true, clip: { x, y: y + scroll, width: right - x, height: bottom - y } });
  return `images/${name}.png`;
}

/** Visits routes once in an ordinary page, so a clip does not record the dev server's first compile. */
export async function warm(page: Page, routes: string[]) {
  for (const r of routes) {
    await page.goto(r);
    await page.waitForLoadState("networkidle").catch(() => undefined);
  }
}
