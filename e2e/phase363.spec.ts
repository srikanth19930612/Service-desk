// Phase 363: asset self-audit in the portal. A technician starts an audit that asks the people who
// hold its assets to confirm them. The requester is told, sees the notice and the audit on their own
// asset's row, marks it Audited from the keyboard and changes it to Missing with a note; the
// technician sees who answered what and when, and records the asset as found; the requester then
// sees the result with no buttons. Someone else's asset in the same audit never reaches the
// requester. The records are named per run; the database task removes them again.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

type Made = { audit: string; site: string; requester: string; laptop: { name: string; tag: string }; dock: { name: string; tag: string } };

/** Runs the p363 database task and returns what it printed after "P363 ". */
function task<T>(...args: string[]): T {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p363", ...args], { encoding: "utf8", shell: true });
  const line = out.split("\n").find((l) => l.startsWith("P363 "));
  return (line ? JSON.parse(line.slice(5)) : null) as T;
}

const shot = async (page: Page, name: string) => {
  if (process.env.P363_SHOTS) await page.screenshot({ path: `${process.env.P363_SHOTS}/p363-${name}.png`, fullPage: true });
};

test("a requester answers an asset audit in the portal, and the technician's mark wins", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const tag = Date.now().toString(36);
  const made = task<Made>("make", tag);
  const { laptop, dock } = made;
  const note = `Left at the Leeds office ${tag}`;
  const theirs = await browser.newContext();
  try {
    // The technician starts the audit with the switch on.
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto("/assets/audits");
    await page.getByLabel("Audit name").fill(made.audit);
    await page.getByLabel("Site", { exact: true }).selectOption({ label: made.site });
    const ask = page.getByLabel("Ask the people who hold these assets to confirm them");
    await expect(ask).not.toBeChecked();
    await ask.check();
    await page.getByRole("button", { name: "Start audit" }).click();
    await expect(page.getByRole("heading", { level: 1, name: made.audit })).toBeVisible({ timeout: 60_000 });
    const auditUrl = page.url().split("?")[0];
    await expect(page.getByLabel("Ask the people who hold these assets to confirm them")).toBeChecked();
    const answers = page.locator("[data-holder-answers]");
    await expect(answers).toContainText("0 reported missing by their holder");
    await expect(answers).toContainText("2 held by someone and not answered yet");
    await shot(page, "1-audit-started");

    // The requester was told, and the home's My assets says something is waiting.
    const rp = await theirs.newPage();
    await signIn(rp, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
    await rp.goto("/portal/notifications");
    await expect(rp.getByText("Asset audit: please confirm the assets you hold").first()).toBeVisible({ timeout: 60_000 });
    await expect(rp.getByText(made.audit).first()).toBeVisible();
    await rp.goto("/portal");
    await expect(rp.locator("[data-audit-waiting]")).toHaveText("1 asset is waiting for your answer in an asset audit.", { timeout: 60_000 });
    await rp.locator("[data-audit-waiting]").getByRole("link").click();
    await expect(rp).toHaveURL(/\/portal\/assets$/, { timeout: 60_000 });

    // The Assets tab: the notice, and the audit on the row of their own asset.
    const notice = rp.locator("[data-audit-notice]");
    await expect(notice).toContainText("1 asset is waiting for your answer in an asset audit.");
    const row = rp.getByRole("row").filter({ hasText: laptop.name });
    await expect(row).toContainText(`Being audited: ${made.audit}`);
    await expect(row.locator("[data-audit-item]")).toHaveAttribute("data-audit-item", "waiting");
    const audited = rp.getByRole("button", { name: `Mark ${laptop.name} (${laptop.tag}) as Audited` });
    const missing = rp.getByRole("button", { name: `Report ${laptop.name} (${laptop.tag}) as Missing` });
    await expect(audited).toHaveText("Audited");
    await expect(missing).toHaveText("Missing");
    // The other person's asset in the same audit is nowhere on the page.
    const expectNoDock = async (p: Page) => {
      await expect(p.getByText(dock.name)).toHaveCount(0);
      await expect(p.getByText(dock.tag)).toHaveCount(0);
      await expect(p.getByRole("button", { name: new RegExp(dock.tag) })).toHaveCount(0);
    };
    await expectNoDock(rp);
    await shot(rp, "2-portal-waiting");

    // Audited, from the keyboard: the button takes focus and Enter presses it.
    await audited.focus();
    await expect(audited).toBeFocused();
    await rp.keyboard.press("Enter");
    const result = row.locator("[data-audit-result]");
    await expect(result).toContainText("Audited (your answer", { timeout: 60_000 });
    await expect(row.locator("[data-audit-item]")).toHaveAttribute("data-audit-item", "answered");
    await expect(row.getByText("Thanks. Recorded as Audited.")).toBeVisible();
    await expect(notice).toHaveCount(0);
    await shot(rp, "3-portal-audited");

    // Changed to Missing, with a note.
    await rp.getByLabel(`Note for ${laptop.name} (optional)`).fill(note);
    await missing.click();
    await expect(result).toContainText("Missing (your answer", { timeout: 60_000 });
    await expect(result).toContainText(`Your note: ${note}`);
    await expect(rp.getByLabel(`Note for ${laptop.name} (optional)`)).toHaveValue(note);
    await expectNoDock(rp);
    await shot(rp, "4-portal-missing");

    // The technician finds what the holders reported missing: who said so, when, and their note.
    await page.goto(auditUrl);
    await expect(answers).toContainText("1 reported missing by their holder", { timeout: 60_000 });
    await expect(answers).toContainText("1 held by someone and not answered yet");
    await answers.getByRole("link", { name: "1 reported missing by their holder" }).click();
    await expect(page).toHaveURL(/show=MISSING&by=holder/);
    const item = page.getByRole("row").filter({ hasText: laptop.tag });
    await expect(item.locator("[data-holder-answer]")).toContainText(`Marked Missing by the holder: ${made.requester} · `);
    await expect(item).toContainText(`Holder's note: ${note}`);
    await expect(page.getByRole("row").filter({ hasText: dock.tag })).toHaveCount(0);
    await shot(page, "5-audit-holder-missing");

    // The technician scans the tag: the item is found, by the technician, and no longer the holder's answer.
    await page.getByLabel("Asset tag").fill(laptop.tag);
    await page.getByRole("button", { name: "Record as found" }).click();
    await expect(page.getByText(`${laptop.tag} ${laptop.name}: found.`)).toBeVisible({ timeout: 60_000 });
    await expect(answers).toContainText("0 reported missing by their holder");
    await page.goto(`${auditUrl}?show=FOUND`);
    const found = page.getByRole("row").filter({ hasText: laptop.tag });
    await expect(found).toContainText("Found");
    await expect(found.locator("[data-holder-answer]")).toHaveCount(0);
    await expect(found).not.toContainText(note);
    await shot(page, "6-audit-overridden");

    // The requester sees the result, and nothing to press.
    await rp.reload();
    await expect(result).toHaveText("Audited (recorded by the IT team)", { timeout: 60_000 });
    await expect(row.locator("[data-audit-item]")).toHaveAttribute("data-audit-item", "recorded");
    await expect(row.getByRole("button")).toHaveCount(0);
    await expect(rp.getByRole("button", { name: new RegExp(laptop.tag) })).toHaveCount(0);
    await expect(rp.getByLabel(`Note for ${laptop.name} (optional)`)).toHaveCount(0);
    await expect(row).not.toContainText(note);
    await expect(notice).toHaveCount(0);
    await expectNoDock(rp);
    await shot(rp, "7-portal-recorded");
    // The audit's own page is not the requester's to open.
    await rp.goto(auditUrl);
    await expect(rp.getByRole("heading", { level: 1, name: made.audit })).toHaveCount(0);
    await expectNoDock(rp);

    // Closed, the audit leaves the requester's Assets tab.
    page.on("dialog", (d) => d.accept());
    await page.goto(auditUrl);
    await page.getByRole("button", { name: "Close audit" }).click();
    await expect(page.getByText(/· closed /)).toBeVisible({ timeout: 60_000 });
    await rp.goto("/portal/assets");
    await expect(rp.getByRole("row").filter({ hasText: laptop.name })).toBeVisible();
    await expect(rp.getByText("Being audited")).toHaveCount(0);
    await expect(rp.getByRole("columnheader", { name: "Audit" })).toHaveCount(0);
  } finally {
    await theirs.close();
    task("off", tag);
  }
});
