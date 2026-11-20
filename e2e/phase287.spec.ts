import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 287: a request template's page lists only active additional fields. Saving rebuilt the
// field settings and the layouts from what it listed, so a field switched off lost its "mandatory"
// setting and its place in the layout. Both now carry over. Global setup removes "E2E " records.

const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "template-fields", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P287 (\{.*\})/.exec(out)![1]);
};

test("a template keeps the settings and place of an additional field switched off", async ({ page }) => {
  test.setTimeout(120_000);
  const { template } = run("make") as { template: string };
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/admin/templates/${template}`);
  await expect(page.getByText("E2E P287 old")).toHaveCount(0);
  await page.getByRole("button", { name: "Save" }).first().click();
  await page.waitForURL(/\/admin\/templates$/, { timeout: 30_000 });
  const saved = run("read") as { fieldConfig: Record<string, unknown>; formLayout: { sections: { right: string[] }[] } };
  expect(saved.fieldConfig["cf.e2ep287old"]).toEqual({ hidden: false, required: true });
  expect(saved.formLayout.sections[0].right).toContain("cf.e2ep287old");
});
