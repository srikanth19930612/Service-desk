// Phase 512: Passwords as a company uses it. An administrator adds a site and its hardware and
// applications, makes a new password, and brings in the rest with the Excel format the desk gives; in
// Setup they give a technician access to one site; the technician finds Passwords in the menu with that
// site only, sees and copies but changes nothing; a password is changed on its line and the one before
// stays under Previous; when the technician leaves, the desk says which passwords to change; and the
// audit log has all of it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { FORMAT_COLUMNS } from "../src/lib/vault/format";
import { xlsx } from "../src/lib/xlsx";
import { readXlsx } from "../src/lib/xlsx-read";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const name = (what: string) => `E2E P422 ${run} ${what}`;
const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

/** Signs in, sets up the phone app and gives a function for the next unused code. */
async function withApp(page: Page, email: string) {
  let last = 0;
  let key = "";
  const code = async () => {
    while (last > totpStep()) await new Promise((r) => setTimeout(r, 1000));
    last = Math.max(last + 1, totpStep());
    return totpCode(base32Decode(key.replace(/\s/g, "")), last);
  };
  await signIn(page, email, password);
  await page.goto("/account");
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  key = (await page.getByTestId("setup-key").textContent())!.trim();
  await page.getByLabel("Your current password").fill(password);
  await page.getByLabel("Code from the app").fill(await code());
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on. Other sessions were signed out.")).toBeVisible();
  return code;
}
async function unlock(page: Page, code: string) {
  await page.getByLabel("Code from your phone app").fill(code);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator("[data-vault=open]")).toBeVisible();
}

test("one technician, one site: given, used, written down, and taken back when they leave", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p512", run], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
  const made = JSON.parse(out.split("\n").find((l) => l.startsWith("P512 "))!.slice(5));

  // The technician has no way in yet: no menu entry, no page.
  const techPage = await (await browser.newContext()).newPage();
  const techCode = await withApp(techPage, made.tech.email);
  await techPage.goto("/passwords");
  await expect(techPage).toHaveURL(/\/forbidden/);

  // A site, a server and an application at it, each from its own button; a new password on the spot.
  const code = await withApp(page, made.boss.email);
  await page.goto("/passwords");
  await unlock(page, await code());
  await page.getByRole("link", { name: "New site" }).click();
  await page.getByLabel("Customer").selectOption({ label: made.customer });
  await page.getByLabel("Site name").fill(made.mill);
  await page.getByRole("button", { name: "Add site" }).click();
  await expect(page.getByText(/already/i).first()).toBeVisible();
  await page.getByLabel("Site name").fill(name("Showroom"));
  await page.getByRole("button", { name: "Add site" }).click();
  await expect(page.getByRole("heading", { name: name("Showroom") })).toBeVisible();
  await expect(page.locator("[data-site]")).toContainText(made.customer);
  await page.getByRole("link", { name: "Add hardware" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name("Billing server"));
  await page.getByLabel("Host name").fill(`BIL-${run}`);
  await page.getByLabel("IP address").fill("10.44.5.1");
  await page.getByLabel("User name").fill("administrator");
  await page.getByRole("button", { name: "Generate" }).click();
  const made1 = await page.getByLabel("Password", { exact: true }).inputValue();
  expect(made1).toHaveLength(20);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "is added." })).toContainText(name("Billing server"));
  await page.getByRole("link", { name: "Add application" }).click();
  await expect(page.getByLabel("Type", { exact: true }).locator("option", { hasText: "Switch" })).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill(name("Payroll"));
  await page.getByLabel("Web address or IP address").fill("https://payroll.example.test");
  await page.getByLabel("User name").fill("admin");
  await page.getByLabel("Password", { exact: true }).fill(`Payroll-${run}!`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  // Its type is the one that stands open.
  await expect(page.locator("[data-kind=application] [data-login]")).toBeVisible();
  await expect(page.locator("[data-kind=server] [data-login]")).toBeHidden();
  await page.getByRole("button", { name: "Generate password" }).click();
  const box = page.getByRole("dialog", { name: "New password" });
  const one = await box.locator("[data-generated]").textContent();
  await box.getByRole("button", { name: "Make another" }).click();
  await expect(box.locator("[data-generated]")).not.toHaveText(one!);
  await box.getByLabel("Symbols").uncheck();
  await expect(box.locator("[data-generated]")).toHaveText(/^[A-Za-z0-9]{20}$/);
  await box.getByRole("button", { name: "Close" }).click();
  await expect(box).toBeHidden();

  // A site with nothing kept stays in the list for whoever adds passwords, until they ask for the others only.
  await page.goto("/passwords");
  const sites = page.getByRole("navigation", { name: "Sites" });
  await expect(sites.getByRole("link", { name: `${made.depot} none` })).toBeVisible();
  await page.getByRole("link", { name: "Show only these" }).click();
  await expect(sites.getByRole("link", { name: new RegExp(name("Showroom")) })).toBeVisible();
  await expect(sites.getByRole("link", { name: new RegExp(made.depot) })).toHaveCount(0);

  // The rest from Excel: the desk gives the format, and takes it back filled in; one line has no password.
  await page.getByRole("link", { name: "Upload Excel" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download the format" }).click()]);
  expect(download.suggestedFilename()).toBe("passwords-format.xlsx");
  const [fill, lists] = readXlsx(new Uint8Array(readFileSync((await download.path())!)));
  expect(fill.rows.map((r) => r.cells)).toEqual([FORMAT_COLUMNS.map((c) => c.label)]);
  expect(lists.rows.map((r) => r.cells[0])).toEqual(expect.arrayContaining([made.mill, made.depot, name("Showroom")]));
  const [first, core] = [`First-${run}!`, `Core-${run}!`];
  const book = xlsx([
    {
      name: fill.name,
      headers: fill.rows[0].cells,
      rows: [
        [made.mill, "Server", name("Domain controller"), `DC-${run}`, "10.44.0.1", "administrator", first, ""],
        [made.depot, "Server", name("Depot server"), "", "10.44.9.1", "administrator", `Depot-${run}!`, ""],
        [made.mill, "Switch", name("Core switch"), "", "10.44.1.1", "admin", core, ""],
        [made.mill, "Switch", name("Floor switch"), "", "10.44.1.2", "admin", "", ""],
      ],
    },
  ]);
  await page.locator("#vault-file").setInputFiles({ name: "my passwords.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(book) });
  await page.getByRole("button", { name: "Check the file" }).click();
  await expect(page.locator("[data-checked]")).toContainText("3 passwords to add. 1 line with a problem, left out until corrected.");
  await expect(page.getByRole("table").last()).toContainText("Password is missing");
  await expect(page.getByRole("table").last()).not.toContainText(first);
  await page.getByRole("button", { name: "Add 3 passwords" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 3 passwords." })).toContainText("1 line left out");

  // Access is given in Setup: to see and copy, at one site. Half an hour after the code Passwords are still
  // open, one code a working day, but giving access asks for a new one.
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p512-later", made.boss.email], { shell: true });
  await page.goto("/passwords");
  await expect(page.locator("[data-vault=open]")).toContainText("Open until");
  await page.goto("/admin/password-manager");
  await page.getByRole("link", { name: "Give access" }).click();
  await expect(page.locator("[data-vault=locked]")).toContainText("Giving access needs a new code.");
  await page.getByLabel("Technician", { exact: true }).selectOption({ label: `${made.tech.name} (${made.tech.email})` });
  await page.getByLabel("All sites", { exact: true }).check();
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Type the 6-digit code from your phone app first." })).toBeVisible();
  await page.getByLabel("Code from your phone app").fill(await code());
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.locator("[data-vault=fresh]")).toContainText("You can give and change access until");
  await page.getByLabel(/^Only the ones I tick/).check();
  await page.getByLabel("Technician", { exact: true }).selectOption({ label: `${made.tech.name} (${made.tech.email})` });
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(page.getByText("Choose at least one site, or all sites.")).toBeVisible();
  await page.getByLabel("Find a customer or site").fill(made.mill);
  await page.getByLabel(made.mill, { exact: true }).check();
  await page.getByRole("button", { name: "Give access" }).click();
  await expect(page).toHaveURL(/\/admin\/password-manager$/);
  const line = page.getByRole("row").filter({ hasText: made.tech.name });
  await expect(line).toContainText("See and copy");
  await expect(line).toContainText(made.mill);

  // The technician now finds Passwords in the menu, with that site and no other, and may change nothing.
  await techPage.goto("/");
  await techPage.getByRole("link", { name: "Passwords", exact: true }).first().click();
  await unlock(techPage, await techCode());
  await expect(techPage.getByRole("navigation", { name: "Sites" })).toContainText(made.mill);
  await expect(techPage.getByText(made.depot)).toHaveCount(0);
  for (const button of ["New site", "Add hardware", "Add application", "Upload Excel"]) await expect(techPage.getByRole("link", { name: button })).toHaveCount(0);
  await expect(techPage.getByRole("button", { name: "Generate password" })).toHaveCount(0);
  const server = techPage.locator("[data-login]").filter({ hasText: name("Domain controller") });
  await expect(server).toContainText("10.44.0.1");
  await expect(server.getByRole("button", { name: /^Change/ })).toHaveCount(0);
  await server.getByRole("button", { name: `Show the password of ${name("Domain controller")}` }).click();
  await expect(server.locator("[data-secret-value]")).toHaveText(first);
  await techPage.goto(`/passwords?q=${encodeURIComponent(name("Depot server"))}`);
  await expect(techPage.getByText("No password matches.")).toBeVisible();
  for (const path of ["/passwords/new", "/passwords/new-site", "/passwords/import", "/passwords/import/format", "/passwords/log", "/admin/password-manager", "/admin/password-manager/access/new"]) {
    await techPage.goto(path);
    await expect(techPage).toHaveURL(/\/forbidden/);
  }
  // On a phone the list and the site take turns, and nothing is wider than the screen.
  await techPage.setViewportSize({ width: 390, height: 844 });
  await techPage.goto("/passwords");
  await techPage.getByRole("navigation", { name: "Sites" }).getByRole("link", { name: new RegExp(made.mill) }).click();
  await expect(techPage.locator("[data-login]").first()).toBeVisible();
  await fits(techPage);

  // They leave: the list says which password they know. Changed on its line, the list is empty and the one before is kept.
  await page.goto("/admin/password-manager");
  await line.getByRole("link", { name: "Change" }).click();
  await expect(page.getByRole("heading", { name: /knows today/ })).toBeVisible();
  await expect(page.getByRole("table")).toContainText(name("Domain controller"));
  await expect(page.getByRole("table")).not.toContainText(name("Core switch"));
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Take access away" }).click();
  await expect(page.getByRole("button", { name: "Take access away" })).toHaveCount(0);
  await techPage.goto("/passwords");
  await expect(techPage).toHaveURL(/\/forbidden/);
  await techPage.context().close();

  await page.goto("/passwords");
  await page.getByRole("navigation", { name: "Sites" }).getByRole("link", { name: new RegExp(made.mill) }).click();
  const row = page.locator("[data-login]").filter({ hasText: name("Domain controller") });
  await row.getByRole("button", { name: `Change the password of ${name("Domain controller")}` }).click();
  const second = `Second-${run}!`;
  await page.getByLabel(`New password for ${name("Domain controller")}`).fill(second);
  await page.getByRole("button", { name: "Save the new password" }).click();
  const previous = page.locator("[data-login-more] [data-version]");
  await expect(previous).toHaveCount(1);
  await expect(previous).toContainText(`Set by ${made.boss.name}`);
  await previous.getByRole("button", { name: /^Show the password of/ }).click();
  await expect(previous.locator("[data-secret-value]")).toHaveText(first);
  await row.getByRole("button", { name: `Show the password of ${name("Domain controller")}` }).click();
  await expect(row.locator("[data-secret-value]")).toHaveText(second);

  // All of it is in the desk's audit log, with no password in it. The old address of the log leads there.
  await page.goto("/passwords/log");
  await expect(page).toHaveURL(/\/admin\/audit-log\?entity=Credential$/);
  const log = page.getByRole("table");
  for (const what of ["Password access given", "Password access taken away", "Password added", "Password shown", "Password changed"]) await expect(log.getByRole("cell", { name: what, exact: true }).first()).toBeVisible();
  await page.goto(`/admin/audit-log?q=${encodeURIComponent(name("Domain controller"))}`);
  const shown = log.getByRole("row").filter({ hasText: "Password shown" }).filter({ hasText: made.tech.name });
  await expect(shown).toContainText(name("Domain controller"));
  await expect(shown).toContainText(made.mill);
  for (const secret of [first, second, core]) await expect(page.locator("body")).not.toContainText(secret);
});
