import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 261: the reference's ad-hoc delegation of one approval: with it on, an approver hands a
// pending request approval to someone from My approvals, sees who has it, takes it back, and
// decides it. The setting is put back afterwards.

const AD_HOC = "Enable ad-hoc delegations for approvals";

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("/").pop()!.split("?")[0];
}

test("an approver delegates one approval, takes it back and decides it", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/delegation");
  const before = await page.getByLabel(AD_HOC).isChecked();
  const save = async (on: boolean) => {
    await page.goto("/admin/delegation");
    await page.getByLabel(AD_HOC).setChecked(on);
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText("Delegation settings saved.")).toBeVisible();
  };
  const subject = `E2E P261 ${Date.now().toString(36).slice(-5)} Docking station`;
  try {
    await save(true);
    const number = await newRequest(page, subject);
    await page.goto(`/requests/${number}?tab=approvals`);
    const stage1 = page.getByLabel("Stage 1 approvers");
    const me = await stage1.locator("option", { hasText: E2E_ADMIN_EMAIL }).getAttribute("value");
    await stage1.selectOption(me!);
    await page.getByRole("button", { name: "Send for approval" }).click();
    await expect(page.getByText("waiting for decisions")).toBeVisible();

    await page.goto("/approvals");
    const card = () => page.locator("div").filter({ hasText: subject }).filter({ has: page.getByLabel("Decision") }).last();
    await card().getByLabel("Delegate this approval to (email)").fill(E2E_EDITOR_EMAIL);
    await card().getByRole("button", { name: "Delegate" }).click();
    // The delegate form goes away once delegated, so the card shows it rather than a message.
    await expect(card().getByRole("button", { name: "Take back" })).toBeVisible();
    await page.reload();
    await expect(card().getByText(/Delegated to/)).toBeVisible();
    await expect(card().getByLabel("Delegate this approval to (email)")).toHaveCount(0);

    await card().getByRole("button", { name: "Take back" }).click();
    await expect(card().getByLabel("Delegate this approval to (email)")).toBeVisible();

    // Decided, so nothing is left waiting.
    await card().getByLabel("Decision").selectOption("APPROVED");
    await card().getByRole("button", { name: "Submit decision" }).click();
    // Decided, the card leaves the list (with its message). (The subject also shows elsewhere on the
    // page, in recent items, so only the list is looked at.)
    await expect(page.locator("main").getByText(subject)).toHaveCount(0);
  } finally {
    await save(before);
  }
});
