// Phase 111: the requester layout's Tasks, Checklists, Reminders, Announcements and History
// tabs, and tabs under More. Setup shows Tasks and puts History under More; the requester's
// request page follows; put back.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function reset(page: Page) {
  await page.goto("/admin/request-layout");
  const button = page.getByRole("button", { name: "Back to the standard requester layout" });
  if (await button.count()) {
    page.once("dialog", (d) => d.accept());
    await button.click();
    await expect(button).toHaveCount(0);
  }
}

test("the requester layout adds tabs, some under More, to the portal's request page", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const context = await browser.newContext();
  const portal = await context.newPage();
  await signIn(portal, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  const openOwn = async () => {
    await portal.goto("/portal/requests");
    await portal.getByRole("link", { name: "E2E needs approval" }).first().click();
    await expect(portal.getByRole("heading", { level: 1, name: "E2E needs approval" })).toBeVisible();
  };
  const sections = portal.getByRole("navigation", { name: "Sections" });
  try {
    await page.goto("/admin/request-layout");
    await page.getByLabel("Show the Tasks tab to requesters").check();
    await page.getByLabel("Show the History tab to requesters").check();
    await page.getByLabel("Put the History tab under More for requesters").check();
    await page.getByRole("button", { name: "Save requester layout" }).click();
    await expect(page.getByText("Requester layout saved.")).toBeVisible();

    await openOwn();
    await sections.getByRole("link", { name: "Tasks", exact: true }).click();
    await expect(portal).toHaveURL(/tab=tasks/);
    await expect(portal.getByRole("heading", { level: 2, name: "Tasks" })).toBeVisible();

    // History sits under More, and the menu names it once chosen.
    await expect(sections.getByRole("link", { name: "History", exact: true })).toBeHidden();
    await sections.getByLabel("More tabs").click();
    await sections.getByRole("link", { name: "History", exact: true }).click();
    await expect(portal).toHaveURL(/tab=history/);
    await expect(portal.getByRole("heading", { level: 2, name: "History" })).toBeVisible();
    await expect(sections.getByLabel("More tabs")).toHaveText("History");
  } finally {
    await reset(page);
  }

  // Today's tabs again.
  await openOwn();
  await expect(sections.getByRole("link", { name: "Tasks", exact: true })).toHaveCount(0);
  await expect(sections.getByLabel("More tabs")).toHaveCount(0);
  await context.close();
});
