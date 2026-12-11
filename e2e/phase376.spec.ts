// Phase 376: the portal dashboard's executive views. A requester allowed their department's and
// their team's requests switches the Dashboard tab between their own figures and those of each
// view. A view's "All requests" is the total of the list tab of the same name, which it opens; the
// requester's own request is counted on My dashboard only.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

const email = `e2e-p376-${Date.now().toString(36)}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p376", ...args], { encoding: "utf8", env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P376 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

type Made = { tag: string; subjects: Record<"own" | "ann1" | "ann2" | "bob" | "cy", string>; department: string[]; team: string[] };
let tag = "";

test.afterAll(() => {
  task("off", tag || "-");
});

const views = (page: Page) => page.getByRole("navigation", { name: "Dashboard view" });

/** Checks a view: its heading, its figures, and that "All requests" opens exactly its list. */
async function view(page: Page, name: string, tab: string, listed: string[], all: string[]) {
  await page.goto("/portal/dashboard");
  await views(page).getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 60_000 });
  await expect(views(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
  const figures = page.getByRole("list", { name: `Figures: ${name}` });
  await expect(figures.getByRole("link", { name: /^All requests/ })).toHaveText(new RegExp(`All requests\\s*${listed.length}\\s*Open and closed`));
  // Only the whole of a view opens a list; its parts are figures.
  await expect(figures.getByRole("link")).toHaveCount(1);
  await expect(figures.getByRole("listitem").filter({ hasText: /^Open/ })).toContainText(String(listed.length - 1));
  await expect(page.getByRole("region", { name: "Requests by status", exact: true })).toContainText(`${listed.length} requests in all`);
  await figures.getByRole("link", { name: /^All requests/ }).click();
  await expect(page).toHaveURL(new RegExp(`/portal/requests\\?tab=${tab}$`), { timeout: 60_000 });
  for (const subject of all) await expect(page.getByRole("link", { name: subject })).toHaveCount(listed.includes(subject) ? 1 : 0);
}

test("a requester switches the Dashboard tab between their own, their department's and their team's figures", async ({ page }) => {
  test.setTimeout(300_000);
  const made = task<Made>("make", email);
  tag = made.tag;
  const all = Object.values(made.subjects);

  await signIn(page, email, password);
  await page.goto("/portal/dashboard");
  await expect(page.getByRole("heading", { level: 1, name: "My dashboard" })).toBeVisible({ timeout: 60_000 });
  await expect(views(page).getByRole("link")).toHaveText(["My dashboard", "My department's requests", "My team's requests"]);
  await expect(views(page).getByRole("link", { name: "My dashboard" })).toHaveAttribute("aria-current", "page");
  // Their own: the one request raised for them.
  await expect(page.getByRole("list", { name: "My figures" }).getByRole("link", { name: /^My open requests/ })).toHaveText(/My open requests\s*1\s*/);

  await view(page, "My department's requests", "department", made.department, all);
  await view(page, "My team's requests", "team", made.team, all);

  // A view the person does not have reads as their own.
  await page.goto("/portal/dashboard?view=site");
  await expect(page.getByRole("heading", { level: 1, name: "My dashboard" })).toBeVisible({ timeout: 60_000 });
});
