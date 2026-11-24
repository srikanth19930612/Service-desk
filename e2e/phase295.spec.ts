import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 295: a select whose stored choice its list no longer offers (switched off since) showed the
// placeholder and the next save cleared it: a department's site and head, a problem template's life
// cycle ("None" lets problems make any status change), a project's type. Every such select now lists
// the stored choice as "Current choice (not in this list)", chosen, and the saves keep it.

const email = `e2e-p295${E2E_DOMAIN}`;
const CURRENT = "Current choice (not in this list)";
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "select-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P295 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

/** Saves the page; a Save pressed before the page's script has started does nothing, so it is repeated. */
async function save(page: Page, editPath: RegExp, savedUrl: RegExp, button = "Save") {
  try {
    await expect(async () => {
      if (editPath.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: button, exact: true }).first().click();
      await page.waitForURL(savedUrl, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
  } catch (err) {
    const alerts = await page.getByRole("alert").allInnerTexts().catch(() => []);
    throw new Error(`Not saved at ${page.url()}: ${alerts.join(" | ") || "no message"}`, { cause: err });
  }
}

test("selects keep a stored choice their list no longer offers", async ({ page }) => {
  test.setTimeout(180_000);
  const ids = run("make", email) as { site: string; head: string; dept: string; cycle: string; template: string; type: string; project: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

    // A problem template's life cycle: cleared, problems could make any status change.
    await page.goto(`/admin/problem-templates/${ids.template}`);
    await expect(page.locator('select[name="lifeCycleId"] option:checked')).toHaveText(CURRENT);
    await save(page, /^\/admin\/problem-templates\/[^/]+$/, /\/admin\/problem-templates$/);

    // A department's site and head.
    await page.goto(`/admin/departments/${ids.dept}`);
    await expect(page.locator('select[name="siteId"] option:checked')).toHaveText(CURRENT);
    await expect(page.locator('select[name="headId"] option:checked')).toHaveText(CURRENT);
    await save(page, /^\/admin\/departments\/[^/]+$/, /\/admin\/departments$/);

    // A project's type (its save also took only active types).
    await page.goto(`/projects/${ids.project}/edit`);
    await expect(page.locator('select[name="typeId"] option:checked')).toHaveText(CURRENT);
    await save(page, /^\/projects\/[^/]+\/edit$/, new RegExp(`/projects/${ids.project}$`), "Save changes");

    expect(run("read")).toEqual({ dept: { siteId: ids.site, headId: ids.head }, template: ids.cycle, project: ids.type });
  } finally {
    run("off", email);
  }
});
