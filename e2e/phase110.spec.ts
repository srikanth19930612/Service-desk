// Phase 110: survey translations. An admin adds a Welsh translation, previews it, and a
// requester whose browser asks for Welsh sees the survey page in it until it is disabled.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function removeWelsh(page: Page) {
  await page.goto("/admin/survey-translations");
  const button = page.getByRole("button", { name: "Delete Welsh" });
  if (await button.count()) {
    page.once("dialog", (d) => d.accept());
    await button.click();
    await expect(button).toHaveCount(0);
  }
}

test("a survey translation shows to requesters whose browser asks for it", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await removeWelsh(page);
  const welsh = await browser.newContext({ locale: "cy-GB" });
  const requester = await welsh.newPage();
  try {
    await page.getByRole("link", { name: "New translation" }).click();
    await page.getByLabel("Survey language").selectOption({ label: "Welsh" });
    await page.getByLabel("Translation of level 1", { exact: true }).fill("E2E Gwael");
    await page.getByLabel("Translation of the message Heading").fill("E2E Sut wnaethon ni?");
    await page.getByLabel("Translation of the message Link not valid").fill("E2E Dolen annilys.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page).toHaveURL(/\/admin\/survey-translations$/);
    const row = page.getByRole("row").filter({ has: page.getByRole("link", { name: "Welsh" }) });
    await expect(row).toContainText("Enabled");

    // The preview, read-only, in Welsh.
    await page.getByRole("link", { name: "Preview", exact: true }).click();
    await page.getByRole("navigation", { name: "Survey language" }).getByRole("link", { name: "Welsh" }).click();
    await expect(page).toHaveURL(/lang=cy/);
    await expect(page.getByRole("heading", { name: "E2E Sut wnaethon ni?" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send feedback" })).toBeDisabled();

    // The public page, in the browser's language; English on request.
    await requester.goto("/survey/e2e-not-a-token");
    await expect(requester.getByRole("heading", { level: 1 })).toHaveText("E2E Sut wnaethon ni?");
    await expect(requester.getByText("E2E Dolen annilys.")).toBeVisible();
    await requester.getByRole("navigation", { name: "Survey language" }).getByRole("link", { name: "English" }).click();
    await expect(requester.getByRole("heading", { level: 1 })).toHaveText("How did we do?");

    // Disabled: the default texts, and no language links.
    await page.goto("/admin/survey-translations");
    await page.getByRole("button", { name: "Disable Welsh" }).click();
    await expect(page.getByRole("button", { name: "Enable Welsh" })).toBeVisible();
    await requester.goto("/survey/e2e-not-a-token");
    await expect(requester.getByRole("heading", { level: 1 })).toHaveText("How did we do?");
    await expect(requester.getByRole("navigation", { name: "Survey language" })).toHaveCount(0);
  } finally {
    await welsh.close();
    await removeWelsh(page);
  }
});
