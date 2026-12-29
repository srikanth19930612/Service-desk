// Phase 422: the password vault, as its keeper uses it. A technician with the "Password keeper"
// role sets up an authenticator app, unlocks the vault with a code from it (never with a recovery
// code), adds a login with a generated password, shows and copies it, changes it and still finds
// the one before, adds two more from an Excel file in the desk's format. Who did what is in the audit
// log (phase 512). Someone without the right has no menu entry and no page. The database is then checked: nothing readable in it.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { FORMAT_COLUMNS } from "../src/lib/vault/format";
import { xlsx } from "../src/lib/xlsx";
import { E2E_DOMAIN, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const email = `e2e-vault-${run}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const name = (what: string) => `E2E P422 ${run} ${what}`;

const task = (args: string[], env: Record<string, string> = {}) =>
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p422", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password, ...env }, shell: true, encoding: "utf8" });
const answer = (out: string) => JSON.parse(out.split("\n").find((l) => l.startsWith("P422 "))!.slice(5));

/** The code the app would show `ahead` steps from now. A code works once, so each use takes a later one. */
const appCode = (key: string, ahead = 0) => totpCode(base32Decode(key.replace(/\s/g, "")), totpStep() + ahead);

async function unlock(page: Page, code: string) {
  await page.getByLabel("Code from your phone app").fill(code);
  await page.getByRole("button", { name: "Unlock" }).click();
}

test("a password keeper unlocks the vault and keeps logins; nobody else gets in", async ({ page, browser, context }) => {
  test.setTimeout(240_000);
  const made = answer(task(["make", email, run]));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);

  // The keeper sets up an authenticator app in My account.
  await signIn(page, email, password);
  // Phase 515: until then the vault says what to do, and that Microsoft's own check is another one.
  await page.goto("/passwords");
  await expect(page.locator("[data-vault=no-app]")).toContainText("The check Microsoft makes when you sign in there does not count here");
  await page.goto("/account");
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  const key = (await page.getByTestId("setup-key").textContent())!.trim();
  await page.getByLabel("Your current password").fill(password);
  await page.getByLabel("Code from the app").fill(appCode(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on. Other sessions were signed out.")).toBeVisible();
  const recovery = (await page.getByRole("list", { name: "Recovery codes" }).getByRole("listitem").allTextContents())[0];

  // Passwords is in the menu; the vault is locked and says so.
  await page.goto("/");
  await page.getByRole("link", { name: "Passwords", exact: true }).first().click();
  await expect(page).toHaveURL(/\/passwords$/);
  await expect(page.getByRole("heading", { name: "Passwords", level: 1 })).toBeVisible();
  await expect(page.locator("[data-vault=locked]")).toContainText("Passwords are locked.");
  await expect(page.locator("[data-empty]")).toContainText("No passwords are kept yet");

  // A recovery code does not open it, nor does a wrong code; a fresh code from the app does.
  await unlock(page, recovery);
  await expect(page.locator("[data-vault=locked]").getByRole("alert")).toContainText("Recovery codes do not open the vault");
  await unlock(page, "000000");
  await expect(page.locator("[data-vault=locked]").getByRole("alert")).toContainText(/not right/i);
  await unlock(page, appCode(key, 1));
  await expect(page.locator("[data-vault=open]")).toContainText("Open until");

  // Nothing is kept yet, so every site is there to begin with. Add a firewall at one, with a generated password.
  await page.getByRole("navigation", { name: "Sites" }).getByRole("link", { name: new RegExp(made.site) }).click();
  await expect(page.getByText("Nothing is kept for this site yet")).toBeVisible();
  await page.getByRole("link", { name: "Add hardware" }).click();
  await expect(page).toHaveURL(/\/passwords\/new\?for=hardware&site=/);
  await page.getByLabel("Name", { exact: true }).fill(name("Core firewall"));
  await page.getByLabel("Type", { exact: true }).selectOption({ label: "Firewall" });
  await expect(page.getByLabel("Site").locator("option:checked")).toHaveText(`${made.site} (${made.customer})`);
  await page.getByLabel("IP address").fill("10.20.0.1");
  // What few logins need is folded away.
  await page.getByText("More details").click();
  await page.getByLabel("Port").fill("8443");
  await page.getByLabel("User name").fill("admin");
  await page.getByLabel("Change every (days)").fill("90");
  await page.getByRole("button", { name: "Generate" }).click();
  const first = await page.getByLabel("Password", { exact: true }).inputValue();
  expect(first).toHaveLength(20);
  await page.getByRole("button", { name: "Generate" }).click();
  const generated = await page.getByLabel("Password", { exact: true }).inputValue();
  expect(generated).not.toBe(first);
  const note = `Enable secret ${randomBytes(4).toString("hex")}`;
  await page.getByLabel("Notes").fill(note);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page).toHaveURL(/\/passwords\?site=[a-z0-9]+&added=[a-z0-9]+$/);
  await expect(page.getByRole("status").filter({ hasText: `${name("Core firewall")} is added.` })).toBeVisible();
  await page.locator("[data-login]").getByRole("link", { name: name("Core firewall") }).click();
  await expect(page.getByRole("heading", { name: name("Core firewall"), level: 1 })).toBeVisible();
  // The site said whose it is.
  await expect(page.getByLabel("Customer")).toHaveValue(/.+/);
  const detail = page.url().replace(/\?.*$/, "");

  // The password is dots until Show; Hide puts the dots back.
  const current = page.locator("[data-secret]").first();
  await expect(current.locator("[data-secret-value]")).not.toContainText(generated);
  await current.getByRole("button", { name: `Show the password of ${name("Core firewall")}` }).click();
  await expect(current.locator("[data-secret-value]")).toHaveText(generated);
  await current.getByRole("button", { name: `Hide the password of ${name("Core firewall")}` }).click();
  await expect(current.locator("[data-secret-value]")).not.toContainText(generated);
  // Copy puts it on the clipboard without showing it.
  await current.getByRole("button", { name: `Copy the password of ${name("Core firewall")}` }).click();
  await expect(current.getByRole("status")).toHaveText("Copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(generated);
  // The notes are sealed too.
  await page.getByRole("button", { name: "Show notes" }).click();
  await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue(note);

  // The same password again is refused; a new one is taken and the one before is kept.
  const changeBox = page.getByLabel("New password");
  await changeBox.fill(generated);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("This is the password it already has.")).toBeVisible();
  const second = `Changed-${randomBytes(6).toString("hex")}!`;
  await changeBox.fill(second);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("The password is changed. The one before is kept under Previous passwords.")).toBeVisible();
  const earlier = page.getByRole("table").filter({ hasText: "In use from" });
  await expect(earlier.getByRole("row")).toHaveCount(2);
  await earlier.getByRole("button", { name: `Show the password of ${name("Core firewall")}, version 1` }).click();
  await expect(earlier.locator("[data-secret-value]")).toHaveText(generated);
  await current.getByRole("button", { name: `Show the password of ${name("Core firewall")}` }).click();
  await expect(current.locator("[data-secret-value]")).toHaveText(second);

  // Two more from a file: checked first, previewed without their passwords, then added.
  await page.goto("/passwords/import");
  const filePasswords = [`File-${randomBytes(5).toString("hex")}-A`, `File-${randomBytes(5).toString("hex")}-B`];
  const book = xlsx([
    {
      name: "Passwords",
      headers: FORMAT_COLUMNS.map((c) => c.label),
      rows: [
        [made.site, "Camera or recorder", name("Gate recorder"), "", "10.20.0.9", "admin", filePasswords[0], "Default PIN, changed"],
        [made.site, "Application", name("Mail portal"), "", "https://mail.example.test", "postmaster", filePasswords[1], ""],
      ],
    },
  ]);
  await page.locator("#vault-file").setInputFiles({ name: "logins.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(book) });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.locator("[data-checked]")).toContainText("2 passwords to add.");
  const preview = page.getByRole("table").last();
  await expect(preview).toContainText(name("Gate recorder"));
  await expect(preview).toContainText("Camera or recorder");
  await expect(preview).not.toContainText(filePasswords[0]);
  await expect(preview).not.toContainText("Default PIN");
  await page.getByRole("button", { name: "Add 2 passwords" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 2 passwords." })).toBeVisible();
  // The same file again adds nothing.
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.locator("[data-checked]")).toContainText("0 passwords to add. 2 already here with the same password.");

  // The list finds them, and marks nothing as due yet.
  await page.goto(`/passwords?q=${encodeURIComponent(`E2E P422 ${run}`)}`);
  const list = page.locator("[data-login]");
  await expect(list).toHaveCount(3);
  await expect(page.locator("[data-place]")).toHaveCount(1);
  await expect(list.filter({ hasText: name("Core firewall") })).toContainText("10.20.0.1:8443");
  await expect(page.getByText("Change due")).toHaveCount(0);
  const row = list.filter({ hasText: name("Gate recorder") });
  await row.getByRole("button", { name: `Show the password of ${name("Gate recorder")}` }).click();
  await expect(row.locator("[data-secret-value]")).toHaveText(filePasswords[0]);

  // Who has access and what was done are not here: the first is Setup's, the second the audit log's.
  await page.goto("/passwords");
  for (const gone of ["Log", "Who has access", "Add password"]) await expect(page.getByRole("link", { name: gone, exact: true })).toHaveCount(0);

  // Archived: off the list, not deleted, and back with Restore.
  await page.goto(detail);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible();
  await page.goto(`/passwords?q=${encodeURIComponent(name("Core firewall"))}`);
  await expect(page.getByText("No password matches.")).toBeVisible();
  await page.goto(`/passwords?archived=1&q=${encodeURIComponent(name("Core firewall"))}`);
  await expect(page.locator("[data-login]")).toHaveCount(1);

  // Locked again: nothing opens until the next code.
  await page.getByRole("button", { name: "Lock now" }).click();
  await expect(page.locator("[data-vault=locked]")).toBeVisible();
  await expect(page.getByRole("button", { name: `Show the password of ${name("Core firewall")}` })).toBeDisabled();

  // A technician without the right has no menu entry and no page.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await other.goto("/");
  await expect(other.getByRole("link", { name: "Passwords", exact: true })).toHaveCount(0);
  for (const path of ["/passwords", "/passwords/new", "/passwords/new-site", "/passwords/import", "/passwords/log", detail]) {
    await other.goto(path);
    await expect(other).toHaveURL(/\/forbidden/);
  }
  await other.context().close();

  // The database: sealed values only, every action written down, nothing readable anywhere.
  const kept = answer(task(["read", run], { E2E_P422_NEEDLES: JSON.stringify([generated, second, note, ...filePasswords, "Default PIN"]) }));
  expect(kept.logins).toEqual([
    [name("Core firewall"), "admin", 2, 2, true, true],
    [name("Gate recorder"), "admin", 1, 1, true, true],
    [name("Mail portal"), "postmaster", 1, 1, true, null],
  ]);
  expect(kept.leaks).toBe(0);
  for (const action of ["CREATED", "SHOWN", "COPIED", "NOTES_SHOWN", "CHANGED", "IMPORTED", "ARCHIVED"]) expect(kept.actions).toContain(action);
});