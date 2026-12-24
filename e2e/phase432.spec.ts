// Phase 432: Setup > Malware scan, as an administrator uses it, against a stand-in for the ClamAV
// daemon that this test runs on a port of this machine. Switching on needs a scanner that answers;
// the test button tries it; a file the scanner names is refused on the form with a plain message,
// written down and told; a clean one is attached; System status has a row for it.
//
// While it is on here, a scanner that is away means "store without a scan", and it is switched off
// again at the end whatever happens: other tests attach files while this one runs.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { startFakeScanner } from "../src/lib/scan/fake-scanner";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const marker = `E2E-P432-BAD-${randomBytes(8).toString("hex")}`;
const task = (args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p432", ...args], { shell: true, encoding: "utf8" });
const answer = (out: string) => JSON.parse(out.split("\n").find((l) => l.startsWith("P432 "))!.slice(5));

test("an administrator switches the malware scan on, and a file the scanner names is refused", async ({ page }) => {
  test.setTimeout(240_000);
  task(["off"]);
  const scanner = await startFakeScanner({ marker });
  // A port where nothing listens.
  const gone = await startFakeScanner();
  const dead = gone.port;
  await gone.close();

  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto("/admin");
    await page.getByRole("link", { name: "Malware scan", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/malware-scan$/);
    await expect(page.getByRole("heading", { level: 1, name: "Malware scan" })).toBeVisible();
    const state = page.locator("[data-scan-state]");
    await expect(state).toHaveAttribute("data-scan-state", "off");
    await expect(state).toContainText("Files are not scanned.");

    // Switching on against a scanner that is not there changes nothing.
    await page.getByLabel("Scan every file sent to the desk").check();
    await page.getByLabel("Scanner host").fill("127.0.0.1");
    await page.getByLabel("Port").fill(String(dead));
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: `Nothing was changed: the scanner at 127.0.0.1:${dead} does not answer.` })).toBeVisible();
    await page.reload();
    await expect(state).toHaveAttribute("data-scan-state", "off");

    // A host that is no host is refused on its field.
    await page.getByLabel("Scanner host").fill("http://clamav/x");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Give the scanner's host name or address, for example clamav.")).toBeVisible();

    // With a scanner that answers it goes on.
    await page.getByLabel("Scan every file sent to the desk").check();
    await page.getByLabel("Scanner host").fill("127.0.0.1");
    await page.getByLabel("Port").fill(String(scanner.port));
    await page.getByLabel("While the scanner does not answer").selectOption("accept");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved. Every file sent to the desk is scanned before it is stored." })).toBeVisible();
    await expect(state).toHaveAttribute("data-scan-state", "on");
    await expect(state).toContainText(`ClamAV 1.4.0 at 127.0.0.1:${scanner.port} looks at every file.`);

    await state.getByRole("button", { name: "Test the scanner" }).click();
    await expect(state.getByRole("status")).toContainText("The scanner works: ClamAV 1.4.0 found the test file (Eicar-Test-Signature) and passed a clean one.");

    // A project to attach files to.
    await page.goto("/projects/new");
    await page.getByLabel("Title", { exact: true }).fill(`E2E P432 ${run} Scanner trial`);
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P432 ${run} Scanner trial`) })).toBeVisible({ timeout: 30_000 });
    const panel = page.getByRole("region", { name: /Attachments/ });
    const attach = async (name: string, text: string) => {
      await page.getByLabel("Files to attach").setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from(text) });
      await page.getByRole("button", { name: "Attach", exact: true }).click();
    };

    // The file the scanner names is refused, in plain words, and not listed.
    const badName = `e2e-p432-${run}-invoice.pdf`;
    await attach(badName, `%PDF-1.4 ${marker}`);
    await expect(page.getByText(`${badName}: the malware scanner found a threat in this file, so nothing was stored.`)).toBeVisible({ timeout: 15_000 });
    await expect(panel).toContainText("No files attached.");

    // A clean one is attached as ever.
    const goodName = `e2e-p432-${run}-plan.pdf`;
    await attach(goodName, "%PDF-1.4 a plan");
    await expect(page.getByText("1 file(s) attached.")).toBeVisible({ timeout: 15_000 });
    await expect(panel.getByRole("list", { name: "Attached files" }).getByRole("link", { name: goodName })).toBeVisible();

    // Written down with the file's name and who sent it, and told under the bell; only the clean file is kept.
    const facts = answer(task(["read", run]));
    expect(facts).toEqual({ found: [[badName, "Fake.Marker", true]], logged: 1, told: true, kept: [goodName] });

    // System status watches the scanner.
    await page.goto("/admin/system-status");
    const check = page.locator('tr[data-check="malwareScan"]');
    await expect(check).toContainText("Malware scan");
    await expect(check).toContainText("ClamAV 1.4.0 looks at every file before it is stored.");

    // Off again from the page.
    await page.goto("/admin/malware-scan");
    await page.getByLabel("Scan every file sent to the desk").uncheck();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved. Files are not scanned." })).toBeVisible();
    await expect(state).toHaveAttribute("data-scan-state", "off");
  } finally {
    task(["off"]);
    await scanner.close();
  }
});
