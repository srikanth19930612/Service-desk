// Helpers for the guide captures. Pictures go to docs/guides/<guide>/images/<name>.png and clips to
// docs/guides/<guide>/videos/<name>.webm (with a still, <name>.png, for the PDF). Run from the
// project folder: paths are relative to it.
import { existsSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { DOC_ACCOUNTS, type DocAccount } from "./setup-accounts";

export { DOC_ACCOUNTS, type DocAccount };

const GUIDES = path.resolve("docs/guides");
const VIEWPORT = { width: 1440, height: 900 };
const CLIP = { width: 1280, height: 800 };

function out(guide: string, kind: "images" | "videos", file: string) {
  const dir = path.join(GUIDES, guide, kind);
  mkdirSync(dir, { recursive: true });
  return path.join(dir, file);
}

function password(who: DocAccount) {
  const p = process.env[DOC_ACCOUNTS[who].env];
  if (!p) throw new Error(`No password for ${who}: run npx tsx docs/guides/capture/setup.ts first`);
  return p;
}

/** Signs in on a page (the sign-in page itself, for a picture of it, needs no account). */
export async function signInAs(page: Page, who: DocAccount) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(DOC_ACCOUNTS[who].email);
  await page.getByLabel("Password").fill(password(who));
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

/** A saved sign-in per account, reused for an hour, so clips start signed in and never show the sign-in. */
async function storageState(browser: Browser, who: DocAccount) {
  const file = path.join(os.tmpdir(), `servicedesk-docs-state-${who}.json`);
  if (existsSync(file) && Date.now() - statSync(file).mtimeMs < 60 * 60_000) return file;
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const page = await ctx.newPage();
  await signInAs(page, who);
  await ctx.storageState({ path: file });
  await ctx.close();
  return file;
}

/** A page signed in as the account, at the guides' size. Close its context when done. */
export async function pageAs(browser: Browser, who: DocAccount): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({ viewport: VIEWPORT, storageState: await storageState(browser, who) });
  return { page: await context.newPage(), context };
}

/** Waits until the page has settled: no requests in flight, fonts loaded, no spinner. */
export async function settle(page: Page) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.evaluate(() => document.fonts.ready).catch(() => undefined);
  await page.waitForTimeout(300);
}

/**
 * A picture for a guide: the whole window, or one part of the page when `of` is given.
 * Returns the Markdown path to use from the guide's own folder (images/<name>.png).
 */
export async function shot(page: Page, guide: string, name: string, of?: Locator) {
  await settle(page);
  const file = out(guide, "images", `${name}.png`);
  if (of) await of.screenshot({ path: file });
  else await page.screenshot({ path: file });
  return `images/${name}.png`;
}

/** A pause in a clip, so a viewer can follow (about one second by default). */
export const beat = (page: Page, ms = 1000) => page.waitForTimeout(ms);

/**
 * A short clip (keep it under about 40 seconds): `steps` runs on a page already signed in as the
 * account, recorded at 1280x800. Saved as videos/<name>.webm with a still of its last frame,
 * videos/<name>.png, which the PDF shows in the clip's place.
 */
export async function clip(browser: Browser, guide: string, who: DocAccount, name: string, steps: (page: Page) => Promise<void>) {
  const dir = path.join(os.tmpdir(), "servicedesk-docs-video", guide);
  const context = await browser.newContext({ viewport: CLIP, storageState: await storageState(browser, who), recordVideo: { dir, size: CLIP } });
  const page = await context.newPage();
  try {
    await steps(page);
    await beat(page, 1200);
    await page.screenshot({ path: out(guide, "videos", `${name}.png`) });
  } finally {
    const video = page.video();
    await context.close();
    if (video) {
      await video.saveAs(out(guide, "videos", `${name}.webm`));
      await video.delete();
    }
  }
  return `videos/${name}.webm`;
}
