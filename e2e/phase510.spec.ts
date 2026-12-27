// Phase 510: every login of a site in one place. A password keeper brings in one site from a file
// (five servers, two storages, thirty switches, the video software), finds them under one line that
// counts them, by host name too, and sees in the log what was opened at that site. A file that would
// keep half a password, or the wrong letter, is refused and none of it is shown. An administrator
// finds the password manager named in Setup.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const email = `e2e-vault5-${run}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const name = (what: string) => `E2E P422 ${run} ${what}`;
const appCode = (key: string, ahead = 0) => totpCode(base32Decode(key.replace(/\s/g, "")), totpStep() + ahead);

const HEAD = "Customer,Site,System name,Type,Host name,Address,Port,User name,Password,Notes,Asset tag,Change every (days)";
async function upload(page: Page, content: string | Buffer) {
  await page.goto("/passwords/import");
  await page.locator("#vault-file").setInputFiles({ name: "site.csv", mimeType: "text/csv", buffer: Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8") });
  await page.getByRole("button", { name: "Check file" }).click();
}
/** No page wider than the screen: a wide table scrolls inside its own frame. */
const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("one site's logins from one file: counted, found and logged by site", async ({ page }) => {
  test.setTimeout(240_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p422", "make", email, run], { env: { ...process.env, E2E_TMP_PASSWORD: password }, shell: true, encoding: "utf8" });
  const made = JSON.parse(out.split("\n").find((l) => l.startsWith("P422 "))!.slice(5));

  await signIn(page, email, password);
  await page.goto("/account");
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  const key = (await page.getByTestId("setup-key").textContent())!.trim();
  await page.getByLabel("Your current password").fill(password);
  await page.getByLabel("Code from the app").fill(appCode(key));
  await page.getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Two-factor sign-in is on. Other sessions were signed out.")).toBeVisible();
  await page.goto("/passwords");
  await page.getByLabel("Code from your authenticator app").fill(appCode(key, 1));
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator("[data-vault=open]")).toBeVisible();

  // Files that would keep a wrong password: refused, by line or as a whole, with nothing of them shown.
  await upload(page, [HEAD, `${made.customer},${made.site},${name("Gate")},Firewall,,10.0.0.1,,admin,LeftHalf-1,RightHalf-1,,,`].join("\r\n"));
  await expect(page.getByText("This line has 13 values, but the first line names 12 columns.")).toBeVisible();
  for (const half of ["LeftHalf-1", "RightHalf-1"]) await expect(page.locator("body")).not.toContainText(half);
  // Pressing on regardless adds nothing: the server checks the file again.
  await page.getByRole("button", { name: "Add the logins" }).click();
  await expect(page.getByText("1 row(s) need fixing. Nothing was added.")).toBeVisible();
  await page.goto(`/passwords?q=${encodeURIComponent(`E2E P422 ${run}`)}`);
  await expect(page.getByText("No login matches.")).toBeVisible();
  for (const encoding of ["latin1", "utf16le"] as const) {
    await upload(page, Buffer.from([HEAD, `,,${name("Gate")},Firewall,,,,admin,Pound-\u00a35,,,`].join("\r\n"), encoding));
    await expect(page.getByText("The file is not saved as UTF-8")).toBeVisible();
  }

  // The site: 5 servers, 2 storages, 30 switches with one name, and the video software.
  const row = (system: string, type: string, host: string, address: string, secret: string) => `${made.customer},${made.site},${name(system)},${type},${host},${address},,admin,${secret},,,`;
  const secret = (i: number) => `Site-${run}-${i}`;
  const lines = [
    ...Array.from({ length: 5 }, (_, i) => row("Server", "Server", `SRV-${run}-${i + 1}`, `10.30.1.${i + 1}`, secret(i))),
    ...Array.from({ length: 2 }, (_, i) => row("Storage", "NAS", `NAS-${run}-${i + 1}`, `10.30.2.${i + 1}`, secret(10 + i))),
    ...Array.from({ length: 30 }, (_, i) => row("Access switch", "Switch", "", `10.30.3.${i + 1}`, secret(20 + i))),
    row("Video software", "VMS", `VMS-${run}`, "10.30.4.1", secret(60)),
  ];
  await upload(page, [HEAD, ...lines].join("\r\n"));
  await expect(page.getByText("All 38 rows look fine: 38 to add.")).toBeVisible();
  await expect(page.getByRole("table")).toContainText(`SRV-${run}-1`);
  await expect(page.getByRole("table")).not.toContainText(secret(0));
  await page.getByRole("button", { name: "Add the logins" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 38 logins; every password is sealed." })).toBeVisible();

  // One line over the site says what it has; choosing the site leaves only its logins.
  await page.goto("/passwords");
  await page.getByLabel("Site", { exact: true }).selectOption({ label: `${made.site} (${made.customer})` });
  await page.getByRole("button", { name: "Find" }).click();
  await expect(page).toHaveURL(/site=/);
  const group = page.locator("[data-site-group]");
  await expect(group).toHaveCount(1);
  await expect(group).toContainText(`${made.customer} / ${made.site}`);
  await expect(group).toContainText("38 logins: Server 5, Switch 30, Storage 2, Video management (VMS) 1");
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(40);
  // By kind, the count follows.
  await page.getByLabel("Kind").selectOption({ label: "Storage" });
  await page.getByRole("button", { name: "Find" }).click();
  await expect(group).toContainText("2 logins: Storage 2");
  // By host name, and the password of that one device.
  await page.goto(`/passwords?q=srv-${run}-3`);
  const found = page.getByRole("table").getByRole("row").filter({ hasText: `SRV-${run}-3` });
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(3);
  await expect(found).toContainText("10.30.1.3");
  await found.getByRole("button", { name: `Show the password of ${name("Server")}` }).click();
  await expect(found.locator("[data-secret-value]")).toHaveText(secret(2));

  // The host name can be corrected on the login's page.
  await found.getByRole("link", { name: name("Server") }).click();
  await expect(page.getByLabel("Host name")).toHaveValue(`SRV-${run}-3`);
  await page.getByLabel("Host name").fill(`SRV-${run}-3B`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // The log says at which site, and can be narrowed to it.
  await page.goto("/passwords/log");
  await page.getByLabel("Site", { exact: true }).selectOption({ label: `${made.site} (${made.customer})` });
  await page.getByLabel("What", { exact: true }).selectOption({ label: "Password shown" });
  await page.getByRole("button", { name: "Find" }).click();
  const log = page.getByRole("table");
  await expect(log.getByRole("row")).toHaveCount(2);
  await expect(log).toContainText("E2E P422 Keeper");
  await expect(log).toContainText(`${made.customer} / ${made.site}`);
  await expect(log).not.toContainText(secret(2));

  // On a phone nothing is wider than the screen, and the line over the site can be read whole.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [`/passwords?q=${encodeURIComponent(name(""))}`, "/passwords/log", "/passwords/import"]) {
    await page.goto(path);
    await fits(page);
  }
  await page.goto(`/passwords?q=${encodeURIComponent(name(""))}`);
  const box = (await group.locator("span").first().boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test("an administrator finds the password manager in Setup", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin");
  await page.getByRole("link", { name: "Password manager", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/password-manager$/);
  await expect(page.locator("[data-password-manager=on]")).toContainText("Password manager: on");
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
});
