// Phase 122: a requester edits their own request on the template's requester view. The edit
// form shows the request's dates (never to be set), a read-only field with its value, and
// saves the fields the view lets the requester change.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function setEditOwn(admin: Page, value: "both" | "none") {
  await admin.goto("/admin/portal-settings");
  await admin.getByLabel("Requesters edit their open requests").selectOption(value);
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

test("a requester edits a request on the requester view, dates shown and read-only fields kept", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setEditOwn(admin, "both");
  // A template whose requester view shows the priority read-only and lets the requester pick the urgency.
  await admin.goto("/admin/templates/new");
  await admin.getByLabel("Name", { exact: true }).fill("E2E P122 Edit form");
  await admin.getByLabel("Requester section of Priority", { exact: true }).selectOption("1");
  await admin.getByLabel("Priority read-only for requesters", { exact: true }).check();
  await admin.getByLabel("Requester section of Urgency", { exact: true }).selectOption("1");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(admin).toHaveURL(/\/admin\/templates$/);
  await admin.getByRole("link", { name: "E2E P122 Edit form" }).click();
  await expect(admin).toHaveURL(/\/admin\/templates\/[^/?#]+$/);
  const templateId = admin.url().match(/templates\/([^/?#]+)/)![1];
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto(`/portal/new/${templateId}`);
    // The new form has no dates to show.
    await expect(page.getByLabel("Created date")).toHaveCount(0);
    await expect(page.locator("form section").filter({ hasNot: page.locator("input, select, textarea") })).toHaveCount(0);
    await page.getByLabel("Subject *").fill("E2E P122 Edit me");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page).toHaveURL(/\/portal\/requests\/\d+/);

    await page.getByRole("group", { name: "Record actions" }).getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(/\/portal\/requests\/\d+\/edit$/);
    await expect(page.getByLabel("Created date")).toBeDisabled();
    await expect(page.getByLabel("Created date")).not.toHaveValue("Not set");
    await expect(page.getByLabel("Completed time")).toHaveValue("Not yet completed");
    await expect(page.getByLabel("Priority")).toBeDisabled();
    await page.getByLabel("Urgency").selectOption({ index: 1 });
    const urgency = await page.getByLabel("Urgency").inputValue();
    await page.getByLabel("Subject *").fill("E2E P122 Edited");
    await page.getByLabel("Description").fill("Edited on the requester view.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/portal\/requests\/\d+$/);
    await expect(page.getByRole("heading", { level: 1, name: /E2E P122 Edited/ })).toBeVisible();
    // Back on the form, the choice stuck.
    await page.getByRole("group", { name: "Record actions" }).getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page.getByLabel("Urgency")).toHaveValue(urgency);
  } finally {
    await setEditOwn(admin, "none");
    await adminCtx.close();
  }
});
