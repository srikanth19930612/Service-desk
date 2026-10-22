// Phase 68: the reference's Request settings for replies, notes, spot edit and the default tab.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const general = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Incident prefix") });

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return page.url().match(/requests\/(\d+)/)![1];
}

test("the reopen, spot edit and default tab settings are saved and followed", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const number = await newRequest(page, "E2E P68 Settings check");

  await page.goto("/admin/request-settings");
  const form = general(page);
  await form.getByLabel(/Add it to the conversation and tell the technician/).check();
  await form.getByLabel(/Change properties in place/).uncheck();
  await form.getByLabel(/Show the Conversations tab when opening a request/).uncheck();
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  try {
    await page.reload();
    await expect(general(page).getByLabel(/Add it to the conversation and tell the technician/)).toBeChecked();
    await expect(general(page).getByLabel(/Change properties in place/)).not.toBeChecked();

    // The request opens on Details, and its properties are shown, not edited in place.
    await page.goto(`/requests/${number}`);
    await expect(page.getByRole("link", { name: "Details", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("combobox", { name: "Status", exact: true })).toHaveCount(0);
  } finally {
    await page.goto("/admin/request-settings");
    const back = general(page);
    await back.getByLabel(/Reopen it if replied within/).check();
    await back.getByLabel(/Change properties in place/).check();
    await back.getByLabel(/Show the Conversations tab when opening a request/).check();
    await back.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible();
  }
  await page.goto(`/requests/${number}`);
  await expect(page.getByRole("combobox", { name: "Status", exact: true })).toBeVisible();
});

test("a note can be added without emailing the technician", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const number = await newRequest(page, "E2E P68 Quiet note");
  await page.goto(`/requests/${number}?compose=note#composer`);
  const mail = page.getByLabel("Email the technician");
  await expect(mail).toBeChecked();
  await mail.uncheck();
  await page.getByRole("textbox", { name: "Message" }).fill("E2E only for the record");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Note added.")).toBeVisible();
});
