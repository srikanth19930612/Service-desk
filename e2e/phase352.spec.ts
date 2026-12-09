// Phase 352: "My pending surveys" on the portal home. A requester sees their own waiting survey,
// opens it signed in, answers it, and it leaves the widget. Somebody else's survey cannot be opened,
// and the widget goes with the satisfaction survey's switch.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p352", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P352 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

test.afterAll(() => {
  task("off");
});

test("a requester answers their own pending survey from the home widget; nobody else's opens", async ({ page, browser }) => {
  test.setTimeout(180_000);
  // The subjects carry this run's tag: a retry never finds the first attempt's survey.
  const made = task<{ id: string; otherId: string; number: number; subject: string; otherSubject: string; thanks: string; answered: string }>("make");

  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal");
  const widget = page.getByRole("region", { name: "My pending surveys" });
  const row = widget.getByRole("listitem").filter({ hasText: made.subject });
  await expect(row).toBeVisible({ timeout: 60_000 });
  // The request's reference, when the survey was sent, and nothing of the colleague's survey.
  await expect(row).toContainText(new RegExp(`${made.number} · Sent `));
  await expect(widget.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByText(made.otherSubject)).toHaveCount(0);

  // Somebody else's survey is not there to open, by its address either.
  expect((await page.goto(`/portal/surveys/${made.otherId}`))?.status()).toBe(404);
  await expect(page.getByText(made.otherSubject)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send feedback" })).toHaveCount(0);

  // The row opens the survey: the emailed link's form, inside the portal.
  await page.goto("/portal");
  await row.getByRole("link", { name: /^Take the survey for / }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/surveys/${made.id}$`), { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: "How did we do?" })).toBeVisible();
  await expect(page.getByText(made.subject)).toBeVisible();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Send feedback" }) });
  // An answer for every question: the first choice of each.
  const questions = form.locator("fieldset fieldset");
  for (let i = 0; i < (await questions.count()); i++) {
    const choice = questions.nth(i).locator("label").first();
    if (await choice.count()) await choice.click();
  }
  await form.getByLabel("Anything else you want to tell us?").fill("E2E P352 fixed the same day");
  // The form is slow to wake: press Send until the answers are in.
  await expect(async () => {
    const send = form.getByRole("button", { name: "Send feedback" });
    if (await send.count()) await send.click();
    await expect(page.getByRole("status").filter({ hasText: made.thanks })).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 90_000 });
  expect(task<{ answered: boolean }>("answered", made.id).answered).toBe(true);
  expect(task<{ answered: boolean }>("answered", made.otherId).answered).toBe(false);

  // The thanks stay up, with nothing left to send.
  await expect(page.getByRole("status").filter({ hasText: made.thanks })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send feedback" })).toHaveCount(0);

  // Answered, it has left the widget, without a reload: the browser's Back button shows Home
  // afresh, not the page as it was. The widget says so like its neighbours.
  await page.goBack();
  await expect(page).toHaveURL(/\/portal$/);
  await expect(widget.getByText("No surveys are waiting for you.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(made.subject)).toHaveCount(0);
  await page.reload();
  await expect(widget.getByText("No surveys are waiting for you.")).toBeVisible();
  // Its address now gives the survey's "already answered" message, with nothing to send.
  await page.goto(`/portal/surveys/${made.id}`);
  await expect(page.getByText(made.answered)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send feedback" })).toHaveCount(0);

  // Setup offers the widget to home pages, last on a new page.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-pages/new");
  await expect(admin.getByLabel("My pending surveys")).toHaveValue("5", { timeout: 60_000 });
  await admin.context().close();

  // With the satisfaction survey switched off, the home has no such widget.
  task("switch", "off");
  await page.goto("/portal");
  await expect(page.getByRole("heading", { name: "My summary" })).toBeVisible();
  await expect(widget).toHaveCount(0);
});
