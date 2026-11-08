// Phase 161: security hardening. A webhook is refused for internal network addresses, and its
// header values (sealed in the database) read back on the action's page; Setup > Mail server
// settings keeps the sender check and the trusted mail server. Settings are restored afterwards.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const replyForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Reply back name") });

test("a webhook cannot call the internal network, and its header reads back after saving", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-actions/new?kind=WEBHOOK");
  await page.getByLabel("Name", { exact: true }).fill("E2E P161 hook");
  await page.getByLabel("URL").fill("http://192.168.10.20/hook");
  await page.getByRole("button", { name: "+ Add" }).first().click();
  await page.getByLabel("Headers name").fill("X-Api-Key");
  await page.getByLabel("Headers value").fill("e2e-not-a-real-key");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Webhooks cannot call an internal network address/)).toBeVisible();
  await page.getByLabel("URL").fill("http://[::ffff:127.0.0.1]/hook");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Webhooks cannot call this server's own address.")).toBeVisible();

  await page.getByLabel("URL").fill("https://hooks.example.invalid/p161");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "E2E P161 hook" }).click();
  await expect(page.getByLabel("Headers value")).toHaveValue("e2e-not-a-real-key");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("link", { name: "E2E P161 hook" })).toHaveCount(0);
});

test("the sender check and the trusted mail server are kept", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/mail-server");
  const check = page.getByLabel("Check senders");
  const server = page.getByLabel("Trusted mail server");
  await expect(check).toHaveValue(/failed|unverified|off/);
  const before = { check: await check.inputValue(), server: await server.inputValue() };
  const save = async (value: string, name: string) => {
    await page.getByLabel("Check senders").selectOption(value);
    await page.getByLabel("Trusted mail server").fill(name);
    await replyForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Mail server settings saved.")).toBeVisible();
  };
  try {
    await save("unverified", "mx.e2e.test");
    await page.reload();
    await expect(page.getByLabel("Check senders")).toHaveValue("unverified");
    await expect(page.getByLabel("Trusted mail server")).toHaveValue("mx.e2e.test");
    // One name only.
    await page.getByLabel("Trusted mail server").fill("mx one");
    await replyForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("One server name, without spaces.")).toBeVisible();
  } finally {
    await page.goto("/admin/mail-server");
    await save(before.check, before.server);
  }
});
