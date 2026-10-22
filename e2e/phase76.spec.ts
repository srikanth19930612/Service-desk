// Phase 76: Quick incident (Request settings), from the New menu and with Alt+Q.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function setQuick(page: Page, on: boolean) {
  await page.goto("/admin/request-settings");
  const form = page.locator("form").filter({ has: page.getByLabel("Incident prefix") });
  const box = form.getByLabel(/^Enable 'Quick incident'/);
  if (on) await box.check();
  else await box.uncheck();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
}

async function pickRequester(page: Page, dialog: ReturnType<Page["getByRole"]>) {
  await dialog.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await dialog.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
}

test("a technician raises a quick incident, or carries it to the full form", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setQuick(page, true);
  try {
    await page.goto("/requests");
    await page.getByRole("button", { name: "New", exact: true }).click();
    await page.getByRole("menuitem", { name: "Quick incident (Alt+Q)" }).click();
    const dialog = page.getByRole("dialog", { name: "Quick incident" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(dialog.getByText("Choose a requester.")).toBeVisible();
    await pickRequester(page, dialog);
    await dialog.getByLabel("Subject *").fill("E2E P76 Monitor flickers");
    await dialog.getByLabel("Description").fill("Since this morning.");
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E P76 Monitor flickers" })).toBeVisible();

    // Alt+Q opens it too; "Add more details" carries what was typed to the full form.
    await page.goto("/requests");
    await page.keyboard.press("Alt+KeyQ");
    await expect(dialog).toBeVisible();
    await pickRequester(page, dialog);
    await dialog.getByLabel("Subject *").fill("E2E P76 Keyboard missing keys");
    await dialog.getByRole("button", { name: "Add more details »" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "New incident" })).toBeVisible();
    await expect(page.getByLabel("Subject *")).toHaveValue("E2E P76 Keyboard missing keys");
  } finally {
    await setQuick(page, false);
  }
  await page.goto("/requests");
  await page.getByRole("button", { name: "New", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Quick incident (Alt+Q)" })).toHaveCount(0);
});
