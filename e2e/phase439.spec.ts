// Phase 439: a reply reopens a closed request within a window set in hours; a later one raises a new
// request linked to it. An administrator changes the window and switches a customer mail on; the
// requester replies on the portal; the technician finds the two requests linked and the mail listed.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = Date.now().toString(36).slice(-5);

function task(...args: string[]) {
  const out = execFileSync("npx", ["tsx", "e2e/p439-tasks.ts", ...args], { encoding: "utf8", env: process.env, shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P439 "));
  return line ? (JSON.parse(line.slice(5)) as { near: number; mid: number; far: number }) : null;
}

test.afterAll(() => {
  task("off");
});

async function reply(page: Page, text: string) {
  const form = page.locator("#composer");
  await form.locator('[contenteditable="true"]').fill(text);
  await form.getByRole("button", { name: "Send message" }).click();
}

test("a reply reopens a closed request in time, and raises a linked one after it", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const made = task("on", run)!;
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);

  // One hour after closing: it opens again, under the same number.
  await page.goto(`/portal/requests/${made.near}`);
  await expect(page.getByText("Reply (this reopens the request)")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/^Until .+\. A later reply raises a new request\.$/)).toBeVisible();
  await reply(page, "It is broken again.");
  await expect(page.getByText("It is broken again.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Add a message")).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(new RegExp(`/portal/requests/${made.near}`));

  // Thirty hours is too late while the window is 24 hours...
  await page.goto(`/portal/requests/${made.mid}`);
  await expect(page.getByText("Reply (this request stays closed; your reply raises a new one linked to it)")).toBeVisible();

  // ...until an administrator makes it 48, and switches the mail for a late reply on.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/request-settings");
  const hours = admin.getByLabel("Reopen within (hours)");
  await expect(hours).toHaveValue("24", { timeout: 60_000 });
  await hours.fill("48");
  await admin.locator("form").filter({ has: hours }).getByRole("button", { name: /^Save/ }).click();
  await expect(admin.getByText(/saved/i).first()).toBeVisible({ timeout: 30_000 });
  await admin.goto("/admin/notifications");
  const rule = admin.getByRole("row").filter({ has: admin.getByRole("link", { name: "New request from a late reply" }) });
  await expect(rule.getByText("Off", { exact: true })).toBeVisible();
  await rule.getByRole("link").click();
  await expect(admin.getByLabel("Message")).toHaveValue(/^# We have opened a new request/);
  await admin.getByLabel("Send this notification").check();
  await admin.getByRole("button", { name: "Save", exact: true }).click();
  await expect(admin.getByText(/saved/i).first()).toBeVisible({ timeout: 30_000 });
  await admin.goto("/admin/notifications");
  await expect(rule.getByText("On", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Reply (this reopens the request)")).toBeVisible();

  // A hundred hours: a new request with the reply, linked both ways; the old one stays closed.
  await page.goto(`/portal/requests/${made.far}`);
  await reply(page, "The picture is gone once more.");
  await expect(page.getByRole("status").filter({ hasText: "your reply is now a new request" })).toBeVisible({ timeout: 30_000 });
  const number = Number(/requests\/(\d+)/.exec(page.url())![1]);
  expect(number).toBeGreaterThan(made.far);
  await expect(page.getByText("The picture is gone once more.").first()).toBeVisible();
  await page.locator('[data-follow-up="of"]').getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/portal/requests/${made.far}$`));
  await expect(page.locator('[data-follow-up="next"]').getByRole("link")).toHaveAttribute("href", `/portal/requests/${number}`);

  // Another late reply on the old one joins the new request instead of making a third.
  await reply(page, "One more thing about it.");
  await expect(page).toHaveURL(new RegExp(`/portal/requests/${number}\\?added=1`), { timeout: 30_000 });
  await expect(page.getByText("One more thing about it.")).toBeVisible();

  // The desk sees the link on both, and the mail that went out.
  await admin.goto(`/requests/${made.far}`);
  await expect(admin.locator('[data-band="follow-ups"]').getByRole("link")).toHaveAttribute("href", `/requests/${number}`);
  await admin.goto(`/requests/${number}?tab=conversations&show=auto`);
  await expect(admin.locator('[data-band="follow-up-of"]').getByRole("link")).toHaveAttribute("href", `/requests/${made.far}`);
  await expect(admin.getByText(`New request opened: E2E P439 ${run} far`)).toBeVisible({ timeout: 30_000 });
});
