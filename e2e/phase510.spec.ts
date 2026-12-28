// Phase 510: every login of a site in one place. A password keeper brings in one site from a file
// (five servers, two storages, thirty switches, the video software), finds them under one line that
// counts them, by host name too. A file that is not in the desk's format is refused and none of it is
// shown (Phase 512). An administrator finds the password manager named in Setup.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { FORMAT_COLUMNS } from "../src/lib/vault/format";
import { xlsx } from "../src/lib/xlsx";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const email = `e2e-vault5-${run}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;
const name = (what: string) => `E2E P422 ${run} ${what}`;
const appCode = (key: string, ahead = 0) => totpCode(base32Decode(key.replace(/\s/g, "")), totpStep() + ahead);

const HEAD = FORMAT_COLUMNS.map((c) => c.label);
async function upload(page: Page, content: Uint8Array | string) {
  await page.goto("/passwords/import");
  await page.locator("#vault-file").setInputFiles({ name: "site.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(content) });
  await page.getByRole("button", { name: "Check the file" }).click();
}
/** No page wider than the screen: a wide table scrolls inside its own frame. */
const fits = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

test("one site's logins from one file: counted and found", async ({ page }) => {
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
  await page.getByLabel("Code from your phone app").fill(appCode(key, 1));
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator("[data-vault=open]")).toBeVisible();

  // Files that are not in the format: refused, with nothing of them shown.
  await upload(page, `Site,Name,Password\r\n${made.site},${name("Gate")},Secret-1`);
  await expect(page.getByText("This is not an Excel workbook (.xlsx).")).toBeVisible();
  await upload(page, xlsx([{ name: "Servers", headers: ["Server name", "IP", "Password"], rows: [[name("Gate"), "10.0.0.1", "Secret-1"]] }]));
  await expect(page.getByText("This file is not in the desk's format.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Secret-1");
  // In the format, but the password is one Excel changed: named by its line, and there is nothing to press on with.
  await upload(page, xlsx([{ name: "Passwords", headers: HEAD, rows: [[made.site, "Firewall", name("Gate"), "", "10.0.0.1", "admin", "1.23E+15", ""]] }]));
  await expect(page.getByText("Excel took it for a formula or a long number")).toBeVisible();
  await expect(page.locator("[data-checked]")).toContainText("0 passwords to add. 1 line with a problem, left out until corrected.");
  await expect(page.locator("[data-checked]").getByRole("button")).toBeDisabled();
  await page.goto(`/passwords?q=${encodeURIComponent(`E2E P422 ${run}`)}`);
  await expect(page.getByText("A site with nothing kept yet:")).toBeVisible();
  await expect(page.locator("[data-login]")).toHaveCount(0);

  // The site: 5 servers, 2 storages, 30 switches with one name, and the video software.
  const row = (system: string, type: string, host: string, address: string, secret: string) => [made.site, type, name(system), host, address, "admin", secret, ""];
  const secret = (i: number) => `Site-${run}-${i}`;
  const lines = [
    ...Array.from({ length: 5 }, (_, i) => row("Server", "Server", `SRV-${run}-${i + 1}`, `10.30.1.${i + 1}`, secret(i))),
    ...Array.from({ length: 2 }, (_, i) => row("Storage", "Storage", `NAS-${run}-${i + 1}`, `10.30.2.${i + 1}`, secret(10 + i))),
    ...Array.from({ length: 30 }, (_, i) => row("Access switch", "Switch", "", `10.30.3.${i + 1}`, secret(20 + i))),
    row("Video software", "Video management (VMS)", `VMS-${run}`, "10.30.4.1", secret(60)),
  ];
  await upload(page, xlsx([{ name: "Passwords", headers: HEAD, rows: lines }]));
  await expect(page.locator("[data-checked]")).toContainText("38 passwords to add.");
  await expect(page.getByRole("table").last()).toContainText(`SRV-${run}-1`);
  await expect(page.getByRole("table").last()).not.toContainText(secret(0));
  await page.getByRole("button", { name: "Add 38 passwords" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added 38 passwords." })).toBeVisible();

  // The site stands on the left with its number; pressed, its types open one under the other (Phase 512).
  await page.goto("/passwords");
  await page.getByRole("navigation", { name: "Sites" }).getByRole("link", { name: `${made.site} 38` }).click();
  await expect(page).toHaveURL(/site=/);
  const group = page.locator("[data-site]");
  await expect(group).toContainText(made.site);
  await expect(group).toContainText(`${made.customer}, 38 passwords`);
  for (const [kind, count] of [["server", 5], ["switch", 30], ["storage", 2], ["vms", 1]] as const) {
    const type = page.locator(`[data-kind=${kind}]`);
    await expect(type.locator("summary")).toContainText(String(count));
    await expect(type.locator("[data-login]")).toHaveCount(count);
  }
  // The first type is open, the others are a press away.
  await expect(page.locator("[data-kind=server] [data-login]").first()).toBeVisible();
  await expect(page.locator("[data-kind=storage] [data-login]").first()).toBeHidden();
  await page.locator("[data-kind=storage] summary").click();
  await expect(page.locator("[data-kind=storage] [data-login]").first()).toBeVisible();
  // By host name, and the password of that one device.
  await page.goto(`/passwords?q=srv-${run}-3`);
  const found = page.locator("[data-login]").filter({ hasText: `SRV-${run}-3` });
  await expect(page.locator("[data-login]")).toHaveCount(1);
  await expect(found).toContainText("10.30.1.3");
  await found.getByRole("button", { name: `Show the password of ${name("Server")}` }).click();
  await expect(found.locator("[data-secret-value]")).toHaveText(secret(2));

  // The host name can be corrected on the login's page.
  await found.getByRole("link", { name: name("Server") }).click();
  await expect(page.getByLabel("Host name")).toHaveValue(`SRV-${run}-3`);
  await page.getByLabel("Host name").fill(`SRV-${run}-3B`);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();

  // On a phone nothing is wider than the screen, and the line over the place can be read whole.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [`/passwords?q=${encodeURIComponent(name(""))}`, "/passwords", "/passwords/new?for=hardware", "/passwords/import"]) {
    await page.goto(path);
    await fits(page);
  }
  await page.goto(`/passwords?q=${encodeURIComponent(name(""))}`);
  const box = (await page.locator("[data-place] h3").first().boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});

test("an administrator finds the password manager in Setup", async ({ page }) => {
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/admin");
  await page.getByRole("link", { name: "Password manager", exact: true }).first().click();
  await expect(page).toHaveURL(/\/admin\/password-manager$/);
  await expect(page.locator("[data-password-manager=on]")).toContainText("Who may open Passwords");
  await expect(page.locator("[data-who-has-access]")).toBeVisible();
  await expect(page.getByRole("link", { name: "Give access" })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await fits(page);
});
