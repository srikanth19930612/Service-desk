// Phase 60: Need more info on request approvals, and @mentions in request notes.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asTech = (page: Page) => signIn(page, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return page.url().split("/").pop()!.split("?")[0];
}

test("an approver asks for more information, the requester answers in the portal, the approver approves", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  try {
    await asAdmin(admin);
    const number = await newRequest(admin, "E2E P60 New monitor");
    await admin.goto(`/requests/${number}?tab=approvals`);
    await admin.getByLabel("Stage 1 approvers").selectOption({ label: "E2E Tech (e2e-tech@e2e.test)" });
    await admin.getByRole("button", { name: "Send for approval" }).click();
    await expect(admin.getByText("waiting for decisions")).toBeVisible();

    const techCtx = await browser.newContext();
    const tech = await techCtx.newPage();
    await asTech(tech);
    await tech.goto("/approvals");
    // The innermost box holding both this request's title and a decision form: its card.
    const card = () => tech.locator("div").filter({ hasText: "E2E P60 New monitor" }).filter({ has: tech.getByLabel("Decision") }).last();
    await card().getByLabel("Decision").selectOption("NEED_INFO");
    await card().getByLabel("Comment").fill("E2E Which size do you need?");
    await card().getByRole("button", { name: "Submit decision" }).click();
    await expect(tech.getByText("Question sent to the requester.")).toBeVisible();
    await expect(card().getByText("Waiting for the requester's answer.")).toBeVisible();

    await asRequester(page);
    await page.goto(`/portal/requests/${number}`);
    const ask = page.locator("[data-need-info]");
    await expect(ask).toContainText("E2E Which size do you need?");
    await ask.getByLabel("Your answer").fill("E2E The 27 inch one.");
    await ask.getByRole("button", { name: "Send answer" }).click();
    await expect(page.locator("[data-need-info]")).toHaveCount(0);

    await tech.goto("/approvals");
    await expect(card().getByText("E2E The 27 inch one.")).toBeVisible();
    await card().getByRole("button", { name: "Submit decision" }).click();
    // Decided: the approval leaves the pending list.
    await expect(tech.getByText("E2E P60 New monitor")).toHaveCount(0);
    await techCtx.close();

    await admin.goto(`/requests/${number}?tab=history`);
    await expect(admin.getByText("More information asked of the requester").first()).toBeVisible();
    await expect(admin.getByText("Requester answered").first()).toBeVisible();
  } finally {
    await adminCtx.close();
  }
});

test("a note mentions a technician picked with @", async ({ page }) => {
  await asAdmin(page);
  const number = await newRequest(page, "E2E P60 Mention");
  // E2E Tech sees the requests of E2E Group A.
  await page.locator("summary", { hasText: "Assign" }).click();
  await page.locator("#assign-group").selectOption({ label: "E2E Group A" });
  await page.getByRole("button", { name: "Assign", exact: true }).click();
  await expect(page.getByText("Updated.")).toBeVisible();
  await page.goto(`/requests/${number}?compose=note#composer`);
  const box = page.getByRole("textbox", { name: "Message" });
  await box.click();
  await box.pressSequentially("E2E please look @E2E T");
  await expect(page.getByRole("listbox", { name: "People to mention" }).getByRole("option", { name: "E2E Tech", exact: true })).toBeVisible();
  await box.press("Enter");
  await box.pressSequentially("at the cable.");
  // A rich-text editor since Phase 169: the mention reads as the server's @[Name] token.
  await expect(box).toHaveText("E2E please look @[E2E Tech] at the cable.");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Note added.")).toBeVisible();
  await expect(page.locator("[data-mention]", { hasText: "@E2E Tech" })).toBeVisible();
});
