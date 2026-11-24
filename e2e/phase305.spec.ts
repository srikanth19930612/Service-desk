import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 305: Pick up takes unassigned requests only. On a page drawn before someone else picked the
// request up, Pick up is refused, naming them, and the page then offers it no more; the list's Pick up
// reports such a request rather than taking it. Global setup removes "E2E " requests.

const holdFor = (number: string) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "pickup-held", number], { encoding: "utf8", shell: true });
  const m = /P305 (\{.*\})/.exec(out);
  return (m ? JSON.parse(m[1]) : null) as { name: string };
};

test("Pick up refuses a request someone else picked up meanwhile", async ({ page }) => {
  test.setTimeout(180_000);
  const subject = `E2E P305 ${Date.now().toString(36).slice(-5)} Label printer`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const number = page.url().split("?")[0].split("/").pop()!;
  const pickUp = page.getByRole("button", { name: "Pick up", exact: true });
  await expect(pickUp).toBeVisible();

  // Someone else picks it up after this page was drawn: this page's Pick up is refused, naming them.
  const { name } = holdFor(number);
  await pickUp.click();
  await expect(page.getByRole("alert").filter({ hasText: `Already assigned to ${name}.` })).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.locator(`select[aria-label="Technician"] option:checked`)).toHaveText(name);
  await expect(pickUp).toHaveCount(0);

  // The list's Pick up reports it and leaves it with them.
  await page.goto(`/requests?view=all&q=${encodeURIComponent(subject)}`);
  await expect(page.getByRole("link", { name: subject })).toBeVisible();
  await expect(async () => {
    await page.getByRole("checkbox", { name: "Select all" }).check();
    await expect(page.getByText("1 selected")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole("button", { name: "Pick up", exact: true }).click();
  await expect(page.getByText(`#${number}: Already assigned to ${name}.`)).toBeVisible({ timeout: 15_000 });
  await page.goto(`/requests/${number}`);
  await expect(page.locator(`select[aria-label="Technician"] option:checked`)).toHaveText(name);
});
