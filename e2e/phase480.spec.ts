// Phase 480: Setup > Sign in with Microsoft > Sync users from Entra: the switches for managers,
// departments and sites, and the preview of the next sync; and a person's office and address. The
// server cannot reach a stand-in for Microsoft here, so the sync and the preview's numbers are in
// phase480.int.test.ts. The settings are put back at the end.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

const syncForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Group (object ID)") });
const SWITCHES = [/Fill in Reports to from the manager/, /Make departments the desk does not have yet/, /Give a requester without a site the site/];

test("an admin switches on managers, departments and sites, and opens the preview", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/sign-in");
  const save = async () => {
    await syncForm(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Sync settings saved.")).toBeVisible({ timeout: 30_000 });
  };
  const daily = await syncForm(page).getByLabel(/Sync every night/).isChecked();
  const before = await Promise.all(SWITCHES.map((s) => syncForm(page).getByLabel(s).isChecked()));
  try {
    await syncForm(page).getByLabel(/Sync every night/).setChecked(false);
    for (const s of SWITCHES) await syncForm(page).getByLabel(s).setChecked(true);
    await save();
    await page.reload();
    for (const s of SWITCHES) await expect(syncForm(page).getByLabel(s)).toBeChecked();

    const hasSecret = (await page.getByText("Client secret kept").count()) > 0;
    await page.getByRole("link", { name: "Preview the next sync" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Preview the next sync" })).toBeVisible({ timeout: 30_000 });
    if (!hasSecret) await expect(page.getByText("Fill in the tenant, the application and its secret first.")).toBeVisible({ timeout: 30_000 });
  } finally {
    await page.goto("/admin/sign-in");
    for (const [i, s] of SWITCHES.entries()) await syncForm(page).getByLabel(s).setChecked(before[i]);
    await syncForm(page).getByLabel(/Sync every night/).setChecked(daily);
    await save();
  }
});

test("a person's office and address are kept on their page", async ({ page }) => {
  test.setTimeout(180_000);
  const tag = Date.now().toString(36).slice(-5);
  const email = `e2e-p480-${tag}${E2E_DOMAIN}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/users/new?type=REQUESTER");
  await page.getByLabel("Full name").fill(`E2E P480 Person ${tag}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Email an invitation to set a password").uncheck();
  const part = page.getByRole("group", { name: "Office and address" });
  await part.getByLabel("Office").fill("Block B, floor 2");
  await part.getByLabel("City").fill("Testville");
  await part.getByLabel("Other mail address").fill("not an address");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(part.getByText("Enter a valid email address.")).toBeVisible({ timeout: 30_000 });
  await part.getByLabel("Other mail address").fill(`other-${tag}${E2E_DOMAIN}`);
  await page.getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/type=REQUESTER&saved=/, { timeout: 30_000 });

  await page.goto(`/admin/users?type=REQUESTER&q=${tag}`);
  await page.getByRole("link", { name: `E2E P480 Person ${tag}` }).first().click();
  await expect(part.getByLabel("Office")).toHaveValue("Block B, floor 2", { timeout: 30_000 });
  await expect(part.getByLabel("City")).toHaveValue("Testville");
  await expect(part.getByLabel("Other mail address")).toHaveValue(`other-${tag}${E2E_DOMAIN}`);
  // Typed by hand here: nothing says it comes from Microsoft.
  await expect(part.getByText("This person comes from Microsoft")).toHaveCount(0);
});
