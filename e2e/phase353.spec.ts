// Phase 353: "Consumables given to me" on the portal home. A requester sees the consumables issued
// to them, as the Assets tab lists them, and opens that view from the widget; a colleague sees only
// their own; the widget goes with the portal's Assets tab.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p353", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P353 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

let tag = "";

test.afterAll(() => {
  // Puts the portal's tabs back as well, should the test stop while the Assets tab is hidden.
  task("off", tag || "-");
});

test("a requester sees their own consumables on Home, as the Assets tab lists them; the widget goes with that tab", async ({ page, browser }) => {
  test.setTimeout(180_000);
  // The names carry this run's tag: a retry never finds the first attempt's consumables.
  const made = task<{ tag: string; toner: string; keyboard: string; cable: string; number: number }>("make");
  tag = made.tag;

  await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await page.goto("/portal");
  const widget = page.getByRole("region", { name: "Consumables given to me" });
  const toner = widget.getByRole("listitem").filter({ hasText: made.toner });
  await expect(toner).toBeVisible({ timeout: 60_000 });
  // The amount it gives now (5, later changed to 3), its unit and the day it was given.
  await expect(toner).toContainText("3 cartridge");
  await expect(toner).toContainText("Given on ");
  await expect(toner.getByRole("link")).toHaveCount(0);
  // The keyboard names the requester's own request it was given for.
  const keyboard = widget.getByRole("listitem").filter({ hasText: made.keyboard });
  await expect(keyboard).toContainText("1 each");
  await expect(keyboard.getByRole("link")).toHaveAttribute("href", `/portal/requests/${made.number}`);
  // Nothing of the colleague's cable.
  await expect(page.getByText(made.cable)).toHaveCount(0);

  // The title opens the Assets tab's view of the same name, which lists the same rows.
  await widget.getByRole("link", { name: "Consumables given to me" }).click();
  await expect(page).toHaveURL(/\/portal\/assets\?view=consumables$/, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1, name: "Consumables given to me" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: made.toner })).toContainText("3 cartridge");
  await expect(page.getByRole("row").filter({ hasText: made.keyboard })).toContainText("1 each");
  await expect(page.getByText(made.cable)).toHaveCount(0);

  // The colleague's home has their cable and nothing of the requester's.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
  await other.goto("/portal");
  const theirs = other.getByRole("region", { name: "Consumables given to me" });
  await expect(theirs.getByRole("listitem").filter({ hasText: made.cable })).toContainText("4 m", { timeout: 60_000 });
  await expect(other.getByText(made.toner)).toHaveCount(0);
  await expect(other.getByText(made.keyboard)).toHaveCount(0);
  await other.context().close();

  // Setup offers the widget to home pages, last on a new page.
  const admin = await (await browser.newContext()).newPage();
  await signIn(admin, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await admin.goto("/admin/portal-pages/new");
  await expect(admin.getByLabel("Consumables given to me")).toHaveValue("6", { timeout: 60_000 });
  await admin.context().close();

  // With the portal's Assets tab hidden, the home has no such widget; back on, it returns.
  task("tab", "off");
  await page.goto("/portal");
  await expect(page.getByRole("heading", { name: "My summary" })).toBeVisible();
  await expect(widget).toHaveCount(0);
  await expect(page.getByText(made.toner)).toHaveCount(0);
  task("tab", "on");
  await page.reload();
  await expect(toner).toBeVisible();
});
