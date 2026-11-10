import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("a technician records their own leave with a type", async ({ page }) => {
  await signIn(page, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await page.goto("/account");
  await page.getByLabel("Type", { exact: true }).selectOption({ label: "Training" });
  await page.getByLabel("Reason (optional)").last().fill("E2E course");
  await page.getByLabel("Away from").fill("2031-03-02T09:00");
  await page.getByLabel("Back on").fill("2031-03-04T18:00");
  await page.getByRole("button", { name: "Add leave" }).click();
  await expect(page.getByText("Added. Auto-assign will skip you during that time.")).toBeVisible();
  const row = page.getByRole("row", { name: /Training.*E2E course/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);
});

test("an approver delegates approvals; the team page shows who is online and sends a broadcast; recent items list what was opened", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/account");
  await page.getByLabel("Delegate to (email)").fill("e2e-tech@e2e.test");
  await page.getByLabel("From", { exact: true }).fill("2031-05-01T09:00");
  await page.getByLabel("Until", { exact: true }).fill("2031-05-08T18:00");
  await page.getByRole("button", { name: "Delegate approvals" }).click();
  await expect(page.getByText("Approvals delegated.")).toBeVisible();
  const row = page.getByRole("row", { name: /E2E Tech/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);

  await page.goto("/team");
  await expect(page.getByRole("cell", { name: /E2E Admin\s*\(you\)/ })).toBeVisible();
  await page.getByLabel("Message").fill("E2E broadcast: stand-up moves to 10:00");
  await page.getByRole("button", { name: "Send broadcast" }).click();
  await expect(page.getByText(/^Sent to \d+ technicians?\.$/)).toBeVisible();

  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill("E2E Recently opened request");
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Recently opened request" })).toBeVisible();
  await page.goto("/");
  await page.getByLabel("Recent", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Recently viewed" }).getByRole("link", { name: /E2E Recently opened request/ })).toBeVisible();
});
