import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").first().getByRole("button").click();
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
  await page.getByLabel("Insert reply template").selectOption({ label: "E2E Reply ack" });
  await expect(page.getByLabel("Message")).toHaveValue("Hello E2E Requester, we are on E2E monitor flickers.");
  // Nothing is sent until the user sends it.
  await expect(page.getByText("Reply sent.")).toHaveCount(0);

  await page.getByRole("link", { name: "Details" }).click();
  await page.getByLabel("Resolution", { exact: true }).fill("Swapped the cable.");
  await page.getByLabel("Insert resolution template").selectOption({ label: "E2E Resolution done" });
  await expect(page.getByLabel("Resolution", { exact: true })).toHaveValue("Swapped the cable.\n\nSorted by E2E Admin.");
});
