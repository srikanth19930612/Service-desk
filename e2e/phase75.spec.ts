// Phase 75: the service request SLA picked on the form, and technicians left out of the
// requester list (Request settings).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const general = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Incident prefix") });

async function settings(page: Page, change: (form: ReturnType<typeof general>) => Promise<void>) {
  await page.goto("/admin/request-settings");
  await change(general(page));
  await general(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
}

test("a service request takes the SLA picked on the form", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await settings(page, (f) => f.getByLabel("Use the SLA selected by the user").check());
  try {
    await page.goto("/requests/new");
    await page.getByLabel("Template").selectOption({ label: "General service request" });
    await expect(page.getByRole("heading", { level: 1, name: "New service request" })).toBeVisible();
    const pick = page.getByLabel("SLA", { exact: true });
    const first = (await pick.locator("option").nth(1).textContent())!.trim();
    await pick.selectOption({ label: first });
    await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
    await page.getByLabel("Subject *").fill("E2E P75 Picked SLA");
    await page.getByRole("button", { name: "Create request" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "E2E P75 Picked SLA" })).toBeVisible();
    await expect(page.getByText(first, { exact: true }).first()).toBeVisible();
  } finally {
    await settings(page, (f) => f.getByLabel("Use condition based SLAs").check());
  }
});

test("technicians can be left out of the requester list", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await settings(page, (f) => f.getByLabel(/^Include technicians in the list of requesters/).uncheck());
  try {
    await page.goto("/requests/new");
    await page.getByRole("combobox", { name: "Requester" }).fill("E2E Tech");
    await expect(page.getByRole("option").filter({ hasText: "@" })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
    await expect(page.getByRole("option").filter({ hasText: "@" }).first()).toBeVisible();
  } finally {
    await settings(page, (f) => f.getByLabel(/^Include technicians in the list of requesters/).check());
  }
});
