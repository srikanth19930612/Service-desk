// Phase 355: a requester prints a solution from the portal. The article's page has a Print button
// that opens a printable copy in a new tab; the copy holds what the requester is shown and nothing
// of the desk's own, and its address opens only for an article the requester may read.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p355", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P355 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

type Made = { tag: string; number: number; title: string; reference: string; topic: string; keyword: string; note: string; author: string; draft: number; internal: number; finance: number };
let made: Made | null = null;

test.afterAll(() => {
  if (made) task("off", made.tag);
});

/** The address's HTTP status. The first load of a route compiles it, so it gets time. */
const statusOf = async (page: Page, url: string) => (await page.goto(url, { timeout: 90_000 }))?.status();

test("a requester prints a solution from its portal page; only readable articles have a copy", async ({ page, browser }) => {
  test.setTimeout(240_000);
  // Titles carry this run's tag: a retry never finds the first attempt's article.
  const m = (made = task<Made>("make"));

  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto(`/portal/solutions/${m.number}`, { timeout: 90_000 });
  await expect(page.getByRole("heading", { name: m.title })).toBeVisible({ timeout: 60_000 });

  // Print opens the printable copy in a new tab.
  const [copy] = await Promise.all([page.waitForEvent("popup"), page.getByRole("link", { name: "Print", exact: true }).click()]);
  await expect(copy).toHaveURL(new RegExp(`/print/portal/solutions/${m.number}$`), { timeout: 90_000 });
  await expect(copy.getByRole("heading", { level: 1, name: m.title })).toBeVisible({ timeout: 90_000 });

  // What the requester is shown on the article's page: reference, topic, the formatted text, the files' names.
  await expect(copy.getByText(`${m.reference} · Solution`)).toBeVisible();
  await expect(copy.getByText(m.topic)).toBeVisible();
  await expect(copy.getByText("Updated", { exact: true })).toBeVisible();
  await expect(copy.locator("strong", { hasText: "tray 2" })).toBeVisible();
  const files = copy.getByRole("region", { name: "Attachments" }).getByRole("listitem");
  await expect(files).toHaveCount(2);
  await expect(files.filter({ hasText: "tray-diagram.pdf" })).toHaveCount(1);
  await expect(files.filter({ hasText: "model-list.txt" })).toHaveCount(1);
  await expect(copy.getByText(/^Printed /)).toBeVisible();

  // Laid out for paper: no portal shell around it, no vote, no comments, no links to follow.
  await expect(copy.getByRole("banner")).toHaveCount(0);
  await expect(copy.getByRole("navigation")).toHaveCount(0);
  await expect(copy.getByRole("link")).toHaveCount(0);
  await expect(copy.getByText("Was this helpful?")).toHaveCount(0);
  await expect(copy.getByRole("textbox")).toHaveCount(0);
  // Nothing of the desk's own: internal comment, keywords, author, status, visibility, counters.
  const text = await copy.locator("body").innerText();
  for (const hidden of [m.note, m.keyword, m.author, "Status", "Visibility", "Author", "Approved by", "Review by", "Keywords", "Views"]) expect(text, hidden).not.toContain(hidden);

  // The copy's own Print button asks the browser to print, and stays off the paper.
  await copy.evaluate(() => {
    const w = window as unknown as { printed: number; print: () => void };
    w.printed = 0;
    w.print = () => {
      w.printed += 1;
    };
  });
  const printButton = copy.getByRole("button", { name: "Print", exact: true });
  await expect(async () => {
    await printButton.click();
    expect(await copy.evaluate(() => (window as unknown as { printed: number }).printed)).toBeGreaterThan(0);
  }).toPass({ timeout: 30_000 });
  await copy.emulateMedia({ media: "print" });
  await expect(printButton).toBeHidden();
  await expect(copy.getByRole("heading", { level: 1, name: m.title })).toBeVisible();
  await copy.emulateMedia({ media: null });

  // Opening the copy is not a reading of the article.
  const before = task<{ views: number }>("views", String(m.number)).views;
  expect(await statusOf(copy, `/print/portal/solutions/${m.number}`)).toBe(200);
  expect(await statusOf(copy, `/print/portal/solutions/${m.number}`)).toBe(200);
  expect(task<{ views: number }>("views", String(m.number)).views).toBe(before);

  // An article the requester cannot read in the portal has no copy either, whatever the address says.
  for (const [what, number] of [["draft", m.draft], ["internal", m.internal], ["another group's", m.finance]] as const) {
    expect(await statusOf(copy, `/portal/solutions/${number}`), `${what} article's page`).toBe(404);
    expect(await statusOf(copy, `/print/portal/solutions/${number}`), `${what} article's copy`).toBe(404);
    await expect(copy.getByRole("button", { name: "Print", exact: true })).toHaveCount(0);
  }
  expect(await statusOf(copy, "/print/portal/solutions/abc")).toBe(404);
  expect(await statusOf(copy, "/print/portal/solutions/99999999999")).toBe(404);
  // The console's own print page stays the technicians': a requester is sent back to the portal.
  await copy.goto(`/print/solutions/${m.number}`, { timeout: 90_000 });
  await expect(copy).toHaveURL(/\/portal$/, { timeout: 60_000 });

  // A technician keeps the console's print page as it was, with the desk's own details.
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto(`/print/solutions/${m.number}`, { timeout: 90_000 });
  await expect(admin.getByRole("heading", { level: 1, name: m.title })).toBeVisible({ timeout: 60_000 });
  await expect(admin.getByText("Status", { exact: true })).toBeVisible();
  await expect(admin.getByText("Author", { exact: true })).toBeVisible();
  // Reading in the portal, the technician gets the portal's copy, by the portal's rule.
  expect(await statusOf(admin, `/print/portal/solutions/${m.number}`)).toBe(200);
  await expect(admin.getByText("Status", { exact: true })).toHaveCount(0);
  expect(await statusOf(admin, `/print/portal/solutions/${m.draft}`)).toBe(404);
  await ctx.close();

  // With the knowledge base hidden from requesters, the page and the copy both close.
  task("kb", "off");
  try {
    expect(await statusOf(copy, `/portal/solutions/${m.number}`)).toBe(404);
    expect(await statusOf(copy, `/print/portal/solutions/${m.number}`)).toBe(404);
  } finally {
    task("kb", "on");
  }
  expect(await statusOf(copy, `/print/portal/solutions/${m.number}`)).toBe(200);
  await expect(copy.getByRole("heading", { level: 1, name: m.title })).toBeVisible();
});
