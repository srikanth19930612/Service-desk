import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 169: the rich-text editor for descriptions, resolutions, replies, notes, solutions and
// announcements. The server keeps only the editor's tags and safe links.

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

/** The formatting toolbar of one editor (by the field's name). */
const toolbar = (page: Page, name: string) => page.locator(`[data-rich-text="${name}"]`).getByRole("toolbar", { name: "Formatting" });

async function startRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
}

test("a formatted description and reply reach the requester's portal as formatted", async ({ page, browser }) => {
  await asAdmin(page);
  await startRequest(page, "E2E P169 Printer jams");
  const description = page.getByLabel("Description");
  await description.click();
  await page.keyboard.type("The printer ");
  await toolbar(page, "description").getByRole("button", { name: "Bold" }).click();
  await page.keyboard.type("jams");
  await toolbar(page, "description").getByRole("button", { name: "Bold" }).click();
  await page.keyboard.type(" on floor 2.");
  await page.keyboard.press("Enter");
  await toolbar(page, "description").getByRole("button", { name: "Bulleted list" }).click();
  await page.keyboard.type("Tried a restart");
  await expect(toolbar(page, "description").getByRole("button", { name: "Bulleted list" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P169 Printer jams" })).toBeVisible();
  const number = page.url().match(/requests\/(\d+)/)![1];

  // The conversation shows the description with its formatting, every typed word kept.
  await expect(page.locator(".rich-text p", { hasText: "The printer jams on floor 2." })).toBeVisible();
  await expect(page.locator(".rich-text strong", { hasText: "jams" })).toBeVisible();
  await expect(page.locator(".rich-text li", { hasText: "Tried a restart" })).toBeVisible();

  // A reply with bold text and a link.
  await page.goto(`/requests/${number}?compose=reply#composer`);
  await page.getByLabel("Message").click();
  await page.keyboard.type("Please ");
  await toolbar(page, "body").getByRole("button", { name: "Bold" }).click();
  await page.keyboard.type("restart");
  await toolbar(page, "body").getByRole("button", { name: "Bold" }).click();
  await page.keyboard.type(" it and read ");
  await toolbar(page, "body").getByRole("button", { name: "Insert link" }).click();
  await page.getByLabel("Link address").fill("example.com/guide");
  await page.getByRole("button", { name: "Apply link" }).click();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Reply sent.")).toBeVisible();
  await expect(page.locator(".rich-text p", { hasText: "Please restart it and read example.com/guide" })).toBeVisible();
  await expect(page.locator(".rich-text strong", { hasText: "restart" })).toBeVisible();
  const consoleLink = page.locator(".rich-text a", { hasText: "example.com/guide" });
  await expect(consoleLink).toHaveAttribute("href", "https://example.com/guide");
  await expect(consoleLink).toHaveAttribute("rel", "noopener noreferrer nofollow");

  // The requester sees both, formatted, in the portal.
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/requests/${number}`);
  await expect(portal.locator(".rich-text strong", { hasText: "jams" }).first()).toBeVisible();
  await expect(portal.locator(".rich-text strong", { hasText: "restart" })).toBeVisible();
  await expect(portal.locator(".rich-text a", { hasText: "example.com/guide" })).toHaveAttribute("href", "https://example.com/guide");
  await context.close();
});

test("HTML posted around the editor is cleaned by the server", async ({ page }) => {
  await asAdmin(page);
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await startRequest(page, "E2E P169 Forged formatting");
  await page.getByLabel("Description").click();
  await page.keyboard.type("hi");
  // A forged form: the formatting field rewritten just before sending, as a script could.
  await page.locator('input[name="descriptionHtml"]').evaluate((el: HTMLInputElement) => {
    el.value = '<p>hi <strong>there</strong><img src="x" onerror="alert(1)"></p><script>alert(2)</script><p><a href="javascript:alert(3)">click</a></p>';
  });
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P169 Forged formatting" })).toBeVisible();
  const shown = page.locator(".rich-text", { hasText: "hi there" });
  await expect(shown.locator("strong", { hasText: "there" })).toBeVisible();
  await expect(shown.locator("img, script")).toHaveCount(0);
  await expect(shown.locator("a", { hasText: "click" })).not.toHaveAttribute("href", /.*/);
  expect(dialogs).toEqual([]);
});

test("a solution keeps its numbered steps", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/solutions/new");
  await page.getByLabel("Title").fill("E2E P169 Clear a paper jam");
  await page.getByLabel("Solution", { exact: true }).click();
  await toolbar(page, "content").getByRole("button", { name: "Numbered list" }).click();
  await page.keyboard.type("Open the front cover");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Pull the sheet out slowly");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P169 Clear a paper jam" })).toBeVisible();
  await expect(page.locator(".rich-text ol li")).toHaveText(["Open the front cover", "Pull the sheet out slowly"]);
});
