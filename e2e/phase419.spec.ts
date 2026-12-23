import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 419: a table pasted from a spreadsheet stays a table: in the editor, in the conversation
// and in the requester's portal. The server keeps its rows and cells and nothing of its look.

// What a spreadsheet puts on the clipboard, cut down.
const FROM_SHEET = `<table border=0 cellpadding=0 cellspacing=0 width=128 style='border-collapse:collapse;width:96pt'>
 <col width=64 span=2 style='width:48pt'>
 <tr height=20 style='height:15.0pt'><td height=20 width=64 style='height:15.0pt;width:48pt;font-weight:700'>Item</td><td width=64>Qty</td></tr>
 <tr height=20><td height=20><font color="red">Switch</font></td><td align=right>4</td></tr>
</table>`;

const toolbar = (page: Page, name: string, label = "Formatting") => page.locator(`[data-rich-text="${name}"]`).getByRole("toolbar", { name: label });

/** Pastes as a browser does: the clipboard's HTML and its plain text, on the editor itself. */
async function paste(editor: Locator, html: string, text: string) {
  await editor.evaluate(
    (el, [h, t]) => {
      const data = new DataTransfer();
      data.setData("text/html", h);
      data.setData("text/plain", t);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [html, text],
  );
}

test("a table pasted into a reply stays a table for the technician and the requester", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P419 Stock count");
  await page.getByLabel("Description").click();
  await page.keyboard.type("Please count the stock.");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P419 Stock count" })).toBeVisible();
  const number = page.url().match(/requests\/(\d+)/)![1];

  await page.goto(`/requests/${number}?compose=reply#composer`);
  const message = page.getByLabel("Message");
  await message.click();
  await page.keyboard.type("Here is the count:");
  await page.keyboard.press("Enter");
  await paste(message, FROM_SHEET, "Item\tQty\nSwitch\t4");

  // In the editor it is a table of two rows, and the table's own tools show while the caret is in it.
  const rows = page.locator('[data-rich-text="body"] table tr');
  await expect(rows).toHaveCount(2);
  await rows.nth(1).locator("td").nth(1).click();
  const tableTools = toolbar(page, "body", "Table");
  await expect(tableTools).toBeVisible();
  await tableTools.getByRole("button", { name: "Add a row below" }).click();
  await expect(rows).toHaveCount(3);
  await rows.nth(2).locator("td").first().click();
  await page.keyboard.type("Cable");
  await page.keyboard.press("Tab");
  await page.keyboard.type("12");

  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Reply sent.")).toBeVisible();

  // The conversation shows the table, with none of the spreadsheet's styles.
  const shown = page.locator(".rich-text table").filter({ hasText: "Switch" });
  await expect(shown.locator("tr")).toHaveCount(3);
  await expect(shown.locator("td", { hasText: "Cable" })).toBeVisible();
  await expect(shown.locator("td", { hasText: "12" })).toBeVisible();
  expect(await shown.evaluate((t) => t.outerHTML)).not.toMatch(/style=|width=|<font|<col/);

  // The requester sees the same table in the portal.
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/requests/${number}`);
  const theirs = portal.locator(".rich-text table").filter({ hasText: "Switch" });
  await expect(theirs.locator("tr")).toHaveCount(3);
  await expect(theirs.locator("td", { hasText: "Cable" })).toBeVisible();
  await context.close();
});

test("a table made with the toolbar keeps its heading row", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E P419 Port list");
  await page.getByLabel("Description").click();
  await page.keyboard.type("Ports in use:");
  await page.keyboard.press("Enter");
  await toolbar(page, "description").getByRole("button", { name: "Insert table" }).click();
  const rows = page.locator('[data-rich-text="description"] table tr');
  await expect(rows).toHaveCount(3);
  await rows.first().locator("th").first().click();
  await page.keyboard.type("Port");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Use");
  // One column too many: take it away.
  await rows.first().locator("th").nth(2).click();
  await toolbar(page, "description", "Table").getByRole("button", { name: "Remove this column" }).click();
  await expect(rows.first().locator("th")).toHaveCount(2);
  await rows.nth(1).locator("td").first().click();
  await page.keyboard.type("443");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Web");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P419 Port list" })).toBeVisible();

  const shown = page.locator(".rich-text table").filter({ hasText: "Port" });
  await expect(shown.locator("th", { hasText: "Port" })).toBeVisible();
  await expect(shown.locator("th", { hasText: "Use" })).toBeVisible();
  await expect(shown.locator("td", { hasText: "443" })).toBeVisible();
});