import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a trigger runs a custom action on new requests, and the custom menu runs it by hand", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A notification action.
  await page.goto("/admin/custom-actions/new?kind=NOTIFICATION");
  await page.getByLabel("Name", { exact: true }).fill("E2E Tell the requester");
  await page.getByLabel("Send to").fill("requester");
  await page.getByLabel("Subject").fill("[{{request.ref}}] E2E we are on it");
  await page.getByLabel("Message").fill("Hello {{requester.name}}, {{request.link}}");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Tell the requester" })).toBeVisible();

  // A trigger that runs it on new requests with a marker in the subject.
  await page.goto("/admin/triggers/new");
  await page.getByLabel("Name", { exact: true }).fill("E2E Greet on create");
  await page.getByRole("button", { name: "Add condition" }).click();
  await page.getByLabel("Field").last().selectOption("subject");
  await page.getByLabel("Operator").last().selectOption("contains");
  await page.getByLabel("Value").last().fill("E2E greet");
  await page.getByLabel(/E2E Tell the requester/).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Greet on create" })).toBeVisible();

  // A menu entry for the same action.
  await page.goto("/admin/custom-menu");
  await page.getByLabel("Label").fill("E2E Greet now");
  await page.getByLabel("Runs").selectOption({ label: "E2E Tell the requester (Notification)" });
  await page.getByRole("button", { name: "Add to the menu" }).click();
  await expect(page.getByText("Added.")).toBeVisible();

  // A matching request: the trigger fires and the history says so.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E greet me please");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E greet me please" })).toBeVisible();
  const url = page.url();
  await page.goto(`${url}?tab=history`);
  await expect(page.getByText("Automation ran").first()).toBeVisible();

  // By hand from the menu.
  await page.goto(url);
  await page.getByText("More actions").click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "E2E Greet now" }).click();
  await expect(page.getByText("E2E Tell the requester ran.")).toBeVisible();
});

test("a webhook action is refused for this server's own address and logs its test call", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/custom-actions/new?kind=WEBHOOK");
  await page.getByLabel("Name", { exact: true }).fill("E2E Local hook");
  await page.getByLabel("URL").fill("http://localhost:3200/nope");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Webhooks cannot call this server's own address.")).toBeVisible();
  await page.getByLabel("URL").fill("https://hooks.example.invalid/e2e");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: "E2E Local hook" }).click();
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Send a test" }).click();
  await expect(page.getByText(/The test call failed/)).toBeVisible();
  await expect(page.getByText("Test", { exact: true })).toBeVisible();
});
