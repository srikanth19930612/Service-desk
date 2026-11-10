// Phase 157: the reference's status dialog parts on a request: the Status Scheduler (shown on
// the request until it is made or cancelled) and the First Call Resolution box when closing;
// the Activities board's request dialog has both. Global setup removes the "E2E " requests.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const shot = async (page: Page, name: string) => {
  if (process.env.P157_SHOTS) await page.screenshot({ path: `${process.env.P157_SHOTS}/p157-${name}.png`, fullPage: true });
};

/** Tomorrow at 09:00 as a datetime-local value. */
const tomorrow = () => {
  const d = new Date(Date.now() + 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T09:00`;
};

async function newRequest(page: Page, subject: string) {
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible();
}

test("a status change is scheduled from the request and cancelled there", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const subject = `E2E P157 Projector bulb ${Date.now().toString(36)}`;
  await newRequest(page, subject);

  // The status change in the properties, with a later change to On Hold.
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "In Progress" });
  await page.getByRole("checkbox", { name: "Schedule status change" }).check();
  await page.locator("#panel-schedule-to").selectOption({ label: "On Hold" });
  await page.locator("#panel-schedule-at").fill(tomorrow());
  await shot(page, "panel");
  await page.getByRole("button", { name: "Update" }).click();
  const band = page.locator('[data-band="status-schedule"]');
  await expect(band).toContainText("Status change scheduled: to On Hold on");
  await expect(page.getByRole("combobox", { name: "Status", exact: true })).toHaveValue(/.+/);
  await shot(page, "band");

  // A time already gone is refused.
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption({ label: "Open" });
  await page.getByRole("checkbox", { name: "Schedule status change" }).check();
  await page.locator("#panel-schedule-to").selectOption({ label: "Closed" });
  await page.locator("#panel-schedule-at").fill("2020-01-01T09:00");
  await page.getByRole("button", { name: "Update" }).click();
  await expect(page.getByText("Pick a time in the future.")).toBeVisible();

  // Cancelled from the band; the history says so.
  await page.reload();
  page.once("dialog", (d) => void d.accept());
  await band.getByRole("button", { name: "Cancel schedule" }).click();
  await expect(band).toHaveCount(0);
  await page.goto(`${page.url().split("?")[0]}?tab=history`);
  await expect(page.getByText("Scheduled status change cancelled")).toBeVisible();
  await expect(page.getByText("Status change scheduled", { exact: true })).toBeVisible();
});

test("closing a request asks First Call Resolution, ticked when it was never reopened or reassigned", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const subject = `E2E P157 Toner low ${Date.now().toString(36)}`;
  await newRequest(page, subject);
  await page.getByRole("button", { name: "Pick up" }).click();
  await expect(page.getByRole("button", { name: "Pick up" })).toHaveCount(0);
  await page.locator("summary", { hasText: /^Close$/ }).click();
  await expect(page.getByRole("checkbox", { name: "First Call Resolution (FCR)" }).first()).toBeChecked();
  await shot(page, "close");

  // The board's request dialog has the same parts.
  await page.goto("/activities?showing=requests&mode=board&group=status");
  await expect(page.locator('[role="group"][data-ready="true"]')).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: subject });
  await card.getByRole("combobox", { name: `Move ${subject} to` }).selectOption({ label: "In Progress" });
  const dialog = page.getByRole("dialog", { name: "Status - In Progress" });
  await expect(dialog.getByRole("checkbox", { name: "Schedule status change" })).toBeVisible();
  await expect(dialog.getByRole("checkbox", { name: "First Call Resolution (FCR)" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await card.getByRole("combobox", { name: `Move ${subject} to` }).selectOption({ label: "Closed" });
  const closing = page.getByRole("dialog", { name: "Status - Closed" });
  await expect(closing.getByRole("checkbox", { name: "First Call Resolution (FCR)" })).toBeChecked();
  await closing.getByLabel("Resolution (when the request has none yet)").fill("Replaced the toner.");
  await closing.getByRole("checkbox", { name: "First Call Resolution (FCR)" }).uncheck();
  await shot(page, "board-dialog");
  await closing.getByRole("button", { name: "Update" }).click();
  await expect(page.getByRole("status")).toHaveText("Status updated to Closed");
});
