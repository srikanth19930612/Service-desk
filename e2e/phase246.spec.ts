import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 246: the reference's Global variables (Setup > Developer space): a group of named values that
// webhook actions use as {{global.<group>.<name>}}; a webhook naming one that does not exist is refused.

async function newWebhook(page: Page, name: string, header: string) {
  await page.goto("/admin/custom-actions/new?kind=WEBHOOK");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("URL").fill("https://hooks.example.invalid/e2e");
  await page.getByRole("button", { name: "+ Add" }).first().click();
  await page.getByLabel("Headers name").fill("Authorization");
  await page.getByLabel("Headers value").fill(header);
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name, exact: true }).click();
}

test("a group of global variables, used by a webhook action", async ({ page }) => {
  test.setTimeout(180_000);
  const group = `E2EP246Vendor${Date.now().toString(36).slice(-5)}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/global-variables");
  await expect(page.getByRole("heading", { name: "Global variables" })).toBeVisible();

  // A new group: its name and its variables' names must read as placeholders.
  await page.getByRole("link", { name: "New group" }).click();
  await page.getByLabel("Name", { exact: true }).fill("has space");
  await page.getByLabel("Variable 1 name").fill("api_key");
  await page.getByLabel("Variable 1 value").fill("e2e-secret");
  await page.getByLabel("Variable 2 name").fill("API_KEY");
  await page.getByLabel("Variable 2 value").fill("again");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Start with a letter/)).toBeVisible();
  await expect(page.getByText('"API_KEY" is in the group twice.')).toBeVisible();

  await page.getByLabel("Name", { exact: true }).fill(group);
  await page.getByLabel("Description").fill("E2E vendor desk");
  await page.getByLabel("Variable 2 name").fill("region");
  await page.getByLabel("Variable 2 value").fill("eu");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/admin\/global-variables$/);
  const row = page.getByRole("row").filter({ hasText: group });
  await expect(row).toContainText(`{{global.${group}.api_key}}`);
  await expect(row).toContainText(`{{global.${group}.region}}`);

  // Opened again, an admin sees the values as typed.
  await row.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Variable 1 value")).toHaveValue("e2e-secret");
  await page.getByRole("link", { name: "Cancel" }).click();

  // A webhook naming a variable that does not exist is refused, not sent with an empty key.
  await newWebhook(page, `E2E P246 ${group} missing`, `Bearer {{global.${group}.nothere}}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Send a test" }).click();
  await expect(page.getByText(`The test call failed: There is no global variable global.${group}.nothere.`)).toBeVisible();

  // One naming a variable that exists goes out (and fails only at the made-up address).
  await newWebhook(page, `E2E P246 ${group} known`, `Bearer {{global.${group}.api_key}}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Send a test" }).click();
  await expect(page.getByText(/^The test call failed: /)).toBeVisible();
  await expect(page.getByText(/There is no global variable|cannot be read/)).toHaveCount(0);

  // Deleted with the group.
  await page.goto("/admin/global-variables");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Delete ${group}` }).click();
  await expect(page.getByRole("row").filter({ hasText: group })).toHaveCount(0);
});
