// Phase 179: files on projects and problems (changes and releases use the same panel): attach,
// download, the history, a refused file type, remove, and nothing for a requester (global setup
// removes the "E2E " projects and problems).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function attach(page: Page, name: string, text: string) {
  await page.getByLabel("Files to attach").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await page.getByRole("button", { name: "Attach", exact: true }).click();
}

test("files on a project and a problem: attach, download, history, refuse, remove, and not for requesters", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P179 Storage refresh");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /E2E P179 Storage refresh/ })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  // Attach: the file is listed with its size and who added it.
  const panel = page.getByRole("region", { name: /Attachments/ });
  await expect(panel).toContainText("No files attached.");
  await attach(page, "e2e-p179-plan.txt", "Project plan");
  await expect(page.getByText("1 file(s) attached.")).toBeVisible({ timeout: 15_000 });
  const link = panel.getByRole("list", { name: "Attached files" }).getByRole("link", { name: "e2e-p179-plan.txt" });
  await expect(link).toBeVisible();
  await expect(panel.getByRole("heading")).toContainText("(1)");

  // Download: always as a file.
  const href = (await link.getAttribute("href"))!;
  const res = await page.request.get(href);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(await res.text()).toBe("Project plan");

  // A program is refused.
  await attach(page, "e2e-p179-run.exe", "MZ");
  await expect(page.getByText("e2e-p179-run.exe: this file type is not allowed.")).toBeVisible({ timeout: 15_000 });

  // The history says so.
  await page.goto(`${projectUrl}?tab=history`);
  await expect(page.getByText("File attached").first()).toBeVisible();
  await expect(page.getByText("e2e-p179-plan.txt").first()).toBeVisible();

  // A requester gets nothing, whatever the address.
  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  expect((await requester.request.get(href)).status()).toBe(404);
  await ctx.close();

  // Remove asks first; the file goes, and so does its download.
  await page.goto(projectUrl);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove attachment e2e-p179-plan.txt" }).click();
  // The file's row (and the button with it) leaves the list: the list is the answer.
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.", { timeout: 15_000 });
  expect((await page.request.get(href)).status()).toBe(404);

  // A problem has the same panel.
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill("E2E P179 Disks fill up");
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P179 Disks fill up" })).toBeVisible({ timeout: 30_000 });
  await attach(page, "e2e-p179-log.txt", "disk full at 02:00");
  await expect(page.getByText("1 file(s) attached.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: /Attachments/ }).getByRole("link", { name: "e2e-p179-log.txt" })).toBeVisible();
});
