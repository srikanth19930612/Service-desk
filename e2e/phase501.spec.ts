// Phase 501: a customer's service contracts in the portal. Off until an administrator ticks the
// Contracts tab; then someone who reads all of their company's requests finds the running contracts,
// what they cover and the visits, on a computer and on a phone, and never a price, a remark of the
// desk's own, an ended contract or another customer's.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

type Made = { mine: { number: number; name: string }; theirs: { number: number; name: string }; ended: string; lobby: string };
const run = randomBytes(4).toString("hex");
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p501-tasks.ts", ...args], { env: process.env, shell: true, encoding: "utf8" });
let made: Made;
/** Pictures for the user, only when a folder is named. */
const shots = process.env.P501_SHOTS;

test.beforeAll(() => {
  made = JSON.parse(task("on", run).split("\n").find((l) => l.startsWith("P501 "))!.slice(5));
});
test.afterAll(() => {
  task("off");
});

test("a customer reads the running contracts and visits of their company, without the desk's own notes", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const { mine, theirs } = made;
  const tabLink = page.getByRole("link", { name: "Contracts", exact: true });

  // Not ticked: no tab, and nothing by the address.
  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal");
  await expect(page.getByRole("link", { name: "Requests", exact: true }).first()).toBeVisible();
  await expect(tabLink).toHaveCount(0);
  expect((await page.goto("/portal/contracts"))?.status()).toBe(404);
  expect((await page.goto(`/portal/contracts/${mine.number}`))?.status()).toBe(404);

  // An administrator ticks the tab.
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-settings");
  const box = admin.getByRole("group", { name: /^Portal navigation/ }).getByRole("checkbox", { name: "Contracts" });
  await expect(box).not.toBeChecked();
  await box.check();
  await admin.locator("form").filter({ has: box }).getByRole("button", { name: "Save" }).click();
  await expect(async () => {
    await admin.goto("/admin/portal-settings");
    await expect(box).toBeChecked({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });

  // The list: the running contract, not the ended one and not the other customer's.
  await page.goto("/portal");
  await tabLink.first().click();
  await expect(page).toHaveURL(/\/portal\/contracts$/);
  await expect(page.getByRole("heading", { level: 1, name: "Our service contracts" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: mine.name });
  await expect(row).toContainText("CMC");
  await expect(row).toContainText("Active");
  await expect(row).toContainText(made.lobby);
  await expect(page.getByText(theirs.name)).toHaveCount(0);
  await expect(page.getByText(made.ended)).toHaveCount(0);
  if (shots) await page.screenshot({ path: `${shots}/1-list.png` });

  // The contract: the cover, the promised times, the systems, the visits.
  await row.getByRole("link", { name: mine.name }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/contracts/${mine.number}$`));
  for (const title of ["Included services", "Not included", "Coming visits", "Visits done", "Promised times", "Systems covered"]) await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(page.getByText("LVH/CMC/26")).toBeVisible();
  await expect(page.getByText("Date to be confirmed")).toHaveCount(1);
  await expect(page.getByText(/missed/i)).toHaveCount(0);
  // Not on the page, and not in what the page was sent with either.
  const html = await page.content();
  for (const word of ["PRIVATE", "987654", "987,654", "9,87,654"]) expect(html).not.toContain(word);
  if (shots) await page.screenshot({ path: `${shots}/2-contract.png`, fullPage: true });
  expect((await page.goto(`/portal/contracts/${theirs.number}`))?.status()).toBe(404);

  // On a phone: nothing wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, name] of [["/portal/contracts", "3-phone-list"], [`/portal/contracts/${mine.number}`, "4-phone-contract"]] as const) {
    await page.goto(path);
    await expect(page.getByText(mine.name).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
  }
  await adminCtx.close();
});
