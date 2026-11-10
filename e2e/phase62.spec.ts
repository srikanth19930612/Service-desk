// Phase 62: a technician changes a service request's resources; the new list views.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

test("a technician changes the answers of a service request", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asRequester(page);
  await page.goto("/portal/catalog?q=E2E%20P62");
  await page.getByRole("link", { name: /E2E P62 Laptop request/ }).first().click();
  await page.getByLabel("Laptop model *").selectOption("Small");
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText(/has been received/)).toBeVisible();
  const number = page.url().split("/").pop()!.split("?")[0];

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  try {
    await asAdmin(admin);
    await admin.goto(`/requests/${number}?tab=details`);
    await admin.locator('[data-item="resources"] summary').click();
    await expect(admin.getByLabel("Laptop model *")).toHaveValue("Small");
    await admin.getByLabel("Laptop model *").selectOption("Large");
    await admin.getByLabel("Anything else").fill("E2E with a docking station");
    await admin.getByRole("button", { name: "Save resources" }).click();
    await expect(admin.getByText("Resources saved.")).toBeVisible();
    await admin.goto(`/requests/${number}?tab=details`);
    await expect(admin.getByText("E2E with a docking station")).toBeVisible();
    await admin.goto(`/requests/${number}?tab=history`);
    await expect(admin.getByText("Resources updated").first()).toBeVisible();

    // The new views are offered in the request list's view menu.
    await admin.goto("/requests");
    await admin.locator("summary", { hasText: "Open requests" }).first().click();
    await expect(admin.getByRole("link", { name: "Cancel flag raised" })).toBeVisible();
    await expect(admin.getByRole("link", { name: "Waiting for the editor" })).toBeVisible();
  } finally {
    await adminCtx.close();
  }
});
