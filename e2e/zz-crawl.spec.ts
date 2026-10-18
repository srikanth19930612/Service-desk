// UI deep check: signs in as each role and follows every internal link (GET only, no buttons),
// recording error statuses, crashes, console errors and sideways scrolling on a phone screen.
import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const ROLES = [
  { name: "admin", email: E2E_ADMIN_EMAIL, password: () => process.env.E2E_ADMIN_PASSWORD!, start: "/" },
  { name: "technician", email: E2E_TECH_EMAIL, password: () => process.env.E2E_TECH_PASSWORD!, start: "/" },
  { name: "requester", email: E2E_REQUESTER_EMAIL, password: () => process.env.E2E_REQUESTER_PASSWORD!, start: "/portal" },
];
const SKIP = [/^\/attachments\//, /^\/api\//, /\/export(\/|\?|$)/, /logout/, /^\/_next\//];
const MAX_PAGES = Number(process.env.CRAWL_MAX ?? 400);
const PER_PATTERN = 3;
// Pages with ids count as one route: /requests/123 and /requests/456 are the same screen.
const pattern = (path: string) =>
  path
    .split("/")
    .map((seg) => (/^\d+$/.test(seg) || /^c[a-z0-9]{20,}$/.test(seg) || /^[0-9a-f-]{20,}$/.test(seg) ? ":id" : seg))
    .join("/");

type Problem = { role: string; url: string; kind: string; detail: string };

async function crawl(page: Page, role: string, start: string, problems: Problem[], save: (n: number) => void) {
  const origin = new URL(page.url()).origin;
  const seenPath = new Map<string, number>();
  const queue = [start];
  const visited = new Set<string>();
  let consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text().slice(0, 300));
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 300)}`));
  while (queue.length && visited.size < MAX_PAGES) {
    const url = queue.shift()!;
    if (visited.has(url)) continue;
    visited.add(url);
    consoleErrors = [];
    let status = 0;
    try {
      const res = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
      status = res?.status() ?? 0;
      await page.waitForLoadState("networkidle", { timeout: 1_500 }).catch(() => {});
    } catch (e) {
      problems.push({ role, url, kind: "navigation", detail: String(e).slice(0, 200) });
      continue;
    }
    if (visited.size % 25 === 0) {
      console.log(`[${role}] ${visited.size} pages, ${problems.length} problems, ${queue.length} queued`);
      save(visited.size);
    }
    const finalPath = new URL(page.url()).pathname;
    if (status >= 400) problems.push({ role, url, kind: `status ${status}`, detail: finalPath });
    if (finalPath === "/forbidden") problems.push({ role, url, kind: "forbidden", detail: "linked page redirects to /forbidden" });
    const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 5000);
    if (/Application error|Unhandled Runtime Error|Internal Server Error|This page could not be found/i.test(body)) {
      problems.push({ role, url, kind: "error page", detail: body.match(/(Application error|Unhandled Runtime Error|Internal Server Error|This page could not be found)[^\n]*/i)?.[0] ?? "" });
    }
    for (const c of consoleErrors) problems.push({ role, url, kind: "console", detail: c });
    // Phone width: the page should not scroll sideways.
    await page.setViewportSize({ width: 375, height: 800 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 4) problems.push({ role, url, kind: "mobile overflow", detail: `${overflow}px wider than the screen` });
    await page.setViewportSize({ width: 1280, height: 900 });

    const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""));
    for (const h of hrefs) {
      if (!h || h.startsWith("#") || h.startsWith("mailto:") || h.startsWith("tel:")) continue;
      let u: URL;
      try {
        u = new URL(h, origin + url);
      } catch {
        continue;
      }
      if (u.origin !== origin) continue;
      const rel = u.pathname + u.search;
      if (SKIP.some((r) => r.test(rel))) continue;
      const key = pattern(u.pathname);
      const n = seenPath.get(key) ?? 0;
      if (visited.has(rel) || queue.includes(rel)) continue;
      if (n >= PER_PATTERN) continue;
      seenPath.set(key, n + 1);
      queue.push(rel);
    }
  }
  return visited.size;
}

// Opt-in: it takes many minutes, so it only runs with CRAWL=1 (CRAWL_MAX caps pages per role).
test.skip(!process.env.CRAWL, "Set CRAWL=1 to run the UI deep check.");

for (const r of ROLES) {
  test(`deep check as ${r.name}`, async ({ page }) => {
    test.setTimeout(30 * 60_000);
    await signIn(page, r.email, r.password());
    const problems: Problem[] = [];
    const save = (pages: number) => (fs.mkdirSync("test-results", { recursive: true }), fs.writeFileSync(`test-results/crawl-${r.name}.json`, JSON.stringify({ pages, problems }, null, 2)));
    const pages = await crawl(page, r.name, r.start, problems, save);
    save(pages);
    expect(pages).toBeGreaterThan(5);
  });
}
