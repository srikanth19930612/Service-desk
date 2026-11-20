import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 288: an announcement's technician groups, a contract's type, vendor and people to remind, and a
// notification rule's technicians were offered from active choices only. Picked before they were
// switched off, they were not offered: the contract's next save cleared its type and vendor, the rule's
// dropped its technician, and an announcement shared only with such a group could not be saved. They are
// now listed, marked "(inactive)", and kept.

const email = `e2e-p288${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "kept-288", ...args], { encoding: "utf8", shell: true });
  const m = /P288 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("an announcement, a contract and a notification rule keep choices switched off since", async ({ page }) => {
  test.setTimeout(180_000);
  const ids = run("make", email) as { announcement: string; group: string; contract: string; type: string; vendor: string; gone: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

    // The announcement's only share, an inactive group, is offered ticked; the save goes through.
    await page.goto(`/admin/announcements/${ids.announcement}`);
    await expect(page.getByRole("checkbox", { name: "E2E P288 group (inactive)" })).toBeChecked();
    // A click before the page has loaded its script (its message editor is slow to start) sends
    // nothing, so it is repeated until the page moves on; saving it again changes nothing.
    await expect(async () => {
      if (/\/admin\/announcements\/[^/]+$/.test(new URL(page.url()).pathname)) await page.getByRole("button", { name: "Save" }).first().click();
      await page.waitForURL(/\/admin\/announcements(\?|$)/, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });

    // The contract's inactive type and vendor stay chosen when it is saved.
    await page.goto(`/contracts/${ids.contract}/edit`);
    await expect(page.getByLabel("Vendor").locator("option:checked")).toHaveText("E2E P288 vendor (inactive)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForURL(new RegExp(`/contracts/${ids.contract}(\\?|$)`), { timeout: 30_000 });

    // The rule's inactive technician is offered ticked and kept.
    await page.goto("/admin/notifications/approval.missing");
    await expect(page.getByRole("checkbox", { name: "E2E P288 Gone (inactive)" })).toBeChecked();
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 15_000 });

    const saved = run("read");
    expect(saved).toMatchObject({ shares: [ids.group], typeId: ids.type, vendorId: ids.vendor, notifyUserIds: [ids.gone], recipients: [ids.gone] });
  } finally {
    run("off", email);
  }
});
