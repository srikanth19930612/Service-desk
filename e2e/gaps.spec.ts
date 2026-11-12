import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { pickTemplate, signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
}

test("reply and resolution templates fill the text box with the request's details", async ({ page }) => {
  await asAdmin(page);
  for (const [name, kind, body] of [
    ["E2E Reply ack", "REPLY", "Hello {{requester.name}}, we are on {{request.subject}}."],
    ["E2E Resolution done", "RESOLUTION", "Sorted by {{me.name}}."],
  ] as const) {
    await page.goto("/admin/response-templates/new");
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Used for").selectOption(kind);
    await page.getByLabel("Text").fill(body);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("link", { name })).toBeVisible();
  }

  await newRequest(page, "E2E monitor flickers");
  await page.getByRole("link", { name: "Reply all", exact: true }).click();
  await page.getByLabel("Insert reply template").selectOption({ label: "E2E Reply ack" });
  // The message box is a rich-text editor (Phase 169): its text, not a value.
  await expect(page.getByLabel("Message")).toHaveText("Hello E2E Requester, we are on E2E monitor flickers.");
  // Nothing is sent until the user sends it.
  await expect(page.getByText("Reply sent.")).toHaveCount(0);

  await page.getByRole("link", { name: "Details" }).click();
  await page.getByLabel("Resolution", { exact: true }).fill("Swapped the cable.");
  await page.getByLabel("Insert resolution template").selectOption({ label: "E2E Resolution done" });
  // The template's text follows as a paragraph of its own.
  await expect(page.getByLabel("Resolution", { exact: true }).locator("p")).toHaveText(["Swapped the cable.", "Sorted by E2E Admin."]);
});

test("additional fields: admins define them, templates make them mandatory, requesters see only portal fields", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await asAdmin(page);
  for (const [label, key, type, portal] of [
    ["E2E Asset tag", "e2e_asset", "TEXT", false],
    ["E2E Floor", "e2e_floor", "NUMBER", true],
  ] as const) {
    await page.goto("/admin/custom-fields/new");
    await page.getByLabel("Label").fill(label);
    await page.getByLabel("Key").fill(key);
    await page.getByLabel("Type").selectOption(type);
    if (portal) await page.getByLabel("Show to requesters in the self-service portal").check();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("link", { name: label })).toBeVisible();
  }

  // The template marks the asset tag as mandatory.
  await page.goto("/requests/new");
  await pickTemplate(page, "E2E Laptop check");
  await expect(page.getByLabel("E2E Asset tag *")).toBeVisible();
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E laptop fan noise");
  await page.getByLabel("E2E Floor").fill("3");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByText("Required.").first()).toBeVisible();
  // Input survives the failed save.
  await expect(page.getByLabel("E2E Floor")).toHaveValue("3");
  await page.getByLabel("E2E Asset tag *").fill("AST-4242");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E laptop fan noise" })).toBeVisible();
  await page.getByRole("link", { name: "Details" }).click();
  await expect(page.getByText("AST-4242")).toBeVisible();

  // Requesters only get the portal field.
  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await requester.goto("/portal/catalog?q=laptop%20check");
  await requester.getByRole("link", { name: /E2E Laptop check/ }).click();
  await expect(requester.getByLabel("E2E Asset tag")).toHaveCount(0);
  await requester.getByLabel("Subject *").fill("E2E laptop will not wake");
  await requester.getByLabel("E2E Floor").fill("5");
  await requester.getByRole("button", { name: "Submit request" }).click();
  await expect(requester.getByText(/your request .* has been received/)).toBeVisible();
  await expect(requester.getByText("E2E Floor")).toBeVisible();
  await ctx.close();
});

test("form rules change the form while typing and are enforced on save", async ({ page }) => {
  await asAdmin(page);
  // The asset tag field from the previous test may not exist when this test runs alone.
  await page.goto("/admin/custom-fields");
  if ((await page.getByRole("link", { name: "E2E Serial" }).count()) === 0) {
    await page.goto("/admin/custom-fields/new");
    await page.getByLabel("Label").fill("E2E Serial");
    await page.getByLabel("Key").fill("e2e_serial");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("link", { name: "E2E Serial" })).toBeVisible();
  }

  await page.goto("/admin/form-rules/new");
  await page.getByLabel("Name").fill("E2E Hardware needs a serial");
  await page.getByLabel("Template").selectOption({ label: "E2E Laptop check" });
  await page.getByRole("button", { name: "+ Add condition" }).click();
  await page.getByLabel("Field", { exact: true }).selectOption({ label: "Category" });
  await page.getByLabel("Values").selectOption({ label: "Hardware" });
  await page.getByLabel("Action 1", { exact: true }).selectOption("require");
  await page.getByLabel("Field for action 1").selectOption({ label: "E2E Serial (additional)" });
  await page.getByRole("button", { name: "+ Add action" }).click();
  await page.getByLabel("Action 2", { exact: true }).selectOption("hide");
  await page.getByLabel("Field for action 2").selectOption({ label: "Impact details" });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Hardware needs a serial" })).toBeVisible();

  await page.goto("/requests/new");
  await pickTemplate(page, "E2E Laptop check");
  await expect(page.getByLabel("Impact details")).toBeVisible();
  await expect(page.getByLabel("E2E Serial", { exact: true })).toBeVisible();

  // Choosing Hardware hides impact details and makes the serial mandatory, at once.
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Hardware" });
  await expect(page.getByLabel("Impact details")).toBeHidden();
  await expect(page.getByLabel("E2E Serial *")).toBeVisible();
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Software" });
  await expect(page.getByLabel("Impact details")).toBeVisible();
  await expect(page.getByLabel("E2E Serial", { exact: true })).toBeVisible();

  // The server checks the rule too.
  await page.getByLabel("Category", { exact: true }).selectOption({ label: "Hardware" });
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E docking station dead");
  const asset = page.getByLabel("E2E Asset tag *");
  if (await asset.count()) await asset.fill("AST-1");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByText("Required.").first()).toBeVisible();
  await page.getByLabel("E2E Serial *").fill("SN-77");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E docking station dead" })).toBeVisible();
});
