// Phase 160: Microsoft 365 on Setup > Mail server settings. The dev server cannot be pointed at a
// stand-in for Microsoft, so this covers the form (the Graph traffic is tested in
// phase160.int.test.ts): the server type switches the fields, the required fields are asked for,
// a saved client secret is never shown again and is not reused for another tenant, app or
// mailbox (refused before any connection), and "Use the server configuration" forgets it all.
// Each test puts the server configuration's servers back first and last.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const shots = process.env.P160_SHOTS;
const out = (page: Page) => page.getByRole("form", { name: "Outgoing server" });
const inc = (page: Page) => page.getByRole("form", { name: "Incoming server" });

async function useServerConfiguration(page: Page) {
  await page.goto("/admin/mail-server");
  for (const form of [out(page), inc(page)]) {
    const clear = form.getByRole("button", { name: "Use the server configuration" });
    if (await clear.count()) {
      page.once("dialog", (d) => void d.accept());
      await clear.click();
      await expect(form.getByRole("button", { name: "Use the server configuration" })).toHaveCount(0);
    }
  }
}

test("an admin sets Microsoft 365 for sending, and its secret stays with its app", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await useServerConfiguration(page);
  const form = out(page);

  // The server type switches the fields.
  await expect(form.getByLabel("Server name or IP address")).toBeVisible();
  await form.getByLabel("Server type").selectOption({ label: "Microsoft 365" });
  await expect(form.getByLabel("Server name or IP address")).toHaveCount(0);
  for (const label of ["Directory (tenant) ID", "Application (client) ID", "Client secret", "Mailbox"]) await expect(form.getByLabel(label, { exact: true })).toBeVisible();

  // What it needs is asked for.
  await form.getByLabel("Mailbox", { exact: true }).fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Enter the directory (tenant) ID or the tenant's domain.")).toBeVisible();
  await expect(form.getByText("Enter the application (client) ID, as Entra shows it.")).toBeVisible();
  await expect(form.getByText("Enter the mailbox's email address.")).toBeVisible();

  await form.getByLabel("Directory (tenant) ID").fill("contoso.onmicrosoft.com");
  await form.getByLabel("Application (client) ID").fill("11111111-2222-3333-4444-555555555555");
  await form.getByLabel("Client secret").fill("e2e-not-a-real-secret");
  await form.getByLabel("Mailbox", { exact: true }).fill("helpdesk@contoso.test");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByRole("button", { name: "Use the server configuration" })).toBeVisible();
  await expect(page.locator("dl")).toContainText("Sends as helpdesk@contoso.test");
  await expect(page.locator("dl")).toContainText("Saved here");
  await expect(page.locator("dl")).toContainText("helpdesk@contoso.test");

  // Never shown again; kept when left empty.
  await expect(out(page).getByLabel("Server type")).toHaveValue("graph");
  await expect(out(page).getByLabel("Client secret")).toHaveValue("");
  await expect(out(page)).toContainText("Saved. Leave it empty to keep it");
  if (shots) await page.screenshot({ path: `${shots}/p160-saved.png`, fullPage: true });

  // Another tenant: the saved secret is not sent there.
  await out(page).getByLabel("Directory (tenant) ID").fill("fabrikam.onmicrosoft.com");
  await out(page).getByRole("button", { name: "Test connection" }).click();
  await expect(out(page).getByRole("alert")).toHaveText("Enter the client secret again: the tenant, application or mailbox changed.");

  // Back to an SMTP server, the secret is no password.
  await out(page).getByLabel("Server type").selectOption({ label: "SMTP server" });
  await expect(out(page)).not.toContainText("Saved. Leave it empty to keep it");

  await useServerConfiguration(page);
  await expect(page.locator("dl")).not.toContainText("Sends as");
});

test("Microsoft 365 for reading asks for its folder", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await useServerConfiguration(page);
  const form = inc(page);
  await form.getByLabel("Server type").selectOption({ label: "Microsoft 365" });
  await expect(form.getByLabel("Folder")).toHaveValue("Inbox");
  await form.getByLabel("Folder").fill("");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Enter the folder to read, such as Inbox.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Use the server configuration" })).toHaveCount(0);
});
