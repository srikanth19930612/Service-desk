// Phase 67: parent and child requests, from the request page and from the list.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
  return page.url().match(/requests\/(\d+)/)![1];
}

test("requests are attached as children on the page and detached again", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const laptop = await newRequest(page, "E2E P67 Laptop for new starter");
  const badge = await newRequest(page, "E2E P67 Badge for new starter");
  const parent = await newRequest(page, "E2E P67 New starter");

  await page.locator('details[data-assoc="link"] > summary').click();
  await page.getByLabel("Request numbers").fill(`${laptop}, ${badge}`);
  await page.getByLabel("Comment (optional)").fill("Starts Monday");
  await page.getByRole("button", { name: "Link requests" }).click();
  const children = page.getByRole("list", { name: "Linked requests" });
  await expect(children.getByRole("link")).toHaveCount(2);
  await expect(page.getByText("2 requests linked", { exact: true })).toBeVisible();
  await expect(children.getByText("Starts Monday").first()).toBeVisible();

  // The child shows its parent and can only be detached.
  await page.goto(`/requests/${laptop}`);
  await expect(page.getByText("Linked to")).toBeVisible();
  await expect(page.locator('details[data-assoc="link"]')).toHaveCount(0);
  await page.getByRole("button", { name: /^Detach from / }).click();
  await expect(page.getByText("Linked to")).toHaveCount(0);
  await page.goto(`/requests/${parent}?tab=history`);
  await expect(page.getByText("Request link removed")).toBeVisible();
});

test("selected requests are linked to the oldest from the list, and the closure rule is offered", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const first = await newRequest(page, "E2E P67 Bulk office move");
  await newRequest(page, "E2E P67 Bulk move the printers");
  await page.goto("/requests?view=all&q=E2E%20P67%20Bulk");
  await expect(async () => {
    await page.getByRole("checkbox", { name: "Select all" }).check();
    await expect(page.getByText("2 selected")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page.getByLabel("Link comments").fill("Same move");
  await page.getByRole("button", { name: "Apply to selected" }).click();
  await expect(page.getByText(`1 request(s) linked to #${first}.`)).toBeVisible();

  await page.goto("/admin/closure-rules");
  await expect(page.getByLabel("All child requests must be closed")).toBeVisible();
});
