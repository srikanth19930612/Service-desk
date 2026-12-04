// Phase 339: requester portal quick wins — an approver opens the request from Approvals, a manager's
// team view, the knowledge base by topic with its most read articles on Home, and the portal title.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asRequester = (page: Page) => signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
const asColleague = (page: Page) => signIn(page, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

/** Runs the p339 database task and returns what it printed after "P339 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p339", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P339 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

test("a requester asked to approve a request opens it from their Approvals page, read only", async ({ page }) => {
  const r = task<{ number: number; subject: string }>("approval");
  try {
    await asColleague(page);
    await page.goto("/approvals");
    await page.getByRole("main").getByRole("link", { name: r.subject }).click();
    await expect(page).toHaveURL(new RegExp(`/portal/requests/${r.number}\\?tab=approvals$`));
    await expect(page.getByRole("heading", { name: r.subject })).toBeVisible();
    await expect(page.getByText("You can read this request because you are asked to approve it.")).toBeVisible();
    await expect(page.getByText("This request is waiting for your approval.")).toBeVisible();
    // Acting on it stays with the requester: no reply box here.
    await expect(page.getByRole("button", { name: /^Send/ })).toHaveCount(0);
    await page.getByRole("link", { name: "Decide on your Approvals page" }).click();
    await expect(page).toHaveURL(/\/approvals$/);
  } finally {
    // The colleague should not be left with an approval other specs do not expect.
    task("approval-off", String(r.number));
  }
});

test("a manager allowed to see their team's requests gets them as a view", async ({ page }) => {
  await asColleague(page);
  await page.goto("/portal/requests?tab=team");
  // Off: no such view, the list falls back to the person's own open requests.
  await expect(page.getByRole("heading", { name: "My open requests" })).toBeVisible();
  try {
    const r = task<{ number: number; subject: string }>("team", "on");
    await page.goto("/portal/requests?tab=team");
    await expect(page.getByRole("heading", { name: "My team's requests" })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: r.subject });
    await expect(row).toContainText("E2E Requester");
    await row.getByRole("link", { name: r.subject }).click();
    await expect(page.getByText("You can read this request because it was raised by someone who reports to you.")).toBeVisible();
  } finally {
    task("team", "off");
  }
});

test("the knowledge base is browsed by topic and its most read article leads Home", async ({ page }) => {
  const kb = task<{ topic: string; title: string; number: number }>("kb");
  try {
    await asRequester(page);
    const popular = page.getByRole("region", { name: "Popular solutions" });
    await expect(popular.getByRole("listitem").first()).toContainText(kb.title);
    await page.goto("/portal/solutions");
    const topics = page.getByRole("navigation", { name: "Solution topics" });
    await topics.getByRole("link", { name: new RegExp(kb.topic) }).first().click();
    await expect(page).toHaveURL(/\/portal\/solutions\?topic=/);
    await expect(page.getByRole("heading", { name: kb.topic })).toBeVisible();
    await expect(page.getByRole("link", { name: kb.title })).toBeVisible();
    // A search keeps to the topic picked: a word of the article finds it, another topic's does not show.
    await page.goto(`${page.url()}&q=jam`);
    await expect(page.getByRole("link", { name: kb.title })).toBeVisible();
    await topics.getByRole("link", { name: /^All solutions/ }).click();
    await expect(page.getByRole("heading", { name: "All solutions" })).toBeVisible();
  } finally {
    task("kb-off", String(kb.number));
  }
});

test("the portal's top bar shows the title set in Setup, else the instance name", async ({ page, browser }) => {
  const ctx = await browser.newContext();
  const admin = await ctx.newPage();
  await asAdmin(admin);
  const save = async (title: string) => {
    await admin.goto("/admin/portal-settings");
    await admin.getByLabel("Portal title").fill(title);
    await admin.getByLabel("Portal title").locator("xpath=ancestor::form").getByRole("button", { name: "Save" }).click();
    await expect(admin.getByText("Settings saved.").first()).toBeVisible();
  };
  try {
    await save("E2E P339 Help Center");
    await asRequester(page);
    await expect(page.getByRole("banner").getByRole("link", { name: "E2E P339 Help Center" })).toBeVisible();
    await save("");
    await page.reload();
    await expect(page.getByRole("banner").getByRole("link", { name: "E2E P339 Help Center" })).toHaveCount(0);
    await expect(page.locator('header a[href="/portal"]')).toBeVisible();
  } finally {
    await save("");
    await ctx.close();
  }
});
