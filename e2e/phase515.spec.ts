// Phase 515: setting up the phone app in My account. The password typed survives a wrong code, and a
// box left empty is not a wrong try. Someone linked to Microsoft may confirm there instead of
// typing a service desk password. The dev server cannot reach a stand-in for Microsoft, so what
// comes back from there is in phase515.int.test.ts; this covers what the page offers and says.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { base32Decode, totpCode, totpStep } from "../src/lib/auth/totp";
import { E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

const run = randomBytes(4).toString("hex");
const email = `e2e-confirm-${run}${E2E_DOMAIN}`;
const linkedEmail = `e2e-confirm-ms-${run}${E2E_DOMAIN}`;
const password = `E2e-${randomBytes(12).toString("base64url")}1a`;

const task = (args: string[], env: Record<string, string> = {}) =>
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", ...args], { env: { ...process.env, E2E_TMP_PASSWORD: password, ...env }, shell: true, encoding: "utf8" });

const appCode = (key: string) => totpCode(base32Decode(key.replace(/\s/g, "")), totpStep());

test("the password typed stays after a wrong code, and an empty box is not a wrong try", async ({ page }) => {
  test.setTimeout(120_000);
  task(["user", email]);
  await signIn(page, email, password);
  await page.goto("/account");
  // Not linked to Microsoft: nothing about it here.
  await expect(page.getByRole("link", { name: "Confirm with Microsoft" })).toHaveCount(0);
  await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
  const key = (await page.getByTestId("setup-key").textContent())!.trim();
  await expect(page.locator("[data-setup-for]")).toContainText(email);
  const box = page.getByLabel("Your current password");
  const code = page.getByLabel("Code from the app");
  const turnOn = page.getByRole("button", { name: "Turn on" });

  // More empty tries than the five wrong ones that hold the account.
  for (let i = 0; i < 6; i++) {
    await code.fill(appCode(key));
    await turnOn.click();
    await expect(page.getByText("Enter your service desk password.")).toBeVisible();
    await expect(code).toHaveValue("");
  }
  // A wrong code: only the code is typed again.
  await box.fill(password);
  await code.fill(appCode(key) === "000000" ? "000001" : "000000");
  await turnOn.click();
  await expect(page.getByText("That code is not right.", { exact: false })).toBeVisible();
  await expect(box).toHaveValue(password);
  // A wrong password is emptied, so it is not sent a second time by mistake.
  await box.fill("Not-the-password-1");
  await code.fill(appCode(key));
  await turnOn.click();
  await expect(page.getByText("Your current password is not right.")).toBeVisible();
  await expect(box).toHaveValue("");
  await box.fill(password);
  await code.fill(appCode(key));
  await turnOn.click();
  await expect(page.getByText("Two-factor sign-in is on. Other sessions were signed out.")).toBeVisible();
});

test("someone linked to Microsoft may confirm there instead of typing a password", async ({ page }) => {
  test.setTimeout(120_000);
  task(["user", linkedEmail]);
  const before = task(["p515", "on", linkedEmail]).split("\n").find((l) => l.startsWith("P515 "))!.slice(5);
  try {
    await signIn(page, linkedEmail, password);
    await page.goto("/account");
    await expect(page.getByRole("link", { name: "Confirm with Microsoft" })).toHaveAttribute("href", "/auth/entra/confirm");
    await expect(page.getByRole("button", { name: "Set up two-factor sign-in" })).toHaveCount(0);

    // What went wrong at Microsoft is told here, in the desk's own words; nothing else from the address is.
    await page.goto("/account?confirm=not_fresh#two-factor");
    await expect(page.locator("main").getByRole("alert")).toContainText("Microsoft did not ask you to sign in again.");
    // Choosing the password instead leaves that message behind.
    await page.getByRole("button", { name: "Use my service desk password instead" }).click();
    await expect(page.getByLabel("Your current password")).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    // Someone with two accounts here must not delete the other one's entry in the app.
    await expect(page.getByText("left an entry for this same account there")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("link", { name: "Confirm with Microsoft", exact: true })).toBeVisible();
    await page.goto("/account?confirm=%3Cb%3Ehello%3C%2Fb%3E#two-factor");
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);

    // The password is still a way, and the page says which one.
    await page.getByRole("button", { name: "Use my service desk password instead" }).click();
    await expect(page.getByLabel("Your current password")).toBeVisible();
    await expect(page.getByText("not your Microsoft password")).toBeVisible();
    await expect(page.getByRole("link", { name: "Confirm with Microsoft instead" })).toHaveAttribute("href", "/auth/entra/confirm");
  } finally {
    task(["p515", "off"], { E2E_P515_BEFORE: before });
  }
});
