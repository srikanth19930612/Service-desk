// Phase 163: Setup > Sign in with Microsoft > Sync users from Entra. The dev server cannot reach
// a stand-in for Microsoft Graph, so the sync itself is in phase163.int.test.ts; this covers the
// settings (a group by its object ID, the switches) and "Sync now" refusing to run before the app
// is set up. The settings are put back at the end.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const syncForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Group (object ID)") });

test("an admin sets up the user sync from Entra", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/sign-in");
  await expect(page.getByRole("heading", { name: "Sync users from Entra" })).toBeVisible();
  const form = syncForm(page);
  const labels = { create: /Add Entra users who have no desk account/, update: /Update names, job titles/, leavers: /Turn off linked accounts/, daily: /Sync every night/ };
  const before = {
    group: await form.getByLabel("Group (object ID)").inputValue(),
    create: await form.getByLabel(labels.create).isChecked(),
    update: await form.getByLabel(labels.update).isChecked(),
    leavers: await form.getByLabel(labels.leavers).isChecked(),
    daily: await form.getByLabel(labels.daily).isChecked(),
  };
  const save = async () => {
    await syncForm(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Sync settings saved.")).toBeVisible();
  };
  try {
    await form.getByLabel("Group (object ID)").fill("Service desk users");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Enter the group's object ID (a GUID), or leave it empty for everyone.")).toBeVisible();

    await syncForm(page).getByLabel("Group (object ID)").fill("9A9A9A9A-1111-2222-3333-444444444444");
    await syncForm(page).getByLabel(labels.leavers).setChecked(true);
    await syncForm(page).getByLabel(labels.daily).setChecked(false);
    await save();
    await page.reload();
    await expect(syncForm(page).getByLabel("Group (object ID)")).toHaveValue("9a9a9a9a-1111-2222-3333-444444444444");
    await expect(syncForm(page).getByLabel(labels.leavers)).toBeChecked();

    // Without the app's tenant, ID and secret, "Sync now" says what is missing (unless set up).
    const hasSecret = (await page.getByText("Client secret kept").count()) > 0;
    if (!hasSecret) {
      await page.getByRole("button", { name: "Sync now" }).click();
      await expect(page.getByText("Fill in the tenant, the application and its secret above first.")).toBeVisible();
    }
  } finally {
    await page.goto("/admin/sign-in");
    const f = syncForm(page);
    await f.getByLabel("Group (object ID)").fill(before.group);
    await f.getByLabel(labels.create).setChecked(before.create);
    await f.getByLabel(labels.update).setChecked(before.update);
    await f.getByLabel(labels.leavers).setChecked(before.leavers);
    await f.getByLabel(labels.daily).setChecked(before.daily);
    await save();
  }
});
