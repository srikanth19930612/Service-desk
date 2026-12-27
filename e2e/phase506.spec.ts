// Phase 506: what the re-test of Phases 502 and 504 left. A role for one customer's sites sees and
// changes that customer's maintenance alone, and no gear of a Setup it cannot open. Handing approvals
// on answers once, alike for an unknown address and another company's person. And the Approve and
// Reject buttons of the mails keep their white words on a dark page.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `P506-${randomBytes(12).toString("hex")}`;
const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/p506-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
const said = (out: string) => JSON.parse(out.split("\n").find((l) => l.startsWith("P506 "))!.slice(5));
type Side = { site: string; requester: string; schedule: string; name: string };
let made: { admin: string; a: Side; b: Side; mail: string };

test.beforeAll(() => {
  made = said(task("on", run));
});
test.afterAll(() => {
  task("off");
});

test("a role for one customer's sites sees and changes that customer's maintenance alone", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, made.admin, password);
  await page.goto(`/maintenance?q=${run}`);
  await expect(page.locator('a[href^="/admin"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: made.a.name })).toBeVisible();
  await expect(page.getByText(made.b.name)).toHaveCount(0);
  // The search and the calendar.
  await page.goto(`/search?q=${encodeURIComponent(`E2E P506 ${run}`)}`);
  await expect(page.getByRole("link", { name: made.a.name }).first()).toBeVisible();
  await expect(page.getByText(made.b.name)).toHaveCount(0);
  for (const month of [new Date(), new Date(Date.now() + 32 * 86_400_000)].map((d) => d.toISOString().slice(0, 7))) {
    await page.goto(`/maintenance/calendar?month=${month}`);
    await expect(page.getByRole("heading", { name: /Maintenance calendar/ })).toBeVisible();
    await expect(page.locator(`a[href="/maintenance/${made.b.schedule}"]`)).toHaveCount(0);
  }
  // The other customer's schedule by its address.
  expect((await page.goto(`/maintenance/${made.b.schedule}`))!.status()).toBe(404);

  // Their own works.
  await page.goto(`/maintenance/${made.a.schedule}`);
  await page.getByRole("button", { name: "Suspend" }).click();
  await expect(page.getByRole("button", { name: "Activate" })).toBeVisible();
  expect(said(task("active", made.a.schedule))).toBe(false);

  // A page still open when the schedule went to the other customer: the button is refused.
  task("move", made.a.schedule, made.b.site);
  await page.getByRole("button", { name: "Activate" }).click();
  await expect(page.getByText("You cannot change maintenance schedules.").first()).toBeVisible();
  expect(said(task("active", made.a.schedule))).toBe(false);
  task("move", made.a.schedule, made.a.site);
});

test("handing approvals on answers an unknown address and another company's person alike, once", async ({ page }) => {
  await signIn(page, made.a.requester, password);
  const answer = async (p: Page, email: string, until: string) => {
    await p.goto("/account");
    const form = p.locator("form").filter({ has: p.locator('input[name="delegateEmail"]') });
    await form.locator('input[name="delegateEmail"]').fill(email);
    await form.locator('input[name="startsAt"]').fill("2031-05-01T09:00");
    await form.locator('input[name="endsAt"]').fill(until);
    await form.getByRole("button", { name: "Delegate approvals" }).click();
    await expect(form.locator('[role="alert"], [id$="-error"], .text-red-600, .text-red-700').first()).toBeVisible();
    return (await form.innerText()).replace(/\s+/g, " ");
  };
  for (const until of ["2031-05-08T18:00", "2031-04-01T09:00"]) {
    const unknown = await answer(page, `nobody-${run}@e2e.test`, until);
    expect(await answer(page, made.b.requester, until)).toBe(unknown);
    expect(unknown.split("No active person you may hand this to has that email address.").length - 1).toBe(until === "2031-05-08T18:00" ? 1 : 0);
  }
});

test("the buttons of an approval mail stay readable on a dark page", async ({ page }) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.setContent(made.mail);
    const colour = (name: string) => page.getByRole("link", { name }).evaluate((a) => getComputedStyle(a).color);
    expect([await colour("Approve"), await colour("Reject")]).toEqual(["rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
    if (colorScheme === "dark") expect(await colour("An ordinary link")).toBe("rgb(165, 180, 252)");
  }
});