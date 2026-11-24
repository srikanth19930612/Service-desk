import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 292: a custom action's editor offered active choices only. An approver, task template, group
// or follow-up action switched off since showed nothing picked, and picking anything in the same box
// dropped it. They are now listed, marked "(inactive)" (a removed one as "A removed value"), and kept.

const email = `e2e-p292${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "action-kept", ...args], { encoding: "utf8", shell: true });
  const m = /P292 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

/** Saves the action's page; a Save pressed before the page's script has started does nothing, so it is repeated. */
async function save(page: Page) {
  await expect(async () => {
    if (/\/admin\/custom-actions\/[^/?]+$/.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
    await page.waitForURL(/\/admin\/custom-actions\?kind=/, { timeout: 5_000 });
  }).toPass({ timeout: 45_000 });
}

test("a custom action shows and keeps choices switched off or removed since", async ({ page }) => {
  test.setTimeout(180_000);
  const ids = run("make", email) as { approval: string; task: string; timer: string; gone: string; template: string; group: string; followUp: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

    // Approval: the inactive approver and the removed one are picked; one more pick keeps both.
    await page.goto(`/admin/custom-actions/${ids.approval}`);
    const approvers = page.getByLabel(/^Approvers/);
    await expect(approvers.locator("option:checked")).toHaveText(["E2E P292 Gone (inactive)", "A removed value"]);
    const another = approvers.locator("option").first();
    const anotherId = await another.getAttribute("value");
    await another.click({ modifiers: ["Control"] });
    await expect(approvers.locator("option:checked")).toHaveCount(3);
    await save(page);

    // Task: the inactive template and group show as chosen and are kept.
    await page.goto(`/admin/custom-actions/${ids.task}`);
    await expect(page.getByLabel("Task template").locator("option:checked")).toHaveText("E2E P292 template (inactive)");
    await expect(page.getByLabel(/^Group/).locator("option:checked")).toHaveText("E2E P292 group (inactive)");
    await save(page);

    // Timer: the inactive follow-up action is picked; one more pick keeps it.
    await page.goto(`/admin/custom-actions/${ids.timer}`);
    const onEnd = page.getByLabel("When the timer ends, run");
    await expect(onEnd.locator("option:checked")).toHaveText(/^E2E P292 follow-up \(Webhook\) \(inactive\)$/);
    await save(page);

    const saved = run("read") as { approval: { approverIds: string[] }; task: { templateId: string; groupId: string }; timer: { onEnd: string[] } };
    expect([...saved.approval.approverIds].sort()).toEqual([anotherId, ids.gone, "removed-p292"].sort());
    expect(saved.task).toMatchObject({ templateId: ids.template, groupId: ids.group });
    expect(saved.timer.onEnd).toEqual([ids.followUp]);
  } finally {
    run("off", email);
  }
});
