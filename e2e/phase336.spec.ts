import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 336: the portal's edit form, refused because the request changed after it was opened (Phases
// 276 and 328), now names people as the portal's History does. The requester's own save from another
// tab is "by you"; it read "by E2E Requester", as the console names them. Global setup removes "E2E "
// records.

async function setEditOwn(admin: Page, value: "both" | "none") {
  await admin.goto("/admin/portal-settings");
  await admin.getByLabel("Requesters edit their open requests").selectOption(value);
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

test("the portal's refusal calls the requester's own change from another tab theirs", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const subject = `E2E P336 portal ${Date.now().toString(36).slice(-5)} Scanner`;
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setEditOwn(admin, "both");
  try {
    // A request raised for the E2E requester.
    await admin.goto("/requests/new");
    await admin.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await admin.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await admin.getByLabel("Subject *").fill(subject);
    await admin.getByRole("button", { name: "Create request" }).click();
    await expect(admin.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
    const number = admin.url().split("?")[0].split("/").pop()!;

    // The requester opens the edit form in one tab and types a new subject.
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/portal/requests/${number}/edit`);
    await page.getByLabel("Subject *").fill(`${subject} (A)`);

    // In another tab they save a different subject.
    const other = await page.context().newPage();
    await other.goto(`/portal/requests/${number}/edit`);
    await other.getByLabel("Subject *").fill(`${subject} (B)`);
    await other.getByRole("button", { name: "Save changes" }).click();
    await expect(other).toHaveURL(new RegExp(`/portal/requests/${number}$`), { timeout: 30_000 });
    await expect(other.getByRole("heading", { level: 1, name: `${subject} (B)` })).toBeVisible();
    await other.close();

    // The first tab's save is refused, naming their own change as theirs.
    await page.getByRole("button", { name: "Save changes" }).click();
    const box = page.getByRole("region", { name: "Changed since you opened this page" });
    await expect(box).toBeVisible({ timeout: 15_000 });
    await expect(box).toContainText(`Subject: changed to ${subject} (B) by you, `);
    await expect(box).not.toContainText("by E2E Requester");
    await expect(page.getByLabel("Subject *")).toHaveValue(`${subject} (A)`);
  } finally {
    await setEditOwn(admin, "none");
    await adminCtx.close();
  }
});
