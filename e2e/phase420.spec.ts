import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 420: a screenshot pasted into a reply shows in the text, for the technician and for the
// requester, and is served only to people who may see the comment it belongs to.

// A one-pixel PNG.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

/** Pastes a picture as a screenshot tool does: a file on the clipboard and no text. */
async function pastePicture(editor: Locator) {
  await editor.evaluate((el, b64) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], "image.png", { type: "image/png" }));
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, PNG);
}

/** Whether the picture really loaded (a refused or missing one has no size). */
const loaded = (img: Locator) => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByLabel("Description").click();
  await page.keyboard.type("The printer shows an error.");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return page.url().match(/requests\/(\d+)/)![1];
}

test("a picture pasted into a reply shows for the technician and the requester", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const number = await newRequest(page, "E2E P420 Printer error");

  await page.goto(`/requests/${number}?compose=reply#composer`);
  const message = page.getByLabel("Message");
  await message.click();
  await page.keyboard.type("This is what I see:");
  await page.keyboard.press("Enter");
  await pastePicture(message);
  // It shows in the editor at once, from the pasted file itself (the editor adds helper images of its own beside it, which are not pictures).
  const inEditor = page.locator('[data-rich-text="body"] [role="textbox"] img[data-inline]');
  await expect(inEditor).toHaveCount(1);
  await expect.poll(() => loaded(inEditor)).toBe(true);

  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Reply sent.")).toBeVisible();

  // In the conversation it shows from the desk, as a picture and not as a download.
  const shown = page.locator(".rich-text img").first();
  await expect(shown).toBeVisible();
  await expect.poll(() => loaded(shown)).toBe(true);
  const src = (await shown.getAttribute("src"))!;
  expect(src).toMatch(/^\/attachments\/[a-z0-9]+\?inline=1$/);
  const served = await page.request.get(src);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");
  expect(served.headers()["content-disposition"]).toContain("inline");
  expect(served.headers()["x-content-type-options"]).toBe("nosniff");
  // Without ?inline=1 the same file is still a download.
  const download = await page.request.get(src.replace("?inline=1", ""));
  expect(download.headers()["content-disposition"]).toContain("attachment");

  // The requester sees the picture in the portal, and answers with one of their own.
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/requests/${number}`);
  const theirs = portal.locator(".rich-text img").first();
  await expect(theirs).toBeVisible();
  await expect.poll(() => loaded(theirs)).toBe(true);

  await portal.locator('[data-rich-text="body"] [role="textbox"]').click();
  await portal.keyboard.type("Mine looks like this:");
  await portal.locator('[data-rich-text="body"] [data-picture-chooser]').setInputFiles({ name: "mine.png", mimeType: "image/png", buffer: Buffer.from(PNG, "base64") });
  await expect(portal.locator('[data-rich-text="body"] [role="textbox"] img[data-inline]')).toHaveCount(1);
  await portal.getByRole("button", { name: "Send message" }).click();
  await expect(portal.locator(".rich-text img")).toHaveCount(2);
  await context.close();

  await page.reload();
  await expect(page.locator(".rich-text img")).toHaveCount(2);
});

test("a picture in an internal note is not served to the requester", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const number = await newRequest(page, "E2E P420 Internal picture");

  await page.goto(`/requests/${number}?compose=note#composer`);
  const message = page.getByLabel("Message");
  await message.click();
  await page.keyboard.type("Serial number plate:");
  await pastePicture(message);
  await expect(page.locator('[data-rich-text="body"] [role="textbox"] img[data-inline]')).toHaveCount(1);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Note added.")).toBeVisible();
  const shown = page.locator(".rich-text img").first();
  await expect.poll(() => loaded(shown)).toBe(true);
  const src = (await shown.getAttribute("src"))!;
  expect((await page.request.get(src)).status()).toBe(200);

  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/requests/${number}`);
  await expect(portal.locator(".rich-text img")).toHaveCount(0);
  expect((await portal.request.get(src)).status()).toBe(404);
  await context.close();

  // Signed out, nobody gets it.
  const anonymous = await browser.newContext();
  expect((await anonymous.request.get(src, { maxRedirects: 0 })).status()).not.toBe(200);
  await anonymous.close();
});