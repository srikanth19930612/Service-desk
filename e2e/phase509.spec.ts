// Phase 509: small things in words. A requester's page and list count the files of the messages too,
// and Properties has no comma standing alone before the site when a request has no group.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `P509-${randomBytes(12).toString("hex")}`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p508-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
let made: { email: string; request: number; site: string };

test.beforeAll(() => {
  made = JSON.parse(task("on", run).split("\n").find((l) => l.startsWith("P508 "))!.slice(5));
});
test.afterAll(() => {
  task("off");
});

test("a file sent with a message counts on the requester's page and list", async ({ page }) => {
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto(`/portal/requests/${made.request}`);
  const count = page.locator("div.grid").filter({ has: page.locator("span", { hasText: /^Attachments$/ }) }).last();
  await expect(count).toContainText("0");
  await page.locator('#composer [contenteditable="true"]').fill("The picture you asked for.");
  await page.locator('#composer input[name="files"]').setInputFiles({ name: "gate.txt", mimeType: "text/plain", buffer: Buffer.from("gate") });
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("link", { name: /gate\.txt/ }).first()).toBeVisible();
  await page.reload();
  await expect(count).toContainText("1");
});

test("no comma stands alone before the site of a request without a group", async ({ page }) => {
  await signIn(page, made.email, password);
  await page.goto(`/requests/${made.request}`);
  const row = page.locator("aside div.grid").filter({ has: page.locator("span", { hasText: /^Group & Site$/ }) }).last();
  await expect(row).toContainText(made.site);
  expect((await row.locator("div span").last().textContent())!.trim()).toBe(made.site);
});