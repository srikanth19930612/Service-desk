// Phase 181: each of a project's milestones and tasks keeps its own files, apart from the
// project's: attach, download, the history, remove, nothing for a requester, and the files going
// with a deleted milestone (global setup removes the "E2E " projects).
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_REQUESTER_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: process.env.APP_TIME_ZONE || "Asia/Kolkata" });

async function attach(page: Page, name: string, text: string) {
  await page.getByLabel("Files to attach").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await expect(page.getByText("1 file(s) attached.")).toBeVisible({ timeout: 15_000 });
}

test("a milestone and a task each keep their own files: attach, download, history, remove, delete", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36).slice(-5);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/projects/new");
  await page.getByLabel("Title", { exact: true }).fill(`E2E P181 ${run} Server move`);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(`E2E P181 ${run} Server move`) })).toBeVisible({ timeout: 30_000 });
  const projectUrl = page.url().split("?")[0];

  // A milestone and a task.
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByLabel("Milestone", { exact: true }).fill("E2E P181 Racks");
  await page.getByLabel("Due", { exact: true }).fill(inDays(5));
  await page.getByRole("button", { name: "Add milestone" }).click();
  await expect(page.getByRole("link", { name: "E2E P181 Racks", exact: true })).toBeVisible({ timeout: 15_000 });
  await page.goto(`${projectUrl}?tab=tasks`);
  const addForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) });
  await addForm.getByLabel("Title").fill("E2E P181 Fit racks");
  await addForm.getByRole("button", { name: "Add task" }).click();
  await expect(page.locator("summary").filter({ hasText: "E2E P181 Fit racks" })).toBeVisible({ timeout: 15_000 });

  // The milestone's own file, on its page.
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: "E2E P181 Racks", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P181 Racks" })).toBeVisible({ timeout: 30_000 });
  const milestoneUrl = page.url().split("?")[0];
  const panel = page.getByRole("region", { name: /Attachments/ });
  await expect(panel).toContainText("No files attached.");
  await attach(page, "e2e-p181-rack-plan.txt", "Rack plan");
  const milestoneLink = panel.getByRole("list", { name: "Attached files" }).getByRole("link", { name: "e2e-p181-rack-plan.txt" });
  await expect(milestoneLink).toBeVisible();
  const milestoneHref = (await milestoneLink.getAttribute("href"))!;
  const res = await page.request.get(milestoneHref);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(await res.text()).toBe("Rack plan");
  await page.goto(`${milestoneUrl}?tab=history`);
  await expect(page.getByText("File attached").first()).toBeVisible();

  // The project's panel stays its own.
  await page.goto(projectUrl);
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.");

  // The task's own file, on its page; then removed.
  await page.goto(`${projectUrl}?tab=plan`);
  await page.getByRole("link", { name: "E2E P181 Fit racks", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P181 Fit racks" })).toBeVisible({ timeout: 30_000 });
  const taskUrl = page.url().split("?")[0];
  expect(taskUrl).toMatch(/\/tasks\/project\//);
  await attach(page, "e2e-p181-rack-photo.txt", "Photo of the racks");
  const taskLink = page.getByRole("region", { name: /Attachments/ }).getByRole("link", { name: "e2e-p181-rack-photo.txt" });
  const taskHref = (await taskLink.getAttribute("href"))!;
  expect(await (await page.request.get(taskHref)).text()).toBe("Photo of the racks");
  await page.goto(`${taskUrl}?tab=history`);
  await expect(page.getByText("File attached").first()).toBeVisible();

  // A requester gets nothing, whatever the address.
  const ctx = await browser.newContext();
  const requester = await ctx.newPage();
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  expect((await requester.request.get(milestoneHref)).status()).toBe(404);
  expect((await requester.request.get(taskHref)).status()).toBe(404);
  await ctx.close();

  page.on("dialog", (d) => d.accept());
  await page.goto(taskUrl);
  await page.getByRole("button", { name: "Remove attachment e2e-p181-rack-photo.txt" }).click();
  // The file's row (and the button with it) leaves the list: the list is the answer.
  await expect(page.getByRole("region", { name: "Attachments (0)" })).toContainText("No files attached.", { timeout: 15_000 });
  expect((await page.request.get(taskHref)).status()).toBe(404);

  // Deleting the milestone (to the trash, Phase 190) takes its files out of reach.
  await page.goto(milestoneUrl);
  // Phase 197: a header button, as in the reference.
  await page.getByRole("button", { name: "Delete milestone" }).click();
  await expect(page).toHaveURL(projectUrl, { timeout: 15_000 });
  expect((await page.request.get(milestoneHref)).status()).toBe(404);
});
