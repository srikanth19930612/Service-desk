import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 308: "Still with this person" also lists the purchase orders waiting on the person's approval,
// each linked to the order, and the CABs they sit on.

const email = `e2e-p308${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "work-purchase", ...args], { encoding: "utf8", shell: true });
  const m = /P308 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a person's page lists purchase orders waiting on their approval and their CABs", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { tech: string; po: string; cab: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    const panel = page.getByRole("region", { name: "Still with this person" });
    await expect(panel.locator('[data-work="purchaseApprovals"]')).toContainText("Purchase orders waiting on their approval: 1");
    await expect(panel.getByRole("link", { name: "E2E P308 CAB" })).toHaveAttribute("href", `/admin/cabs/${ids.cab}`);

    // The order's link opens it.
    await panel.getByRole("link", { name: /E2E P308 laptops/ }).click();
    await expect(page).toHaveURL(new RegExp(`/purchases/${ids.po}`));
    await expect(page.getByText("E2E P308 laptops").first()).toBeVisible();
  } finally {
    run("off", email);
  }
});
