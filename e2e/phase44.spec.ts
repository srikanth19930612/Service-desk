// Phase 44: problem approvals and the problem's conversations.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);

async function newProblem(page: Page, title: string) {
  await page.goto("/problems/new");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return new URL(page.url()).pathname;
}

test("a problem approval level is sent to an approver who approves it from My approvals", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  const path = await newProblem(page, "E2E P44 Replace the core router");
  await page.goto(`${path}?tab=approvals`);
  await expect(page.getByText("No approval configured.")).toBeVisible();
  await page.getByText("Add approval level", { exact: true }).click();
  await page.getByLabel("Approval level name").fill("Network leads");
  await page.getByLabel("Rule").selectOption({ label: "Anyone to approve" });
  await page.getByLabel("Approvers").selectOption({ label: `E2E Tech (${E2E_TECH_EMAIL})` });
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page.getByText("Approval level saved.")).toBeVisible();
  await expect(page.getByText("Level 1: Network leads")).toBeVisible();

  const ctx = await browser.newContext();
  const tech = await ctx.newPage();
  await asTech(tech);
  await tech.goto("/approvals");
  // The card: the innermost block holding both the problem's link and its decision button.
  const card = tech
    .locator("div")
    .filter({ has: tech.getByRole("link", { name: "E2E P44 Replace the core router" }) })
    .filter({ has: tech.getByRole("button", { name: "Submit decision" }) })
    .last();
  await expect(card.getByText("Network leads")).toBeVisible();
  await card.getByLabel("Comment").fill("Go ahead on Saturday.");
  await card.getByRole("button", { name: "Submit decision" }).click();
  // Decided: the card leaves the list (and its message with it).
  await expect(tech.getByRole("link", { name: "E2E P44 Replace the core router" })).toHaveCount(0);
  await ctx.close();

  await page.goto(`${path}?tab=approvals`);
  await expect(page.getByText("Go ahead on Saturday.")).toBeVisible();
  await expect(page.locator("dl, div").filter({ hasText: /^Approval status/ }).getByText("Approved", { exact: true }).first()).toBeVisible();
  await page.goto(`${path}?tab=history`);
  await expect(page.getByText("Approval level added")).toBeVisible();
});

test("a problem's conversations hold its notes and the notifications sent from it", async ({ page }) => {
  await asAdmin(page);
  const path = await newProblem(page, "E2E P44 Badge readers offline");
  await page.goto(`${path}?tab=conversations`);
  await expect(page.getByText("No data available.")).toBeVisible();

  // The tab's own buttons: since Phase 197 the problem's Actions also offer Send notification and Add note.
  await page.locator("#send-notification > summary").click();
  await page.getByLabel("To", { exact: true }).selectOption({ label: "These addresses" });
  await page.getByLabel("Addresses").fill("facilities@e2e.test");
  await page.getByLabel("Message").fill("Readers on floor 2 are offline; use the side door.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("Email queued for 1 person.")).toBeVisible();

  await page.locator("#add-note > summary").click();
  await page.getByLabel("Note", { exact: true }).fill("Vendor called, part ships tomorrow.");
  await page.getByRole("button", { name: "Save note" }).click();
  await page.reload();
  const timeline = page.getByRole("list").filter({ hasText: "Vendor called" });
  await expect(timeline.getByText("Readers on floor 2 are offline; use the side door.")).toBeVisible();
  await expect(timeline.getByText("To facilities@e2e.test")).toBeVisible();

  // Unticking Notes hides them.
  await page.getByRole("checkbox", { name: "Notes" }).uncheck();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Vendor called, part ships tomorrow.")).toHaveCount(0);
  await expect(page.getByText("Readers on floor 2 are offline; use the side door.")).toBeVisible();
});
