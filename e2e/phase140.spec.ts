// Phase 140: linked changes are a parent and its children. A change takes child changes (several
// at once) or one parent change; the header and side panel say which, and a project the change
// started is counted apart from one that caused it.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

async function newChange(page: Page, title: string) {
  await page.goto("/changes/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Create change" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  const url = page.url().split("?")[0];
  return { url, number: url.split("/").pop()! };
}

test("a change takes child changes or one parent change", async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const parent = await newChange(page, "E2E P140 Office move");
  const first = await newChange(page, "E2E P140 Move the desks");
  const second = await newChange(page, "E2E P140 Move the printers");
  const lone = await newChange(page, "E2E P140 Order boxes");

  // Two children at once, with a comment.
  await page.goto(`${parent.url}?tab=links`);
  const links = page.getByRole("region", { name: "Linked changes" });
  await links.getByLabel("Child changes").fill(`${first.number}, ${second.number}`);
  await links.getByRole("textbox", { name: "Comments" }).last().fill("Both are part of the move");
  await links.getByRole("button", { name: "Attach child changes" }).click();
  await expect(page.getByText("2 child changes linked.")).toBeVisible();
  await expect(links.getByRole("heading", { name: "Linked child changes" })).toBeVisible();
  await expect(links.getByRole("row").filter({ hasText: "E2E P140 Move the printers" })).toBeVisible();
  // A parent takes more children but no parent of its own.
  await expect(links.getByRole("button", { name: "Attach parent change" })).toHaveCount(0);
  await expect(page.getByText("Parent change", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Linked child changes/ })).toContainText("2");

  // The child shows its parent and takes nothing more.
  await page.goto(`${first.url}?tab=links`);
  await expect(links.getByRole("heading", { name: "Linked parent change" })).toBeVisible();
  await expect(links.getByRole("row").filter({ hasText: "E2E P140 Office move" })).toBeVisible();
  await expect(links.getByRole("button", { name: /Attach/ })).toHaveCount(0);
  await expect(page.getByText("Child change", { exact: true })).toBeVisible();
  await page.goto(`${first.url}?tab=history`);
  await expect(page.getByText(/linked as the parent of this change\. Comments: Both are part of the move/)).toBeVisible();

  // A change that is a child cannot become a parent: refused from the lone change's page.
  await page.goto(`${lone.url}?tab=links`);
  await links.getByLabel("Parent change").fill(first.number);
  await links.getByRole("button", { name: "Attach parent change" }).click();
  await expect(links.getByText(/is a child change\./)).toBeVisible();

  // Detach the second child from its own page.
  await page.goto(`${second.url}?tab=links`);
  await links.getByRole("row").filter({ hasText: "E2E P140 Office move" }).getByRole("button", { name: "Detach" }).click();
  await expect(links.getByText("No changes linked.")).toBeVisible();
  await expect(links.getByRole("button", { name: "Attach parent change" })).toBeVisible();
  await page.goto(parent.url);
  await expect(page.getByRole("link", { name: /Linked child changes/ })).toContainText("1");

  // A project the change started counts as "caused by change"; one that caused it, apart.
  await page.goto("/projects/new");
  await page.getByLabel("Title").fill("E2E P140 Move project");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E P140 Move project" })).toBeVisible();
  await page.goto(`${new URL(page.url()).pathname}?tab=associations`);
  await page.getByLabel("Change number").fill(lone.number);
  await page.getByLabel("Relationship").selectOption("INITIATED");
  await page.getByRole("button", { name: "Link change" }).click();
  await expect(page.getByRole("row").filter({ hasText: "E2E P140 Order boxes" })).toBeVisible();
  await page.goto(lone.url);
  await expect(page.getByRole("link", { name: /Projects caused by change/ })).toContainText("1");
  await expect(page.getByRole("link", { name: /Project that initiated the change/ })).toContainText("0");
});
