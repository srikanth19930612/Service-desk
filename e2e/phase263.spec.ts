import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 263: a change manager delegates an approval within their module. The admin manages a change
// whose approval waits on the E2E technician, delegates it from the Stages tab to the E2E editor, who
// decides it on the technician's behalf; the history shows both. The setting is put back afterwards.

const AD_HOC = "Enable ad-hoc delegations for approvals";

async function setAdHoc(page: Page, on: boolean) {
  await page.goto("/admin/delegation");
  const was = await page.getByLabel(AD_HOC).isChecked();
  await page.getByLabel(AD_HOC).setChecked(on);
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByText("Delegation settings saved.")).toBeVisible();
  return was;
}

test("a change manager delegates the technician's approval from the Stages tab, and the delegate decides it", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const before = await setAdHoc(page, true);
  const title = `E2E P263 ${Date.now().toString(36).slice(-5)} Move the print server`;
  try {
    await page.goto("/changes/new");
    await page.getByLabel("Title", { exact: true }).fill(title);
    await page.getByLabel("Change manager", { exact: true }).selectOption({ label: "E2E Admin" });
    await page.getByRole("button", { name: "Create change" }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    const url = page.url().split("?")[0];

    await page.goto(`${url}?tab=stages`);
    const approvals = page.getByRole("region", { name: "Submission approvals" });
    await approvals.locator("summary").filter({ hasText: "Add approval level" }).click();
    await approvals.getByLabel("Approval level name").fill("Facilities");
    await approvals.getByLabel("Approvers").selectOption([{ label: `E2E Tech (${E2E_TECH_EMAIL})` }]);
    await approvals.getByRole("button", { name: "Save and send" }).click();
    await expect(page.getByText("Approval level saved.")).toBeVisible();

    // As the change manager, the admin hands the technician's approval to the editor.
    await approvals.getByLabel("Delegate this approval to (email)").fill(E2E_EDITOR_EMAIL);
    await approvals.getByRole("button", { name: "Delegate" }).click();
    // The form goes away once delegated, so the stage shows it rather than a message.
    await expect(approvals.getByRole("button", { name: "Take back E2E Tech's approval" })).toBeVisible();
    await expect(approvals.getByText("Delegated to E2E Editor")).toBeVisible();

    // The editor finds it in My approvals, on the technician's behalf, and decides it.
    const ctx = await browser.newContext();
    const editor = await ctx.newPage();
    await signIn(editor, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
    await editor.goto("/approvals");
    const card = editor
      .locator("div")
      .filter({ has: editor.getByRole("link", { name: title }) })
      .filter({ has: editor.getByRole("button", { name: "Submit decision" }) })
      .last();
    await expect(card.getByText(/On behalf of/)).toBeVisible();
    await card.getByLabel("Comment").fill("Approved for E2E Tech.");
    await card.getByRole("button", { name: "Submit decision" }).click();
    // Decided, the card leaves the list (with its message). Recent items may still show the title.
    await expect(editor.locator("main").getByRole("link", { name: title })).toHaveCount(0);
    await ctx.close();

    await page.goto(`${url}?tab=history`);
    // The history entry's label (the words appear more than once on the page).
    await expect(page.getByText("Approval delegated", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Approved", { exact: true }).first()).toBeVisible();
  } finally {
    await setAdHoc(page, before);
  }
});
