import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 239: the reference's Auto Notifications in a request's conversation: a third filter box,
// unticked at first, that adds the mails the request's notification rules sent (here, Request
// received), keeping an open composer.

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

test("a request's conversation shows its auto notifications when asked", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P239 ${Date.now().toString(36).slice(-5)} Noticed`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, subject);
  const received = page.getByText(`We received your request: ${subject}`);
  const auto = page.getByRole("checkbox", { name: "Auto notifications" });

  // Emails, Auto notifications and Notes, the middle one unticked at first.
  await page.goto(`${url}?tab=conversations`);
  await expect(page.getByRole("checkbox", { name: "Emails" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Notes" })).toBeChecked();
  await expect(auto).not.toBeChecked();
  await expect(received).toHaveCount(0);

  // Ticked: the Request received mail, under its rule's name and to the requester.
  await auto.check();
  await expect(page).toHaveURL(/show=auto/);
  await expect(received).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Request received", { exact: true })).toBeVisible();
  await expect(page.getByText("· to e2e-requester@e2e.test")).toBeVisible();

  // Unticked again: gone.
  await auto.uncheck();
  await expect(page).not.toHaveURL(/show=auto/);
  await expect(received).toHaveCount(0);

  // An open composer stays open when the box is ticked.
  await page.goto(`${url}?compose=note#composer`);
  await expect(page.locator("#composer")).toBeVisible();
  await auto.check();
  await expect(page).toHaveURL(/show=auto/);
  await expect(page).toHaveURL(/compose=note/);
  await expect(received).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#composer")).toBeVisible();
});
