// Phase 78: drag-and-drop attachments, "Hide empty fields" on the details, and the row's reply icon.
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

test("files dropped on the box are sent, empty fields hide, and the row reply opens the composer", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  const subject = "E2E P78 dropped files";
  await page.getByLabel("Subject *").fill(subject);

  // Drop two files on the box (a real drop event carrying a DataTransfer), then take one out.
  const zone = page.locator("[data-dropzone]").first();
  await expect(zone).toContainText("Drag and drop files here");
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.items.add(new File(["first"], "e2e-p78-keep.txt", { type: "text/plain" }));
    d.items.add(new File(["second"], "e2e-p78-drop.txt", { type: "text/plain" }));
    return d;
  });
  await zone.dispatchEvent("dragover", { dataTransfer: dt });
  await expect(zone).toContainText("Drop files here");
  await zone.dispatchEvent("drop", { dataTransfer: dt });
  const chosen = page.getByRole("list", { name: "Chosen files" });
  await expect(chosen.getByRole("listitem")).toHaveCount(2);
  await chosen.getByRole("button", { name: "Remove e2e-p78-drop.txt" }).click();
  await expect(chosen.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  // The kept file was stored (its link may sit in a collapsed panel); the removed one was not.
  await expect(page.locator('a[href^="/attachments/"]', { hasText: "e2e-p78-keep.txt" }).first()).toBeAttached();
  await expect(page.locator('a[href^="/attachments/"]', { hasText: "e2e-p78-drop.txt" })).toHaveCount(0);
  const number = page.url().match(/\/requests\/(\d+)/)![1];

  // Hide empty fields: the empty "Closure code" row goes, and stays gone after a reload.
  await page.goto(`/requests/${number}?tab=details`);
  const closure = page.locator("[data-empty]").filter({ hasText: "Closure code" });
  await expect(closure).toBeVisible();
  await page.getByLabel("Hide empty fields").check();
  await expect(closure).toBeHidden();
  await page.reload();
  await expect(page.getByLabel("Hide empty fields")).toBeChecked();
  await expect(closure).toBeHidden();
  await page.getByLabel("Hide empty fields").uncheck();
  await expect(closure).toBeVisible();

  // The list row's reply icon opens the reply composer.
  await page.goto(`/requests?view=all&q=${encodeURIComponent(subject)}`);
  await page.getByRole("link", { name: /^Reply to / }).first().click();
  await expect(page).toHaveURL(/compose=reply/);
  await expect(page.locator("#composer")).toBeVisible();
});
