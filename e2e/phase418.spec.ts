import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 418: a privacy notice set in Setup > Privacy settings is read and acknowledged once per
// version. The notice is on for requesters only and only while this test runs: it switches it off
// again whatever happens (and global setup removes the setting), so no other test meets it.

const email = `e2e-p418${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const WORDS = `E2E notice ${Date.now().toString(36)}: we keep your name and email address to answer your requests.`;

const noticeForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Show the privacy notice and ask people to acknowledge it") });

async function saveNotice(admin: Page, set: { on: boolean; text?: string }) {
  await admin.goto("/admin/privacy");
  const form = noticeForm(admin);
  await form.getByLabel("Show the privacy notice and ask people to acknowledge it").setChecked(set.on);
  if (set.text !== undefined) await form.getByLabel("Notice", { exact: true }).fill(set.text);
  await form.getByLabel("Technicians").setChecked(false);
  await form.getByLabel("Requesters, in the portal").setChecked(true);
  await form.getByRole("button", { name: "Update the notice" }).click();
}

test("a requester reads and acknowledges the privacy notice once, and again when its words change", async ({ page, browser }) => {
  test.setTimeout(240_000);
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "user", email], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  try {
    // Switching it on without words is refused.
    await saveNotice(page, { on: true, text: "" });
    await expect(page.getByText("Write the notice before switching it on.")).toBeVisible();

    await saveNotice(page, { on: true, text: `${WORDS}\n\nAsk the service desk to see or erase it.` });
    await expect(page.getByText(/Saved as version \d+\. Everyone who is asked sees it at their next visit\./)).toBeVisible();
    // The administrator is a technician, and technicians are not asked here: the desk opens as usual.
    await page.goto("/");
    await expect(page).not.toHaveURL(/privacy-notice/);

    // Anyone can read it, and the sign-in page links to it.
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto("/login");
    await visitor.getByRole("link", { name: "Privacy notice" }).click();
    await expect(visitor).toHaveURL(/\/privacy-notice$/);
    await expect(visitor.getByTestId("privacy-notice-text")).toContainText(WORDS);
    await expect(visitor.getByRole("button", { name: "Continue" })).toHaveCount(0);

    // The requester meets it before the portal, and goes on only after ticking the box.
    await signIn(visitor, email, password);
    await expect(visitor).toHaveURL(/\/privacy-notice$/);
    await expect(visitor.getByTestId("privacy-notice-text").locator("p")).toHaveCount(2);
    await visitor.getByRole("button", { name: "Continue" }).click();
    await expect(visitor.getByText("Tick the box to say you have read the notice.")).toBeVisible();
    await visitor.getByLabel("I have read this notice").check();
    await visitor.getByRole("button", { name: "Continue" }).click();
    await expect(visitor).toHaveURL(/\/portal$/);

    // Not asked again; the notice remembers.
    await visitor.goto("/portal/requests");
    await expect(visitor).toHaveURL(/\/portal\/requests/);
    await visitor.goto("/privacy-notice");
    await expect(visitor.getByText(/You acknowledged this notice on/)).toBeVisible();
    await page.goto("/admin/privacy");
    await expect(page.getByTestId("notice-state")).toContainText(/\b1 of \d+ people who are asked have acknowledged it\./);

    // New words: asked again.
    await saveNotice(page, { on: true, text: `${WORDS}\n\nWe keep it for three years.` });
    await expect(page.getByText(/Saved as version \d+\./)).toBeVisible();
    await visitor.goto("/portal");
    await expect(visitor).toHaveURL(/\/privacy-notice$/);
    await expect(visitor.getByTestId("privacy-notice-text")).toContainText("We keep it for three years.");
    await visitor.context().close();
  } finally {
    await saveNotice(page, { on: false });
    await expect(page.getByText("Saved. The notice is off.")).toBeVisible();
  }

  // Off: no link on the sign-in page, and the page says so.
  const after = await (await browser.newContext()).newPage();
  await after.goto("/login");
  await expect(after.getByRole("link", { name: "Privacy notice" })).toHaveCount(0);
  await after.goto("/privacy-notice");
  await expect(after.getByText("No privacy notice is published here.")).toBeVisible();
  await after.context().close();
});