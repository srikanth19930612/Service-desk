// Phase 159: the mail servers set in Setup > Mail server settings: tested as typed, saved with the
// password sealed, the saved password kept only for the same server, and forgotten again with
// "Use the server configuration". The success path needs the local test mail server
// (docker-compose.mail.yml, see docs/LOCAL-MAIL.md) on 127.0.0.1:3025 and 3143. Each test puts
// the server configuration's servers back first and last.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const shots = process.env.P159_SHOTS;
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

async function fill(form: ReturnType<typeof out>, values: Record<string, string>) {
  for (const [label, value] of Object.entries(values)) {
    const field = form.getByLabel(label, { exact: true });
    if (label === "Security") await field.selectOption({ label: value });
    else await field.fill(value);
  }
}

test("a refused server is reported and nothing is saved", async ({ page }) => {
  // The test mail server is on this computer, which a production build refuses.
  test.skip(process.env.E2E_DEV !== "1", "Run it against the dev server: E2E_DEV=1");
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await useServerConfiguration(page);
  await fill(out(page), { "Server name or IP address": "127.0.0.1", Port: "1", Security: "None", "User name": "", "Email address": "support@servicedesk.test" });
  await out(page).getByRole("button", { name: "Test connection" }).click();
  await expect(out(page).getByRole("alert")).toContainText("Outgoing: failed");
  await expect(out(page).getByRole("button", { name: "Use the server configuration" })).toHaveCount(0);
  // A port out of range is caught before any connection.
  await fill(out(page), { Port: "70000" });
  await out(page).getByRole("button", { name: "Save" }).click();
  await expect(out(page).getByText("Enter a port from 1 to 65535.")).toBeVisible();
});

test("an admin sets both servers on the page, and the saved password stays with its server", async ({ page }) => {
  // The test mail server is on this computer, which a production build refuses.
  test.skip(process.env.E2E_DEV !== "1", "Run it against the dev server: E2E_DEV=1");
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await useServerConfiguration(page);

  // Outgoing: the local test server takes mail without signing in.
  await fill(out(page), { "Server name or IP address": "127.0.0.1", Port: "3025", Security: "None", "User name": "", "Email address": "support@servicedesk.test" });
  await out(page).getByRole("button", { name: "Test connection" }).click();
  await expect(out(page).getByRole("status")).toContainText("Outgoing: signed in to 127.0.0.1:3025. Nothing was saved.");
  await out(page).getByRole("button", { name: "Save" }).click();
  await expect(out(page).getByRole("button", { name: "Use the server configuration" })).toBeVisible();
  await expect(page.getByText("Saved here")).toHaveCount(1);

  // Incoming: signs in with a password, which is sealed and never shown again.
  await fill(inc(page), { "Server name or IP address": "127.0.0.1", Port: "3143", Security: "None", "User name": "support@servicedesk.test", Password: "e2e-local-only", Folder: "INBOX" });
  await inc(page).getByRole("button", { name: "Save" }).click();
  await expect(inc(page).getByRole("button", { name: "Use the server configuration" })).toBeVisible();
  await expect(page.getByText("Saved here")).toHaveCount(2);
  await expect(inc(page).getByLabel("Password", { exact: true })).toHaveValue("");
  await expect(inc(page)).toContainText("Leave it empty to keep it");
  if (shots) await page.screenshot({ path: `${shots}/p159-saved.png`, fullPage: true });

  // Same server, password left empty: the saved one is used.
  await inc(page).getByRole("button", { name: "Test connection" }).click();
  await expect(inc(page).getByRole("status")).toContainText("Incoming: signed in to 127.0.0.1:3143");
  // Another server: the saved password is not sent to it.
  await fill(inc(page), { "Server name or IP address": "localhost" });
  await inc(page).getByRole("button", { name: "Test connection" }).click();
  await expect(inc(page).getByRole("alert")).toHaveText("Enter the password again: the server, port, security or user name changed.");
  // What was typed stays, for correcting.
  await expect(inc(page).getByLabel("Server name or IP address")).toHaveValue("localhost");

  // The page-wide check uses the saved servers.
  await page.getByRole("button", { name: "Test connection" }).first().click();
  await expect(page.getByText(/Outgoing: signed in to 127\.0\.0\.1\. Incoming: signed in to 127\.0\.0\.1/)).toBeVisible();

  await useServerConfiguration(page);
  await expect(page.getByText("Saved here")).toHaveCount(0);
});
