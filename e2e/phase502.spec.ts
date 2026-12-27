// Phase 502: two faults a full self-test found. A Site Administrator could open every page of Setup,
// for every customer: now none, while their site's requests still open. And a form whose files were
// over 10 MB together ended on an error page with the text lost: now up to 25 MB arrive, and more is
// told on the form, which keeps what was typed.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `P502-${randomBytes(12).toString("hex")}`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p502-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
let made: { email: string; templateId: string };

test.beforeAll(() => {
  made = JSON.parse(task("on", run).split("\n").find((l) => l.startsWith("P502 "))!.slice(5));
});
test.afterAll(() => {
  task("off");
});

test("a Site Administrator opens no page of Setup, and still works requests", async ({ page }) => {
  test.setTimeout(300_000);
  await signIn(page, made.email, password);
  await page.goto("/requests");
  await expect(page).toHaveURL(/\/requests/);
  await expect(page.getByRole("link", { name: "Setup", exact: true })).toHaveCount(0);

  // Every page of Setup there is, by its address.
  const pages = readdirSync("src/app/(console)/admin", { withFileTypes: true })
    .filter((d) => d.isDirectory() && !/^[[(]/.test(d.name) && readdirSync(`src/app/(console)/admin/${d.name}`).includes("page.tsx"))
    .map((d) => d.name);
  expect(pages.length).toBeGreaterThan(60);
  const open: string[] = [];
  for (const name of ["", ...pages]) {
    await page.goto(`/admin/${name}`);
    if (!new URL(page.url()).pathname.startsWith("/forbidden")) open.push(`${name || "(Setup itself)"} -> ${new URL(page.url()).pathname}`);
  }
  expect(open).toEqual([]);
  // The files Setup gives out.
  for (const path of ["audit-log/export", "system-log/export", "pii-log/export", "access-review/export"]) expect((await page.request.get(`/admin/${path}`)).status()).toBe(403);
});

test("files over 10 MB together arrive; over 25 MB the form says so and keeps the text", async ({ page }) => {
  test.setTimeout(180_000);
  const photo = (n: number, mb: number) => ({ name: `photo-${n}.jpg`, mimeType: "image/jpeg", buffer: Buffer.alloc(mb * 1024 * 1024, n + 1) });
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto(`/portal/new/${made.templateId}`);
  await expect(page.getByText("Up to 10 files, 10 MB each, 25 MB together.")).toBeVisible();
  const subject = `E2E P502 ${run} Three photos`;
  await page.getByLabel("Subject *").fill(subject);

  // 28 MB: nothing is sent, the reason shows, and the subject stays.
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/portal/new/")) posts++;
  });
  await page.locator("#files").setInputFiles([photo(1, 10), photo(2, 10), photo(3, 8)]);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText(/Your files are 28\.0 MB together, and 25 MB is the most that can be sent at once\./)).toBeVisible();
  await expect(page.getByLabel("Subject *")).toHaveValue(subject);
  expect(posts).toBe(0);

  // One file over 10 MB: the server's own answer, on the form.
  await page.locator("#files").setInputFiles([photo(1, 11)]);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page.getByText("photo-1.jpg is larger than 10 MB.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(/MB together, and/)).toHaveCount(0);
  await expect(page.getByLabel("Subject *")).toHaveValue(subject);

  // Three photos of 4 MB: 12 MB together, which broke the form before.
  await page.locator("#files").setInputFiles([photo(1, 4), photo(2, 4), photo(3, 4)]);
  await page.getByRole("button", { name: "Submit request" }).click();
  await expect(page).toHaveURL(/\/portal\/requests\/\d+/, { timeout: 60_000 });
  await expect(page.getByText(subject).first()).toBeVisible();
  for (const n of [1, 2, 3]) await expect(page.getByText(`photo-${n}.jpg`).first()).toBeVisible();
});
