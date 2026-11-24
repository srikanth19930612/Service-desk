import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 293: a business rule's, trigger's, technician group's and person's site, a person's "Reports
// to", and the status and custom action a business rule's actions name were offered from active ones
// only. A site switched off since showed "All sites" (or "None") and was cleared by the next save, so
// the rule, trigger or group then applied to every site; the manager was cleared too. They are now
// listed, marked "(inactive)", and kept.

const email = `e2e-p293${E2E_DOMAIN}`;
const managerEmail = `e2e-p293m${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "site-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P293 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

/** Saves the page; a Save pressed before the page's script has started does nothing, so it is repeated. */
async function save(page: Page, editPath: RegExp, savedUrl: RegExp) {
  await expect(async () => {
    if (editPath.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
    await page.waitForURL(savedUrl, { timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
}

test("rules, triggers, groups and people keep their site and choices switched off since", async ({ page }) => {
  test.setTimeout(240_000);
  const ids = run("make", email, managerEmail) as { site: string; status: string; action: string; manager: string; rule: string; trigger: string; group: string; person: string };
  const site = "E2E P293 site (inactive)";
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

    // Business rule: its site, the status it sets and the custom action it runs.
    await page.goto(`/admin/business-rules/${ids.rule}`);
    await expect(page.locator('select[name="siteId"] option:checked')).toHaveText(site);
    await expect(page.getByLabel("Value", { exact: true }).locator("option:checked")).toHaveText("E2E P293 status (inactive)");
    await expect(page.getByLabel("Custom actions to run").locator("option:checked")).toHaveText("E2E P293 action (inactive)");
    await save(page, /^\/admin\/business-rules\/[^/]+$/, /\/admin\/business-rules$/);

    // Trigger and technician group: their site.
    await page.goto(`/admin/triggers/${ids.trigger}`);
    await expect(page.locator('select[name="siteId"] option:checked')).toHaveText(site);
    await save(page, /^\/admin\/triggers\/[^/]+$/, /\/admin\/triggers$/);
    await page.goto(`/admin/technician-groups/${ids.group}`);
    await expect(page.locator('select[name="siteId"] option:checked')).toHaveText(site);
    await save(page, /^\/admin\/technician-groups\/[^/]+$/, /\/admin\/technician-groups$/);

    // A person: their site and the manager they report to.
    await page.goto(`/admin/users/${ids.person}`);
    await expect(page.locator('select[name="siteId"] option:checked')).toHaveText(site);
    await expect(page.locator('select[name="reportingToId"] option:checked')).toHaveText("E2E P293 Manager (inactive)");
    await save(page, /^\/admin\/users\/[^/]+$/, /\/admin\/users\?type=REQUESTER/);

    const saved = run("read", email) as { rule: { siteId: string; actions: unknown }; trigger: string; group: string; person: { siteId: string; reportingToId: string } };
    expect(saved.rule.siteId).toBe(ids.site);
    expect(saved.rule.actions).toEqual([{ type: "set", field: "statusId", value: ids.status }, { type: "custom", actionIds: [ids.action] }]);
    expect(saved.trigger).toBe(ids.site);
    expect(saved.group).toBe(ids.site);
    expect(saved.person).toEqual({ siteId: ids.site, reportingToId: ids.manager });
  } finally {
    run("off", email, managerEmail);
  }
});
