// Phase 61: request editors.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asColleague = (page: Page) => signIn(page, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);

test("a requester names an editor, who fills in the details from the portal", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  try {
    // An admin puts the Editor field on a service template.
    await asAdmin(admin);
    await admin.goto("/admin/templates/new");
    await admin.getByLabel("Name", { exact: true }).fill("E2E P61 New starter kit");
    await admin.getByLabel("Kind", { exact: true }).selectOption("SERVICE_REQUEST");
    await admin.getByLabel("Editor field").selectOption("required");
    await admin.getByRole("button", { name: "Save" }).first().click();
    await admin.getByRole("link", { name: "E2E P61 New starter kit" }).click();
    await expect(admin.getByLabel("Editor field")).toHaveValue("required");
    const templateId = admin.url().split("/").pop()!.split("?")[0];

    // The requester raises it and names a colleague as the editor.
    await asRequester(page);
    await page.goto(`/portal/new/${templateId}`);
    await page.getByLabel("Subject *").fill("E2E P61 Kit for the new starter");
    await page.getByLabel("Editor *").selectOption({ label: "E2E Colleague" });
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText("Waiting for E2E Colleague to fill in the details.")).toBeVisible();
    const number = page.url().split("/").pop()!.split("?")[0];

    // The colleague finds it under Waiting for my update and fills it in once.
    const colleagueCtx = await browser.newContext();
    const colleague = await colleagueCtx.newPage();
    await asColleague(colleague);
    await colleague.goto("/portal/requests?tab=editor");
    await colleague.getByRole("link", { name: /E2E P61 Kit for the new starter/ }).click();
    const form = colleague.locator("[data-editor-update]");
    await form.getByLabel("Details").fill("E2E Laptop, headset and a badge for Room 4.");
    await form.getByRole("button", { name: "Update request" }).click();
    await expect(colleague.locator("[data-editor-update]")).toHaveCount(0);
    await colleagueCtx.close();

    // The technician side: no longer waiting, and the history says who updated it.
    await admin.goto(`/requests/${number}?tab=history`);
    await expect(admin.getByText("Updated by the editor").first()).toBeVisible();
    await admin.goto(`/requests/${number}`);
    await expect(admin.locator('[data-band="editor"]')).toHaveCount(0);
  } finally {
    await adminCtx.close();
  }
});
