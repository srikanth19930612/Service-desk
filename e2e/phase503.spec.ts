// Phase 503: the desk set up in its owner's own words and look: the words of the portal and of the
// sign-in page, the limits on files, the rules for signing in, and a customer's own logo and colour.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `P503-${randomBytes(6).toString("hex")}`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p503-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
// A picture of one dot: a real PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const shot = (page: Page, name: string) => (process.env.P503_SHOTS ? page.screenshot({ path: `${process.env.P503_SHOTS}/${name}.png` }) : null);
let made: { customerId: string; own: string; other: string; templateId: string; kept: string };

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  made = JSON.parse(task("on", run).split("\n").find((l) => l.startsWith("P503 "))!.slice(5));
});
test.afterAll(() => {
  task("off", made?.kept ?? "");
});
const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

test("the portal and the sign-in page speak the administrator's words, and the standard ones where a box is blank", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  await page.goto("/admin/portal-settings");
  const words = page.locator("[data-portal-words]");
  await words.locator('input[name="issueQuestion"]').fill("Printer, laptop or line down?");
  await words.locator('input[name="issueLabel"]').fill("Tell us");
  await words.locator('input[name="signInText"]').fill("SVNT helps you from 9 to 6.");
  await words.locator('input[name="thanksText"]').fill("{number} is with our engineers. We call you back.");
  await expect(words.locator('input[name="serviceLabel"]')).toHaveAttribute("placeholder", "Service request");
  await shot(page, "1-words");
  await page.locator("form").filter({ has: words }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible({ timeout: 30_000 });

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/login");
  await expect(visitor.getByText("SVNT helps you from 9 to 6.")).toBeVisible();
  await signIn(visitor, made.other, password);
  await visitor.goto("/portal");
  await expect(visitor.getByText("Printer, laptop or line down?")).toBeVisible();
  await expect(visitor.getByText("Tell us")).toBeVisible();
  await expect(visitor.getByText("Something not working?")).toHaveCount(0);
  await expect(visitor.getByText("Need something new?")).toBeVisible();
  await shot(visitor, "2-home");
  await visitor.goto(`/portal/new/${made.templateId}`);
  await visitor.getByLabel("Subject *").fill(`E2E P503 ${run} Printer`);
  await visitor.getByRole("button", { name: "Submit request" }).click();
  await expect(visitor.getByRole("status").filter({ hasText: /\d+ is with our engineers\. We call you back\./ })).toBeVisible({ timeout: 60_000 });
  await visitor.context().close();
});

test("the limits on files are the ones set, on the form and when it is sent", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  await page.goto("/admin/sign-in-rules");
  const card = page.locator("form").filter({ has: page.locator('input[name="maxFiles"]') });
  await card.locator('input[name="maxFiles"]').fill("2");
  await card.locator('input[name="maxFileMb"]').fill("1");
  await card.locator('input[name="alsoBlocked"]').fill("zip");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Up to 2 files, 1 MB each, 25 MB together.")).toBeVisible();
  await shot(page, "3-rules");

  const visitor = await (await browser.newContext()).newPage();
  await signIn(visitor, made.other, password);
  await visitor.goto(`/portal/new/${made.templateId}`);
  await expect(visitor.getByText("Up to 2 files, 1 MB each, 25 MB together.")).toBeVisible();
  await visitor.getByLabel("Subject *").fill(`E2E P503 ${run} Files`);
  const send = async (name: string, kb: number) => {
    await visitor.locator("#files").setInputFiles([{ name, mimeType: "application/octet-stream", buffer: Buffer.alloc(kb * 1024, 1) }]);
    await visitor.getByRole("button", { name: "Submit request" }).click();
  };
  await send("photo.jpg", 1100);
  await expect(visitor.getByText("photo.jpg is larger than 1 MB.")).toBeVisible({ timeout: 60_000 });
  await send("old.zip", 5);
  await expect(visitor.getByText("old.zip: this file type is not allowed.")).toBeVisible({ timeout: 60_000 });
  await visitor.context().close();
});

test("a longer password is asked for from the next change on", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  await page.goto("/admin/sign-in-rules");
  const card = page.locator("form").filter({ has: page.locator('input[name="minPassword"]') });
  await card.locator('input[name="minPassword"]').fill("20");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible({ timeout: 30_000 });

  const visitor = await (await browser.newContext()).newPage();
  await signIn(visitor, made.other, password);
  await visitor.goto("/account");
  await visitor.locator('input[name="current"]').fill(password);
  await visitor.locator('input[name="password"]').fill(`${password}ab`.slice(0, 19));
  await visitor.locator('input[name="confirm"]').fill(`${password}ab`.slice(0, 19));
  await visitor.locator("form").filter({ has: visitor.locator('input[name="current"]') }).getByRole("button", { name: /password/i }).click();
  await expect(visitor.getByText("Use at least 20 characters.")).toBeVisible({ timeout: 30_000 });
  await visitor.context().close();
});

test("a customer's people see its logo and colour; nobody else can fetch the logo", async ({ page, browser }) => {
  test.setTimeout(180_000);
  await asAdmin(page);
  await page.goto(`/admin/customers/${made.customerId}`);
  const card = page.locator("[data-customer-look]");
  await card.locator('input[name="logo"]').setInputFiles([{ name: "logo.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") }]);
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByText("Use a PNG, JPEG, GIF or WebP image.").first()).toBeVisible({ timeout: 30_000 });
  await card.locator('input[name="logo"]').setInputFiles([{ name: "logo.png", mimeType: "image/png", buffer: PNG }]);
  await card.locator('select[name="accent"]').selectOption("teal");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByText("Saved. Its people see it from their next page on.")).toBeVisible({ timeout: 30_000 });
  await expect(card.getByAltText("Current logo")).toBeVisible();
  await shot(page, "4-look");

  const own = await (await browser.newContext()).newPage();
  await signIn(own, made.own, password);
  await own.goto("/portal");
  await expect(own.locator("html")).toHaveAttribute("data-accent", "teal");
  const logo = own.locator(`header img[src^="/customer-logo/${made.customerId}"]`);
  await expect(logo).toBeVisible();
  const answer = await own.request.get((await logo.getAttribute("src"))!);
  expect([answer.status(), answer.headers()["content-type"], answer.headers()["cache-control"]]).toEqual([200, "image/png", "private, max-age=86400"]);
  await own.context().close();

  const other = await (await browser.newContext()).newPage();
  await signIn(other, made.other, password);
  await other.goto("/portal");
  await expect(other.locator("html")).not.toHaveAttribute("data-accent", "teal");
  await expect(other.locator('header img[src^="/customer-logo/"]')).toHaveCount(0);
  expect((await other.request.get(`/customer-logo/${made.customerId}`)).status()).toBe(404);
  await other.context().close();
  // Signed out, the address says nothing either.
  const out = await browser.newContext();
  const refused = await out.request.get(`/customer-logo/${made.customerId}`, { maxRedirects: 0 });
  expect(refused.status()).not.toBe(200);
  await out.close();
});