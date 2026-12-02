import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 329: a milestone moved with its project's start (auto-schedule), closed with the project
// (auto-close) or left without its owner by Change to requester now says so in its own history. A
// milestone edit page opened before the project moved it asked nothing and put the old dates back;
// it now asks first. Global setup removes "E2E " records.

test("a milestone page opened before the project moved it asks before moving it back", async ({ page }) => {
  test.setTimeout(180_000);
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "rule-moved"], { encoding: "utf8", shell: true });
  const ids = JSON.parse(/P329 (\{.*\})/.exec(out)![1]) as { project: string; milestone: string };
  const url = `/projects/${ids.project}/milestones/${ids.milestone}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  // This tab opens the milestone's edit form and renames it.
  await page.goto(`${url}/edit`);
  const title = page.getByLabel("Title", { exact: true });
  const name = await title.inputValue();
  await title.fill(`${name} (A)`);

  // Another tab moves the project's start a day later; auto-schedule moves the milestone with it.
  const other = await page.context().newPage();
  await other.goto(`/projects/${ids.project}/edit`);
  await other.getByLabel("Starts").fill("2027-01-11");
  await other.getByRole("button", { name: "Save changes" }).click();
  await expect(other).toHaveURL(new RegExp(`/projects/${ids.project}(\\?.*)?$`), { timeout: 30_000 });
  await other.goto(`${url}?tab=history`);
  await expect(other.getByText("Moved with the project's schedule (auto-schedule)")).toBeVisible({ timeout: 15_000 });
  await other.close();

  // Saving would move the milestone back: refused, naming the move; what was typed stays.
  await page.getByRole("button", { name: "Save changes" }).click();
  const box = page.getByRole("region", { name: "Changed since you opened this page" });
  await expect(box).toBeVisible({ timeout: 15_000 });
  await expect(box).toContainText("Schedule start: changed to");
  await expect(box).toContainText("Schedule end: changed to");
  await expect(box).toContainText("by E2E Admin");
  await expect(title).toHaveValue(`${name} (A)`);
});
