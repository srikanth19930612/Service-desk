import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 240: the reference's sort toggle on a request's conversation: oldest first at the start,
// newest first once chosen (the description then last), kept for the person on every request.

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

const toggle = (page: Page, to: "newest" | "oldest") => page.getByRole("button", { name: `Show ${to} first` });

/** Whether the first text comes before the second on the page. */
async function before(page: Page, first: string, second: string) {
  const text = await page.locator("main").innerText();
  return text.indexOf(first) >= 0 && text.indexOf(second) >= 0 && text.indexOf(first) < text.indexOf(second);
}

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

test("a request's conversation turns newest first and stays so for the person", async ({ page }) => {
  test.setTimeout(180_000);
  const id = Date.now().toString(36).slice(-5);
  const subject = `E2E P240 ${id} Ordered`;
  const note = `E2E P240 ${id} later note`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  requestUrl = url;

  await page.goto(`${url}?compose=note#composer`);
  await page.getByRole("textbox", { name: "Message" }).fill(note);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(note)).toBeVisible({ timeout: 15_000 });

  // Oldest first at the start: the description, then the note.
  await page.goto(url);
  await expect(toggle(page, "newest")).toBeVisible();
  expect(await before(page, `${subject} opening words`, note)).toBe(true);

  // Newest first: the note, then the description; kept after a reload.
  await toggle(page, "newest").click();
  await expect(toggle(page, "oldest")).toBeVisible({ timeout: 15_000 });
  expect(await before(page, note, `${subject} opening words`)).toBe(true);
  await page.reload();
  await expect(toggle(page, "oldest")).toBeVisible();
  expect(await before(page, note, `${subject} opening words`)).toBe(true);

  // On another request too: the order is the person's.
  const other = await newRequest(page, `E2E P240 ${id} Another`);
  await page.goto(other);
  await expect(toggle(page, "oldest")).toBeVisible();

  // Back to oldest first.
  await page.goto(url);
  await toggle(page, "oldest").click();
  await expect(toggle(page, "newest")).toBeVisible({ timeout: 15_000 });
  expect(await before(page, `${subject} opening words`, note)).toBe(true);
});
