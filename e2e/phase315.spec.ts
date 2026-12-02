import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 315: a change's or release's downtime offers the CIs it covers that are no longer the record's
// or are in the trash, marked and chosen, so saving it keeps them; the old form left them out and the
// save dropped them. Global setup removes "E2E " records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { encoding: "utf8", shell: true });
const ids = (out: string) => JSON.parse(/P315 (.+)/.exec(out)![1]);

test("a change's and a release's downtime keep CIs taken off the record or in the trash", async ({ page }) => {
  test.setTimeout(180_000);
  const { change, release, tag } = ids(task("downtime-cis")) as { change: number; release: number; tag: string };
  const ci = (x: string) => `E2E P315 ${tag} ${x}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  const check = async (url: string, region: string, description: string, kind: "change" | "release") => {
    await page.goto(url);
    const row = page.getByRole("region", { name: region, exact: true }).getByRole("row").filter({ hasText: description });
    await expect(row).toContainText(`${ci("A")}, ${ci("B")} (no longer this ${kind}'s), ${ci("C")} (in the trash)`);
    await row.locator("summary").filter({ hasText: "Edit" }).click();
    const form = row.locator("form");
    const select = form.getByLabel("CIs involved");
    // All three are offered and chosen: A as the record's, the other two marked.
    await expect(select.locator("option")).toHaveText([ci("A"), `${ci("B")} (no longer this ${kind}'s)`, `${ci("C")} (in the trash)`]);
    expect(await select.evaluate((s: HTMLSelectElement) => [...s.selectedOptions].map((o) => o.text))).toHaveLength(3);
    // Moving the end keeps all three.
    await form.getByLabel("Scheduled end").fill("2031-07-03T12:00");
    await form.getByRole("button", { name: "Save downtime" }).click();
    await expect(page.getByText("Downtime saved.")).toBeVisible({ timeout: 15_000 });
  };

  await check(`/changes/${change}?tab=planning`, "Downtime schedule", "E2E P315 Change window", "change");
  await check(`/releases/${release}?tab=planning`, "Downtime", "E2E P315 Release window", "release");
  expect(ids(task("downtime-cis-read", tag))).toEqual({ change: ["A", "B", "C"], release: ["A", "B", "C"] });
});
