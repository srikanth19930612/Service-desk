// Phase 347: live chat follow-ups. The representative picks a canned reply, which lands in the
// message box to be edited (nothing is sent until Send); the requester sends a file; both people in
// the chat can download it, another requester and a technician who is not a representative cannot;
// the request raised from the chat carries a copy of the file.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const TOPIC = "E2E P347 Outlook will not start";
const FILE = "e2e-p347-log.txt";

function task(...args: string[]) {
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p347", ...args], { encoding: "utf8", shell: true });
}

test.afterAll(() => {
  task("off");
});

test("canned replies and files in a live chat, downloadable only by the chat's people, copied onto the request", async ({ browser }) => {
  test.setTimeout(300_000);
  task("on");

  const tech = await browser.newPage();
  tech.on("dialog", (d) => void d.accept());
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/chats", { timeout: 60_000 });
  await tech.getByRole("button", { name: "Go online" }).click();
  await expect(tech.getByText("Online", { exact: true })).toBeVisible();

  const requester = await browser.newPage();
  requester.on("dialog", (d) => void d.accept());
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await requester.goto("/portal/chat", { timeout: 60_000 });
  await requester.getByLabel("What do you need?").fill(TOPIC);
  await requester.getByRole("button", { name: "Start chat" }).click();
  const mine = requester.getByRole("region", { name: "Chat" });
  await expect(mine).toHaveAttribute("data-chat-status", "WAITING");

  const row = tech.locator(`li[data-chat="${TOPIC}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole("button", { name: "Accept" }).click();
  await expect(tech.getByRole("heading", { name: TOPIC })).toBeVisible({ timeout: 60_000 });
  const theirs = tech.getByRole("region", { name: "Chat" });

  // A canned reply fills the message box, filled in for this chat, and sends nothing by itself.
  await theirs.getByLabel("Canned reply").selectOption({ label: "E2E P347 greeting" });
  const box = theirs.getByLabel("Message");
  await expect(box).toHaveValue(/^Hello .+, this is .+\.$/);
  await expect(theirs.locator("ol > li")).toHaveCount(1);
  await box.press("End");
  await box.pressSequentially(" Could you send the error log?");
  await theirs.getByRole("button", { name: "Send" }).click();
  await expect(mine.getByText(/this is .+\. Could you send the error log\?/)).toBeVisible({ timeout: 20_000 });
  // The requester has no canned replies.
  await expect(mine.getByLabel("Canned reply")).toHaveCount(0);

  // The requester sends a file on its own.
  await mine.locator('input[type="file"]').setInputFiles({ name: FILE, mimeType: "text/plain", buffer: Buffer.from("P347 log line") });
  await expect(mine.getByText(`To send: ${FILE}`)).toBeVisible();
  await mine.getByRole("button", { name: "Send" }).click();
  await expect(mine.getByText(`To send: ${FILE}`)).toHaveCount(0);
  const theirLink = theirs.getByRole("link", { name: new RegExp(FILE.replace(/\./g, "\\.")) });
  await expect(theirLink).toBeVisible({ timeout: 20_000 });
  const href = (await theirLink.getAttribute("href"))!;
  expect(href).toMatch(/^\/attachments\/[^/]+$/);

  // The chat's two people download it; another requester and a technician who is not a representative get nothing.
  for (const page of [tech, requester]) {
    const res = await page.request.get(href);
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe("P347 log line");
  }
  const other = await browser.newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  expect((await other.request.get(href)).status()).toBe(404);
  const admin = await browser.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  expect((await admin.request.get(href)).status()).toBe(404);

  // The request raised from the chat carries a copy of the file.
  await tech.getByRole("button", { name: "Raise a request from this chat" }).click();
  const link = tech.getByRole("link", { name: /^request [A-Z]+-\d+$/ });
  await expect(link).toBeVisible();
  await link.click();
  await expect(tech.getByRole("heading", { level: 1, name: TOPIC })).toBeVisible({ timeout: 60_000 });
  await expect(tech.getByText(`[Files: ${FILE}]`).first()).toBeVisible();
  await tech.locator('summary[aria-label="Show attachments"]').click();
  const copy = tech.getByRole("link", { name: FILE, exact: true });
  await expect(copy).toBeVisible();
  const copyHref = (await copy.getAttribute("href"))!;
  expect(copyHref).not.toBe(href);
  expect(await (await tech.request.get(copyHref)).text()).toBe("P347 log line");

  await tech.goBack();
  await tech.getByRole("button", { name: "End chat" }).click();
  await expect(mine).toHaveAttribute("data-chat-status", "ENDED", { timeout: 20_000 });
  await expect(mine.locator('input[type="file"]')).toHaveCount(0);
});
