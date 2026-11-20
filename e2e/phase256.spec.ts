import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 256: the reference's four survey messages in Portal settings; the Thanks message shows
// just above the Send button (seen in the survey preview). The settings are put back afterwards.

test("the survey's Thanks message shows above Send, with the other messages saved", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin/portal-settings");
  const field = (label: string) => page.getByLabel(label, { exact: true });
  const survey = () => page.locator("form").filter({ has: field("Failure message") });
  const before = { thanks: await field("Thanks message").inputValue(), failure: await field("Failure message").inputValue() };
  await expect(field("Welcome message")).toBeVisible();
  await expect(field("Success message")).toBeVisible();
  try {
    await field("Thanks message").fill("E2E P256 Your answers help us.");
    await field("Failure message").fill("E2E P256 Already done.");
    await survey().getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
    await page.reload();
    await expect(field("Failure message")).toHaveValue("E2E P256 Already done.");

    await page.goto("/admin/survey-preview");
    const note = page.getByText("E2E P256 Your answers help us.");
    await expect(note).toBeVisible();
    // Just above the Send button.
    const send = page.getByRole("button", { name: "Send feedback" });
    const [noteBox, sendBox] = [await note.boundingBox(), await send.boundingBox()];
    expect(noteBox!.y).toBeLessThan(sendBox!.y);
  } finally {
    await page.goto("/admin/portal-settings");
    await field("Thanks message").fill(before.thanks);
    await field("Failure message").fill(before.failure);
    await survey().getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.").first()).toBeVisible();
  }
});
