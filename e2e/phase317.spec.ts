import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 317: a solution's Edit form has the Attachments box records have had since Phase 194: its
// files, each with Remove, and new ones to attach. History records both. Global setup removes "E2E "
// records.

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "solution-files", ...args], { encoding: "utf8", shell: true });
const out = (s: string) => JSON.parse(/P317 (.+)/.exec(s)![1]);
const txt = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });

test("a solution's edit form removes one file and attaches another", async ({ page }) => {
  test.setTimeout(120_000);
  const number = out(task("make")) as number;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto(`/solutions/${number}/edit`);

  const files = page.getByRole("list", { name: "Files on this record" });
  await expect(files.getByRole("link")).toHaveCount(2);
  await expect(files.getByRole("link", { name: "guide.txt" })).toBeVisible();
  await page.getByRole("checkbox", { name: "Remove old.txt" }).check();
  await page.getByLabel("Attachments", { exact: true }).filter({ visible: true }).setInputFiles(txt("e2e-p317-new.txt", "New steps"));
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(new RegExp(`/solutions/${number}$`), { timeout: 30_000 });

  // The article lists the kept and the new file, and the new one downloads.
  const link = page.getByRole("link", { name: "e2e-p317-new.txt" });
  await expect(link).toBeVisible();
  await expect(page.getByRole("link", { name: "guide.txt" })).toBeVisible();
  await expect(page.getByRole("link", { name: "old.txt", exact: true })).toHaveCount(0);
  expect(await (await page.request.get((await link.getAttribute("href"))!)).text()).toBe("New steps");
  expect(out(task("read", String(number)))).toEqual(["e2e-p317-new.txt", "guide.txt"]);

  await page.goto(`/solutions/${number}?tab=history`);
  await expect(page.getByText("File attached")).toBeVisible();
  await expect(page.getByText("Attachment removed")).toBeVisible();
  await expect(page.getByText("old.txt", { exact: true })).toBeVisible();
});
