// Phase 361: help on request forms. An administrator adds a text block to a template's requester
// view and to its technicians' form, and a help card to the template. A requester opens the
// portal's form for it: the block sits among the fields, the card is open under its title, collapses
// and opens again (mouse and keyboard), and the request is raised. A technician's new-request form
// shows its own block. Then the block is edited and moved, and block and card are removed again.
// The template is named per run; global setup removes "E2E " records.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

const shot = async (page: Page, name: string) => {
  if (process.env.P361_SHOTS) await page.screenshot({ path: `${process.env.P361_SHOTS}/p361-${name}.png`, fullPage: true });
};
/** The same, of the part of the page around `at`. */
const shotAt = async (page: Page, at: Locator, name: string) => {
  if (!process.env.P361_SHOTS) return;
  await at.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await page.screenshot({ path: `${process.env.P361_SHOTS}/p361-${name}.png` });
};

/** Whether `a` comes before `b` on the page. */
async function before(a: Locator, b: Locator) {
  const other = await b.elementHandle();
  return a.evaluate((el, o) => Boolean(o && el.compareDocumentPosition(o) & Node.DOCUMENT_POSITION_FOLLOWING), other);
}

test("a template's text block and help card show on the portal's form, and the request is raised", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const name = `E2E P361 Laptop help ${Date.now()}`;
  const NOTE = "Have the asset tag ready.\nIt is on the <b>underside</b>.";
  const HELP = "Check the cable first.\nThen tell us what you see.";
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // The administrator: a block for requesters after the subject, one for technicians, and the card.
  await page.goto("/admin/templates/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Requester heading of New text block 1", { exact: true }).fill("Before you start");
  await page.getByLabel("Requester text of New text block 1", { exact: true }).fill(NOTE);
  await page.getByLabel("Requester section of New text block 1", { exact: true }).selectOption("1");
  await page.getByLabel("Requester order of New text block 1", { exact: true }).fill("3");
  await page.getByLabel("Heading of New text block 1", { exact: true }).fill("For the desk");
  await page.getByLabel("Text of New text block 1", { exact: true }).fill("Check the warranty before you assign this.");
  await page.getByLabel("Section of New text block 1", { exact: true }).selectOption("4");
  // A second new block with words but no section is refused, and nothing typed is lost.
  await page.getByLabel("Requester text of New text block 2", { exact: true }).fill("Left without a section");
  await page.getByLabel("Help card title").fill("Before you ask");
  await page.getByLabel("Help card text").fill(HELP);
  await shot(page, "1-designer-new");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Choose a section for this text block, or clear its text.")).toBeVisible();
  await expect(page.getByLabel("Requester text of New text block 1", { exact: true })).toHaveValue(NOTE);
  await page.getByLabel("Requester text of New text block 2", { exact: true }).fill("");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/templates\/[^/?#]+$/);
  const templateId = page.url().match(/templates\/([^/?#]+)/)![1];
  // The saved blocks are rows of their designers now, with their words.
  await expect(page.getByLabel("Requester heading of Text block 1", { exact: true })).toHaveValue("Before you start");
  await expect(page.getByLabel("Requester text of Text block 1", { exact: true })).toHaveValue(NOTE);
  await expect(page.getByLabel("Heading of Text block 1", { exact: true })).toHaveValue("For the desk");
  await expect(page.getByLabel("Help card title")).toHaveValue("Before you ask");
  await expect(page.getByLabel("Help card text")).toHaveValue(HELP);
  await shot(page, "2-designer-saved");
  await shotAt(page, page.getByLabel("Heading of Text block 1", { exact: true }), "2a-designer-form-block");
  await shotAt(page, page.getByLabel("Help card title"), "2b-designer-help-card");
  await shotAt(page, page.getByLabel("Requester heading of Text block 1", { exact: true }), "2c-designer-requester-block");
  await shotAt(page, page.getByLabel("Requester heading of New text block 1", { exact: true }), "2d-designer-requester-new");

  // The requester's form.
  const context = await browser.newContext();
  const portal = await context.newPage();
  // What the browser reports while the form is drawn (duplicate keys, a page drawn differently on the server).
  const complaints: string[] = [];
  portal.on("console", (m) => {
    if (m.type() === "error" && /same key|hydrat/i.test(m.text())) complaints.push(m.text());
  });
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await portal.goto(`/portal/new/${templateId}`);
  const card = portal.locator("[data-help-card]");
  const toggle = card.getByRole("button", { name: "Before you ask" });
  const body = card.getByText("Check the cable first.");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(body).toBeVisible();
  // Line breaks are kept; the card sits above the form.
  expect(await body.evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("pre-line");
  expect(await body.evaluate((el) => el.textContent)).toBe(HELP);
  expect(await before(card, portal.getByLabel("Subject *"))).toBe(true);

  const block = portal.locator("form [data-text-block]");
  await expect(block).toHaveCount(1);
  await expect(block.getByRole("heading", { name: "Before you start" })).toBeVisible();
  // Plain text: the tag is shown as typed, never drawn.
  await expect(block.getByText("It is on the <b>underside</b>.")).toBeVisible();
  await expect(block.locator("b")).toHaveCount(0);
  expect(await block.locator("p").evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("pre-line");
  // Among the fields: after the subject, before the description.
  expect(await before(portal.getByLabel("Subject *"), block)).toBe(true);
  expect(await before(block, portal.getByLabel("Description"))).toBe(true);
  // The technicians' block is not the requester's.
  await expect(portal.getByText("For the desk")).toHaveCount(0);
  await shot(portal, "3-portal-open");
  expect(complaints).toEqual([]);

  // Collapsed and opened again, by mouse and by keyboard.
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false", { timeout: 2000 });
  }).toPass();
  await expect(body).toBeHidden();
  await expect(toggle).toBeVisible();
  await shot(portal, "4-portal-collapsed");
  await toggle.focus();
  await portal.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(body).toBeVisible();
  await portal.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(body).toBeVisible();

  // The request is raised as before.
  const subject = `E2E P361 Screen is black ${Date.now()}`;
  await portal.getByLabel("Subject *").fill(subject);
  await portal.getByLabel("Description").fill("Since this morning.");
  await portal.getByRole("button", { name: "Submit request" }).click();
  await expect(portal).toHaveURL(/\/portal\/requests\/\d+/);
  await expect(portal.getByRole("heading", { level: 1, name: new RegExp(subject) })).toBeVisible();
  const number = portal.url().match(/requests\/(\d+)/)![1];
  // The request's page shows neither block nor card.
  await expect(portal.locator("[data-text-block], [data-help-card]")).toHaveCount(0);

  // A technician's new-request form shows the technicians' block, and no help card.
  await page.goto("/requests/new");
  await pickTemplate(page, name);
  const deskBlock = page.locator("form [data-text-block]");
  await expect(deskBlock).toHaveCount(1);
  await expect(deskBlock.getByRole("heading", { name: "For the desk" })).toBeVisible();
  await expect(deskBlock.getByText("Check the warranty before you assign this.")).toBeVisible();
  await expect(page.locator("[data-help-card]")).toHaveCount(0);
  await shot(page, "5-console-new");
  // The request raised in the portal opens for the technician as any other.
  await page.goto(`/requests/${number}`);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(subject) })).toBeVisible();
  await expect(page.locator("[data-text-block]")).toHaveCount(0);
  // Its edit form is the technicians' form again, block included.
  await page.goto(`/requests/${number}/edit`);
  await expect(page.locator("form [data-text-block]").getByRole("heading", { name: "For the desk" })).toBeVisible();

  // Edited and moved below the description.
  await page.goto(`/admin/templates/${templateId}`);
  await page.getByLabel("Requester heading of Text block 1", { exact: true }).fill("One more thing");
  await page.getByLabel("Requester order of Text block 1", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await portal.goto(`/portal/new/${templateId}`);
  await expect(block.getByRole("heading", { name: "One more thing" })).toBeVisible();
  expect(await before(portal.getByLabel("Description"), block)).toBe(true);

  // Removed, and the card cleared: the form is the plain one again.
  await page.goto(`/admin/templates/${templateId}`);
  await page.getByLabel("Remove Text block 1 for requesters", { exact: true }).check();
  await page.getByLabel("Help card title").fill("");
  await page.getByLabel("Help card text").fill("");
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page).toHaveURL(/\/admin\/templates$/);
  await portal.goto(`/portal/new/${templateId}`);
  await expect(portal.getByLabel("Subject *")).toBeVisible();
  await expect(portal.locator("[data-text-block], [data-help-card]")).toHaveCount(0);
  await context.close();
});
