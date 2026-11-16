// Phase 200: Send notification on changes and releases, as the reference has it: Actions > Send
// notification opens the Conversations tab's form with the subject and message filled in, To from
// the record's roles, related people and typed addresses with Cc and Bcc, the email listed on the
// tab (never its Bcc) with the history, the filters, and the old Notes address landing there
// (global setup removes the "E2E " records).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { openActions, signIn } from "./helpers";

const menu = (page: Page) => page.locator('details[data-menu="actions"] > div');
const form = (page: Page) => page.locator("#send-notification form");

async function sendNotification(page: Page) {
  await openActions(page);
  await menu(page).getByRole("link", { name: "Send notification", exact: true }).click();
  await expect(page).toHaveURL(/tab=conversations&open=notify#send-notification/);
  await expect(page.locator("#send-notification")).toHaveAttribute("open", "");
}

test("a release's and a change's Send notification", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  const title = `E2E P200 ${run} Directory upgrade`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto("/releases/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create release" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  const releaseUrl = page.url().split("?")[0];
  const number = releaseUrl.split("/").pop();

  // The form opens with the reference's subject and the title and link as the message.
  await sendNotification(page);
  const subject = form(page).getByLabel("Subject");
  await expect(subject).toHaveValue(new RegExp(`^Notification for Release with ID: \\D*${number}\\.$`));
  await expect(form(page).getByLabel("Message")).toHaveValue(new RegExp(`^Release title: ${title}\\nRelease link: .*/releases/${number}$`));
  await expect(form(page).getByRole("checkbox", { name: "All release roles" })).toBeVisible();
  await expect(form(page).getByRole("checkbox", { name: /^Group members \(\d+\)$/ })).toBeVisible();
  await expect(form(page).getByRole("checkbox", { name: /^Owners of associated milestones/ })).toBeVisible();

  // Nobody in To: refused, with what was typed kept.
  await subject.fill(`E2E P200 ${run} Window moved`);
  await form(page).getByLabel("Cc", { exact: true }).fill("e2e-p200-cc@example.com");
  await form(page).getByRole("button", { name: "Send" }).click();
  await expect(form(page).getByText("Choose at least one recipient for To.").first()).toBeVisible({ timeout: 15_000 });
  await expect(subject).toHaveValue(`E2E P200 ${run} Window moved`);

  // The release's roles (its requester, who created it), a copy and a blind copy.
  await form(page).getByRole("checkbox", { name: "All release roles" }).check();
  await form(page).getByLabel("Bcc", { exact: true }).fill("e2e-p200-bcc@example.com");
  await form(page).getByRole("button", { name: "Send" }).click();
  await expect(form(page).getByText(/Notification sent to \d+ people\./)).toBeVisible({ timeout: 15_000 });

  // Listed on the tab with To and Cc, never the Bcc.
  await page.goto(`${releaseUrl}?tab=conversations`);
  const entry = page.locator("li").filter({ hasText: `E2E P200 ${run} Window moved` });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText(E2E_ADMIN_EMAIL.toLowerCase());
  await expect(entry).toContainText("e2e-p200-cc@example.com");
  await expect(entry).not.toContainText("e2e-p200-bcc@example.com");

  // The filters: emails off hides it.
  await page.getByRole("checkbox", { name: "Emails" }).uncheck();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/conv=1/);
  await expect(page.locator("li").filter({ hasText: `E2E P200 ${run} Window moved` })).toHaveCount(0);

  // The history, and the old Notes address opens Conversations.
  await page.goto(`${releaseUrl}?tab=history`);
  await expect(page.getByText("Notification sent").first()).toBeVisible();
  await page.goto(`${releaseUrl}?tab=notes`);
  await expect(page.getByRole("heading", { name: "Conversations" })).toBeVisible();

  // A change: its own subject, and an address typed for To.
  const change = `E2E P200 ${run} Rotate keys`;
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(change);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: change })).toBeVisible({ timeout: 30_000 });
  const changeUrl = page.url().split("?")[0];
  await sendNotification(page);
  await expect(form(page).getByLabel("Subject")).toHaveValue(new RegExp(`^Notification for Change ID: \\D*${changeUrl.split("/").pop()}$`));
  await expect(form(page).getByRole("checkbox", { name: "All change roles" })).toBeVisible();
  await expect(form(page).getByRole("checkbox", { name: /^Managers of associated releases/ })).toBeVisible();
  await form(page).getByLabel("Other addresses").fill("e2e-p200-to@example.com, not-an-address");
  await form(page).getByRole("button", { name: "Send" }).click();
  await expect(form(page).getByText("Not an email address: not-an-address.").first()).toBeVisible({ timeout: 15_000 });
  await form(page).getByLabel("Other addresses").fill("e2e-p200-to@example.com");
  await form(page).getByRole("button", { name: "Send" }).click();
  await expect(form(page).getByText("Notification sent to 1 person.")).toBeVisible({ timeout: 15_000 });
  await page.goto(`${changeUrl}?tab=conversations`);
  await expect(page.locator("li").filter({ hasText: /Notification for Change ID/ })).toContainText("e2e-p200-to@example.com");
});
