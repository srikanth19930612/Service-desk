import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 241: the reference's day pills and folding headers in a request's conversation. Messages sit
// under a pill for their day (Today, Yesterday, then the date); the description keeps its own pill.
// Every message starts open and its header folds it.

const db = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { stdio: "inherit", shell: true });

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel("Description", { exact: true }).fill(`${subject} opening words`);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

async function addNote(page: Page, url: string, text: string) {
  // The plain page first: going to the composer's own address again would only move to its anchor.
  await page.goto(url);
  await page.goto(`${url}?compose=note#composer`);
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(text)).toBeVisible({ timeout: 15_000 });
}

const toggle = (page: Page, to: "newest" | "oldest") => page.getByRole("button", { name: `Show ${to} first` });
const pills = (page: Page) => page.locator("[data-day] > h3").allTextContents();

// The order is the E2E admin's own: put oldest first back whatever happened, for the specs after this one.
let requestUrl = "";
test.afterEach(async ({ page }) => {
  if (!requestUrl) return;
  await page.goto(requestUrl).catch(() => undefined);
  if (await toggle(page, "oldest").count()) {
    await toggle(page, "oldest").click();
    await expect(toggle(page, "newest")).toBeVisible({ timeout: 15_000 }).catch(() => undefined);
  }
});

test("a request's conversation shows its days and folds its messages", async ({ page }) => {
  test.setTimeout(240_000);
  const id = Date.now().toString(36).slice(-5);
  const subject = `E2E P241 ${id} Days`;
  // Messages start with one word each, so the test task finds them by it.
  const older = `P241${id}Older note three days back`;
  const yesterday = `P241${id}Yesterday note`;
  const today = `P241${id}Today note`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  requestUrl = url;
  const number = url.split("/").pop()!;

  // Raised four days ago, a note three days ago, one yesterday, and one now.
  await addNote(page, url, older);
  await addNote(page, url, yesterday);
  db("days-ago", number, "4");
  db("days-ago", number, "3", `P241${id}Older`);
  db("days-ago", number, "1", `P241${id}Yesterday`);
  await addNote(page, url, today);

  // Oldest first: the description under its own pill, then the days, each list named by its pill.
  await page.goto(url);
  await expect(toggle(page, "newest")).toBeVisible();
  const days = await pills(page);
  expect(days).toHaveLength(3);
  expect(days[0]).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
  expect(days.slice(1)).toEqual(["Yesterday", "Today"]);
  await expect(page.getByRole("list", { name: days[0] })).toContainText(older);
  await expect(page.getByRole("list", { name: "Yesterday" })).toContainText(yesterday);
  await expect(page.getByRole("list", { name: "Today" })).toContainText(today);
  await expect(page.getByRole("list", { name: "Today" })).not.toContainText(`${subject} opening words`);

  // Every message starts open; its header folds it and opens it again.
  // Phase 318: a note may hold its own "Edit note" summary, so the fold's is its direct child.
  const note = page.locator("[data-fold]").filter({ hasText: today });
  await expect(note).toHaveAttribute("open", "");
  await expect(page.getByText(today)).toBeVisible();
  await note.locator(":scope > summary").click();
  await expect(page.getByText(today)).toBeHidden();
  await expect(note.locator(":scope > summary")).toBeVisible();
  await expect(note.getByRole("link", { name: "Reply to this message" })).toBeHidden();
  await expect(page.getByText(yesterday)).toBeVisible();
  await note.locator(":scope > summary").click();
  await expect(page.getByText(today)).toBeVisible();
  // The description folds the same way.
  const description = page.locator("[data-fold]").filter({ hasText: `${subject} opening words` });
  await description.locator("summary").click();
  await expect(page.getByText(`${subject} opening words`)).toBeHidden();
  await description.locator("summary").click();
  await expect(page.getByText(`${subject} opening words`)).toBeVisible();

  // Newest first: the latest day on top, the description last.
  await toggle(page, "newest").click();
  await expect(toggle(page, "oldest")).toBeVisible({ timeout: 15_000 });
  expect(await pills(page)).toEqual(["Today", "Yesterday", days[0]]);
  const text = await page.locator("main").innerText();
  expect(text.indexOf(today)).toBeLessThan(text.indexOf(yesterday));
  expect(text.indexOf(older)).toBeLessThan(text.indexOf(`${subject} opening words`));
});
