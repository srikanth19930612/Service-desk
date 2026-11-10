// Phase 73: forward a solution by email (with a file), and print it.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("a solution is forwarded with a file and printed", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/solutions/new");
  await page.getByLabel("Title").fill("E2E P73 Reset a VPN token");
  await page.getByLabel("Solution", { exact: true }).fill("Open the token app and choose Reset.");
  await page.getByLabel("Show to requesters in the self-service portal once published").check();
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P73 Reset a VPN token" })).toBeVisible();
  const path = new URL(page.url()).pathname;

  await page.getByRole("link", { name: "Forward", exact: true }).click();
  const form = page.locator("#forward");
  await expect(form.getByLabel("Subject")).toHaveValue(/E2E P73 Reset a VPN token/);
  await expect(form.getByLabel("Message")).toHaveValue(/\/portal\/solutions\//);
  await form.getByRole("button", { name: "Send" }).click();
  await expect(form.getByText("Enter who it goes to.")).toBeVisible();
  await form.getByLabel("To").fill("e2e-p73-reader@example.com");
  await form.getByLabel("Bcc").fill("e2e-p73-hidden@example.com");
  await form.getByLabel("Attachments").setInputFiles({ name: "e2e-p73-steps.txt", mimeType: "text/plain", buffer: Buffer.from("1. Open the app") });
  await form.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Solution forwarded.")).toBeVisible();

  // The history names who it went to, never the blind copy.
  await page.goto(`${path}?tab=history`);
  await expect(page.getByText("e2e-p73-reader@example.com")).toBeVisible();
  await expect(page.getByText("e2e-p73-hidden@example.com")).toHaveCount(0);

  await page.goto(path.replace("/solutions/", "/print/solutions/"));
  await expect(page.getByRole("heading", { level: 1, name: "E2E P73 Reset a VPN token" })).toBeVisible();
  await expect(page.getByText("Open the token app and choose Reset.")).toBeVisible();
});
