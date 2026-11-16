// Phase 188: a request task and a problem's task each keep their own files on their page, as a
// project task does (Phase 181): attach, download, the history, nothing for a requester, remove,
// and the files going with a deleted task (global setup removes the "E2E " requests and problems).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function attach(page: Page, name: string, text: string) {
  await page.getByLabel("Files to attach").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await expect(page.getByText("1 file(s) attached.")).toBeVisible({ timeout: 15_000 });
}

async function addTask(page: Page, recordPath: string, title: string) {
  await page.goto(`${recordPath}?tab=tasks`);
  // Tasks already there have (hidden) edit forms with their own Title.
  await page.getByLabel("Title").filter({ visible: true }).fill(title);
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 30_000 });
  return page.url().split("?")[0];
}

test("a request task and a problem task keep their own files", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // A request task's file: attach, download, history.
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(`E2E P188 ${run} Printer jam`);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P188 ${run} Printer jam` })).toBeVisible({ timeout: 30_000 });
  const requestPath = new URL(page.url()).pathname;
  const taskUrl = await addTask(page, requestPath, `E2E P188 ${run} Order toner`);
  expect(taskUrl).toMatch(/\/tasks\/request\//);
  const panel = page.getByRole("region", { name: /Attachments/ });
  await expect(panel).toContainText("No files attached.");
  await attach(page, "e2e-p188-toner-quote.txt", "Quote for toner");
  const link = panel.getByRole("list", { name: "Attached files" }).getByRole("link", { name: "e2e-p188-toner-quote.txt" });
  const href = (await link.getAttribute("href"))!;
  const res = await page.request.get(href);
  expect(res.status()).toBe(200);
  expect(await res.text()).toBe("Quote for toner");
  await page.goto(`${taskUrl}?tab=history`);
  await expect(page.getByText("File attached").first()).toBeVisible();
  // The request's own files stay apart.
  await page.goto(requestPath);
  await expect(page.getByRole("link", { name: "e2e-p188-toner-quote.txt" })).toHaveCount(0);

  // The requester of that very request gets nothing.
  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  expect((await requester.request.get(href)).status()).toBe(404);
  await ctx.close();

  // Removed after asking.
  page.on("dialog", (d) => d.accept());
  await page.goto(taskUrl);
  await page.getByRole("button", { name: "Remove attachment e2e-p188-toner-quote.txt" }).click();
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.", { timeout: 15_000 });
  expect((await page.request.get(href)).status()).toBe(404);

  // A problem's task: its file goes with the task.
  await page.goto("/problems/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P188 ${run} Printers jam weekly`);
  await page.getByRole("button", { name: "Create problem" }).click();
  await expect(page.getByRole("heading", { level: 1, name: `E2E P188 ${run} Printers jam weekly` })).toBeVisible({ timeout: 30_000 });
  const problemPath = new URL(page.url()).pathname;
  const workUrl = await addTask(page, problemPath, `E2E P188 ${run} Find the root cause`);
  expect(workUrl).toMatch(/\/tasks\/work\//);
  await attach(page, "e2e-p188-logs.txt", "Printer logs");
  const workHref = (await page.getByRole("region", { name: /Attachments/ }).getByRole("link", { name: "e2e-p188-logs.txt" }).getAttribute("href"))!;
  expect(await (await page.request.get(workHref)).text()).toBe("Printer logs");
  // Phase 197: a header button, as in the reference.
  await page.getByRole("button", { name: "Delete task" }).click();
  await expect(page).toHaveURL(new RegExp(`${problemPath}`), { timeout: 30_000 });
  expect((await page.request.get(workHref)).status()).toBe(404);
});
