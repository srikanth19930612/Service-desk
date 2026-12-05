// Phase 340: a requester keeps their own custom views of their requests in the portal: conditions
// applied from the builder, saved under My views, edited and deleted. Nobody else sees them.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_OTHER_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { openDetails, signIn } from "./helpers";

/** Runs the p340 database task and returns what it printed after "P340 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p340", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P340 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

const menu = (page: Page, name: string) => page.locator(`details[data-menu="${name}"]`);

test("a requester saves, edits and deletes a custom view of their requests", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const r = task<{ tag: string; printer: string; mail: string }>("make");
  const name = `E2E P340 ${r.tag} My printer`;
  try {
    await signIn(page, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await page.goto("/portal/requests");

    // The builder offers only what a requester sees on a request.
    await openDetails(menu(page, "custom-view"));
    const form = page.getByRole("form", { name: "New custom view" });
    await expect(form.getByLabel("Column 1").locator("option", { hasText: "Group" })).toHaveCount(0);
    await expect(form.getByText("Only you see this view.")).toBeVisible();
    await form.getByLabel("Column 1").selectOption({ label: "Subject" });
    await form.getByLabel("Operator 1").selectOption({ label: "contains" });
    await form.getByLabel("Value 1").fill(`${r.tag} printer`);
    await form.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/\/portal\/requests\?cv=/);
    await expect(page.getByRole("heading", { level: 1, name: "Custom view" })).toBeVisible();
    await expect(page.getByRole("link", { name: r.printer })).toBeVisible();
    await expect(page.getByRole("link", { name: r.mail })).toHaveCount(0);

    // Saved, it is a view of its own, listed under My views.
    await openDetails(menu(page, "custom-view"));
    await form.getByLabel("View name").fill(name);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/saved=/);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expect(page.getByRole("link", { name: r.printer })).toBeVisible();
    await openDetails(menu(page, "views"));
    const mine = page.getByRole("navigation", { name: "My views" });
    await expect(mine.getByRole("link", { name, exact: true })).toBeVisible();

    // Edit: any of printer or mail.
    await mine.getByRole("link", { name: `Edit view ${name}` }).click();
    await expect(page).toHaveURL(/edit=1/);
    const edit = page.getByRole("form", { name: "Edit view" });
    await expect(edit.getByLabel("View name")).toHaveValue(name);
    await edit.getByRole("button", { name: "Add a condition after 1" }).click();
    await edit.getByLabel("Column 2").selectOption({ label: "Subject" });
    await edit.getByLabel("Operator 2").selectOption({ label: "contains" });
    await edit.getByLabel("Value 2").fill(`${r.tag} mailbox`);
    await edit.getByLabel("Match", { exact: true }).selectOption("any");
    await edit.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("link", { name: r.printer })).toBeVisible();
    await expect(page.getByRole("link", { name: r.mail })).toBeVisible();

    // Another requester neither lists nor opens it.
    const viewUrl = page.url();
    const ctx = await browser.newContext();
    const other = await ctx.newPage();
    await signIn(other, E2E_OTHER_EMAIL, process.env.E2E_OTHER_PASSWORD!);
    await other.goto(viewUrl.replace(/^https?:\/\/[^/]+/, ""));
    await expect(other.getByText("That view is gone. Showing your open requests.")).toBeVisible();
    await expect(other.getByRole("link", { name: r.printer })).toHaveCount(0);
    await ctx.close();

    // Delete: back to the open requests.
    await openDetails(menu(page, "views"));
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: `Delete view ${name}` }).click();
    await expect(page.getByRole("heading", { level: 1, name: "My open requests" })).toBeVisible();
    await openDetails(menu(page, "views"));
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  } finally {
    task("off");
  }
});
