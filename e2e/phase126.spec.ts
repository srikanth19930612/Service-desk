// Phase 126: a requester's edit form carries the service's questions, answered again, and an
// attachment box; the request page shows the new answer and the file.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function setEditOwn(admin: Page, value: "both" | "none") {
  await admin.goto("/admin/portal-settings");
  await admin.getByLabel("Requesters edit their open requests").selectOption(value);
  await admin.getByRole("button", { name: "Save" }).first().click();
  await expect(admin.getByText("Settings saved.").first()).toBeVisible();
}

test("a requester changes an answer and adds a file on the edit form", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await setEditOwn(admin, "both");
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/catalog?q=install");
    await page.getByRole("link", { name: /Install software/ }).click();
    await page.getByLabel("Subject *").fill("E2E P126 Editor licence");
    await page.getByLabel("Software name and version *").fill("Editor 2");
    await page.getByLabel("Do you already have a licence? *").selectOption("yes");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText(/your request .* has been received/)).toBeVisible();

    await page.getByRole("group", { name: "Record actions" }).getByRole("link", { name: "Edit", exact: true }).click();
    await expect(page).toHaveURL(/\/portal\/requests\/\d+\/edit$/);
    await expect(page.getByLabel("Software name and version *")).toHaveValue("Editor 2");
    await expect(page.getByLabel("Do you already have a licence? *")).toHaveValue("yes");
    await page.getByLabel("Software name and version *").fill("Editor 3");
    await page.locator('input[type="file"]').setInputFiles({ name: "quote.txt", mimeType: "text/plain", buffer: Buffer.from("Quote for Editor 3") });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/portal\/requests\/\d+$/);
    await expect(page.getByText("Editor 3")).toBeVisible();
    await expect(page.getByRole("link", { name: "quote.txt" })).toBeVisible();
  } finally {
    await setEditOwn(admin, "none");
    await adminCtx.close();
  }
});
