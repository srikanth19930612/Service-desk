import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 286: a request template's service category, portal sites and stage approvers were offered
// from active choices only. A category or site switched off after it was chosen was lost on the next
// save (no portal site at all means everyone may use the template), and an approver switched off was
// not shown. They are now listed, marked "(inactive)", and kept.

const email = `e2e-p286${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "template-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P286 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a template keeps its category, portal site and approver switched off since", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { template: string; category: string; site: string; gone: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/templates/${ids.template}`);
    await expect(page.getByLabel("Service category").locator("option:checked")).toHaveText("E2E P286 category (inactive)");
    await expect(page.locator('select[name="visSites"] option:checked')).toHaveText("E2E P286 site (inactive)");
    await expect(page.getByLabel("Stage 1 approvers").locator("option:checked")).toHaveText(/E2E P286 Gone .*\(inactive\)/);
    await page.getByRole("button", { name: "Save" }).first().click();
    await page.waitForURL(/\/admin\/templates$/, { timeout: 30_000 });
    const saved = run("read") as { serviceCategoryId: string; visibility: { siteIds: string[] }; approvalConfig: { approvers: { userId?: string }[] }[] };
    expect(saved.serviceCategoryId).toBe(ids.category);
    expect(saved.visibility.siteIds).toEqual([ids.site]);
    expect(saved.approvalConfig[0].approvers).toEqual([{ type: "user", userId: ids.gone }]);
  } finally {
    run("off");
  }
});
