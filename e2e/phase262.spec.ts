import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 262: ad-hoc delegation of one problem approval (Phase 261's, for problem, change and
// release approval levels): the approver hands it to a technician from My approvals, takes it back,
// hands it over again, and the technician decides it on their behalf; with the original approver
// kept out, the approver takes it back from "Your delegated approvals". The settings are put back afterwards.

const AD_HOC = "Enable ad-hoc delegations for approvals";
const ORIGINAL = "Allow the original approver to act on delegated approvals";

/** Sets the Delegation checkboxes given, and returns how they were. */
async function setDelegation(page: Page, values: Record<string, boolean>) {
  await page.goto("/admin/delegation");
  const was: Record<string, boolean> = {};
  for (const [label, on] of Object.entries(values)) {
    was[label] = await page.getByLabel(label).isChecked();
    await page.getByLabel(label).setChecked(on);
  }
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Delegation settings saved.")).toBeVisible();
  return was;
}

/** A new problem with one approval level sent to the signed-in admin; returns its path. */
async function problemWaitingOnMe(page: Page, title: string) {
  await page.goto("/problems/new");
  await page.getByLabel("Title").fill(title);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const path = new URL(page.url()).pathname;
  await page.goto(`${path}?tab=approvals`);
  await page.getByText("Add approval level", { exact: true }).click();
  await page.getByLabel("Approval level name").fill("Network leads");
  const approvers = page.getByLabel("Approvers");
  const me = await approvers.locator("option", { hasText: E2E_ADMIN_EMAIL }).getAttribute("value");
  await approvers.selectOption(me!);
  await page.getByRole("button", { name: "Save and send" }).click();
  await expect(page.getByText("Level 1: Network leads")).toBeVisible();
  return path;
}

/** The problem's card in My approvals: the innermost block with its link and its decision button. */
const cardOf = (page: Page, title: string) =>
  page
    .locator("div")
    .filter({ has: page.getByRole("link", { name: title }) })
    .filter({ has: page.getByRole("button", { name: "Submit decision" }) })
    .last();

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const titled = (what: string) => `E2E P262 ${Date.now().toString(36).slice(-5)} ${what}`;

test("a problem approver delegates one approval, takes it back, and the delegate decides it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const before = await setDelegation(page, { [AD_HOC]: true });
  const title = titled("Retire the old VPN");
  try {
    const path = await problemWaitingOnMe(page, title);
    await page.goto("/approvals");
    const card = cardOf(page, title);
    await card.getByLabel("Delegate this approval to (email)").fill(E2E_TECH_EMAIL);
    await card.getByRole("button", { name: "Delegate" }).click();
    // The delegate form goes away once delegated, so the card shows it rather than a message.
    await expect(card.getByRole("button", { name: "Take back" })).toBeVisible();
    await page.reload();
    await expect(card.getByText(/Delegated to/)).toBeVisible();
    await card.getByRole("button", { name: "Take back" }).click();
    await expect(card.getByLabel("Delegate this approval to (email)")).toBeVisible();
    await card.getByLabel("Delegate this approval to (email)").fill(E2E_TECH_EMAIL);
    await card.getByRole("button", { name: "Delegate" }).click();
    await expect(card.getByRole("button", { name: "Take back" })).toBeVisible();

    // The delegate finds it in their My approvals, on the approver's behalf, and decides it.
    const ctx = await browser.newContext();
    const tech = await ctx.newPage();
    await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
    await tech.goto("/approvals");
    const theirs = cardOf(tech, title);
    await expect(theirs.getByText(/On behalf of/)).toBeVisible();
    await expect(theirs.getByLabel("Delegate this approval to (email)")).toHaveCount(0);
    await theirs.getByLabel("Comment").fill("Approved for the approver.");
    await theirs.getByRole("button", { name: "Submit decision" }).click();
    // Decided, the card leaves the list (with its message). Recent items may still show the title.
    await expect(tech.locator("main").getByRole("link", { name: title })).toHaveCount(0);
    await ctx.close();

    await page.goto(`${path}?tab=approvals`);
    await expect(page.getByText("Approved for the approver.")).toBeVisible();
    await page.goto(`${path}?tab=history`);
    await expect(page.getByText("Approval taken back")).toBeVisible();
    await expect(page.getByText("Approval delegated").first()).toBeVisible();
  } finally {
    await setDelegation(page, before);
  }
});

test("with the original approver kept out, a delegated approval waits under Your delegated approvals, to take back", async ({ page }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  const before = await setDelegation(page, { [AD_HOC]: true, [ORIGINAL]: false });
  const title = titled("Renew the firewall licence");
  try {
    await problemWaitingOnMe(page, title);
    await page.goto("/approvals");
    await cardOf(page, title).getByLabel("Delegate this approval to (email)").fill(E2E_TECH_EMAIL);
    await cardOf(page, title).getByRole("button", { name: "Delegate" }).click();
    // No longer theirs to decide, it moves to "Your delegated approvals" with only Take back.
    const handed = page.getByRole("region", { name: "Your delegated approvals" });
    const card = handed.locator("div").filter({ has: page.getByRole("link", { name: title }) }).filter({ has: page.getByRole("button", { name: "Take back" }) }).last();
    await expect(card.getByText(/Delegated to/)).toBeVisible();
    await expect(card.getByRole("button", { name: "Submit decision" })).toHaveCount(0);
    await card.getByRole("button", { name: "Take back" }).click();
    // Back with the approver, who decides it, so nothing is left waiting.
    await expect(cardOf(page, title).getByLabel("Delegate this approval to (email)")).toBeVisible();
    await expect(handed.getByRole("link", { name: title })).toHaveCount(0);
    await cardOf(page, title).getByRole("button", { name: "Submit decision" }).click();
    await expect(page.locator("main").getByRole("link", { name: title })).toHaveCount(0);
  } finally {
    await setDelegation(page, before);
  }
});
