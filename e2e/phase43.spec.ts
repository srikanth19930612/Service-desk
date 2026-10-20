// Phase 43: announcement access levels and sharing, comments and followers.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
/** A comment as shown (not the text sitting in its hidden Edit form). */
const said = (page: Page, text: string) => page.getByRole("paragraph").filter({ hasText: text });

async function newAnnouncement(page: Page, title: string, access: "Private" | "Public" | "Shared", share?: (page: Page) => Promise<void>) {
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Message").fill(`${title}: details for everyone concerned.`);
  await page.getByLabel(access, { exact: true }).check();
  if (share) await share(page);
  await page.getByRole("button", { name: "Save" }).click();
}

test("a public announcement is discussed by technicians and a requester who follows it", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await newAnnouncement(page, "E2E P43 Printers replaced on Monday", "Public");
  await expect(page).toHaveURL(/admin\/announcements$/);

  // The Home list shows the reference's columns.
  await page.goto("/announcements");
  const row = page.getByRole("row").filter({ hasText: "E2E P43 Printers replaced on Monday" });
  await expect(row.getByRole("cell", { name: "Public", exact: true })).toBeVisible();
  await expect(row.getByText("Following:")).toBeVisible();
  await row.getByRole("link", { name: "E2E P43 Printers replaced on Monday" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P43 Printers replaced on Monday" })).toBeVisible();

  // A comment for requesters, and one kept to the desk.
  await page.getByRole("textbox", { name: "Comment" }).fill("Old toner cartridges go in the blue box.");
  await page.getByRole("checkbox", { name: "Show this comment to requesters" }).first().check();
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(page.getByText("Comment added.")).toBeVisible();
  await page.getByRole("textbox", { name: "Comment" }).first().fill("Vendor arrives at 07:00, keep the loading bay free.");
  await page.getByRole("button", { name: "Add comment" }).click();
  await expect(said(page, "Vendor arrives at 07:00")).toBeVisible();
  // Commenting follows it.
  await expect(page.getByRole("button", { name: /^Following/ })).toBeVisible();

  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await asRequester(requester);
  await requester.goto("/portal/announcements");
  await requester.getByRole("link", { name: "E2E P43 Printers replaced on Monday" }).click();
  await expect(said(requester, "Old toner cartridges go in the blue box.")).toBeVisible();
  await expect(said(requester, "Vendor arrives at 07:00")).toHaveCount(0);
  await requester.getByRole("button", { name: "Follow", exact: true }).click();
  await expect(requester.getByText("You are following this announcement.")).toBeVisible();
  await requester.getByRole("textbox", { name: "Comment" }).fill("Will the colour printer stay?");
  await requester.getByRole("button", { name: "Add comment" }).click();
  await expect(said(requester, "Will the colour printer stay?")).toBeVisible();
  // A requester cannot choose who sees their comment.
  await expect(requester.getByLabel("Show this comment to requesters")).toHaveCount(0);

  // The technician answers the requester; the reply is shown to requesters.
  await page.reload();
  const asked = page.getByRole("listitem").filter({ hasText: "Will the colour printer stay?" }).first();
  await asked.getByText("Reply", { exact: true }).click();
  await asked.getByRole("textbox", { name: "Comment" }).fill("Yes, it stays on floor 3.");
  await asked.getByRole("checkbox", { name: "Show this comment to requesters" }).check();
  await asked.getByRole("button", { name: "Add reply" }).click();
  await expect(page.getByText("Reply added.")).toBeVisible();
  // The question itself is still with the desk until a technician shows it.
  await asked.getByRole("button", { name: "Show to requesters" }).first().click();
  await expect(page.getByText("Requesters can see this comment.")).toBeVisible();

  await requester.reload();
  await expect(said(requester, "Yes, it stays on floor 3.")).toBeVisible();
  // The requester was told of the reply in their bell.
  await requester.goto("/portal/notifications");
  await expect(requester.getByText(/Announcement: E2E P43 Printers replaced on Monday/).first()).toBeVisible();
  await ctx.close();
});

test("private and shared announcements stay with the people they are for", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  await newAnnouncement(page, "E2E P43 Desk rota changes", "Private");
  await expect(page).toHaveURL(/admin\/announcements$/);

  // Shared needs someone to share with.
  await page.goto("/admin/announcements/new");
  await page.getByLabel("Title").fill("E2E P43 Group B handover");
  await page.getByLabel("Message").fill("Group B takes the night queue.");
  await page.getByLabel("Shared", { exact: true }).check();
  await expect(page.getByText("Share with")).toBeVisible();
  await page.getByLabel("All technicians").uncheck();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Pick who to share it with.")).toBeVisible();
  await page.getByLabel("E2E Group B").check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/admin\/announcements$/);
  const sharedHref = await page.getByRole("link", { name: "E2E P43 Group B handover" }).getAttribute("href");
  const sharedId = sharedHref!.split("/").pop();
  const privateHref = await page.getByRole("link", { name: "E2E P43 Desk rota changes" }).getAttribute("href");
  const privateId = privateHref!.split("/").pop();

  // The admin made it, so they read it; the technician (in Group A) does not.
  await page.goto(`/announcements/${sharedId}`);
  await expect(page.getByText("Shared with")).toBeVisible();
  const techCtx = await browser.newContext();
  const tech = await techCtx.newPage();
  await asTech(tech);
  expect((await tech.goto(`/announcements/${sharedId}`))?.status()).toBe(404);
  expect((await tech.goto(`/announcements/${privateId}`))?.status()).toBe(200);
  await techCtx.close();

  const reqCtx = await browser.newContext();
  const requester = await reqCtx.newPage();
  await asRequester(requester);
  expect((await requester.goto(`/portal/announcements/${privateId}`))?.status()).toBe(404);
  await requester.goto("/portal/announcements");
  await expect(requester.getByText("E2E P43 Desk rota changes")).toHaveCount(0);
  await reqCtx.close();
});
