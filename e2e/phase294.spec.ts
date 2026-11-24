import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 294: a business rule with one action that no longer reads opened with no actions at all, and
// a form rule whose conditions did not all read opened with none of its actions but the editor's
// starting "Show" action, so a save replaced them. Both editors now read the actions one by one, show
// those that read and name the others; saving keeps the ones shown.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "unreadable-actions", ...args], { encoding: "utf8", shell: true });
  const m = /P294 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

/** Saves the page; a Save pressed before the page's script has started does nothing, so it is repeated. */
async function save(page: Page, editPath: RegExp, savedUrl: RegExp) {
  await expect(async () => {
    if (editPath.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
    await page.waitForURL(savedUrl, { timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
}

test("rule editors keep the actions that read and name the others", async ({ page }) => {
  test.setTimeout(150_000);
  const ids = run("make") as { rule: string; form: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

    // Form rule: the readable action is there (not the starting "Show"), the other is named.
    await page.goto(`/admin/form-rules/${ids.form}`);
    const actionsWarning = page.getByRole("alert").filter({ hasText: "One action of this rule can no longer be read" });
    await expect(actionsWarning).toContainText("explode description");
    await expect(actionsWarning).toContainText("left out when the rule runs");
    await expect(page.getByLabel("Action 1", { exact: true })).toHaveValue("hide");
    await expect(page.getByLabel("Field for action 1")).toHaveValue("description");
    await expect(page.getByLabel("Action 2", { exact: true })).toHaveCount(0);
    await save(page, /^\/admin\/form-rules\/[^/]+$/, /\/admin\/form-rules$/);

    // Business rule: the abort action is there, the other is named.
    await page.goto(`/admin/business-rules/${ids.rule}`);
    const ruleWarning = page.getByRole("alert").filter({ hasText: "One action of this rule can no longer be read" });
    await expect(ruleWarning).toContainText("set removedField x");
    await expect(ruleWarning).toContainText("does not run until it is saved again");
    await expect(page.getByLabel("Abort message")).toHaveValue("E2E P294 refused");
    await save(page, /^\/admin\/business-rules\/[^/]+$/, /\/admin\/business-rules$/);

    expect(run("read")).toEqual({ rule: [{ type: "abort", message: "E2E P294 refused" }], form: [{ type: "hide", field: "description" }] });
  } finally {
    run("off");
  }
});
