import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

// Phase 330: the milestone form shows dates as days. Saving it, even just to rename the milestone,
// put the actual end closing had stamped back as that day's midnight and recorded "Actual end" as
// changed. An untouched date now keeps its time. Global setup removes "E2E " records.

const task = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "stamped-milestone", ...args], { encoding: "utf8", shell: true });
  return JSON.parse(/P330 (\{.*\})/.exec(out)![1]);
};

test("renaming a closed milestone keeps the time its actual end was stamped", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = task() as { project: string; milestone: string };
  const url = `/projects/${ids.project}/milestones/${ids.milestone}`;
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);

  await page.goto(`${url}/edit`);
  await expect(page.getByLabel("Actual end", { exact: true })).toHaveValue("2027-01-14");
  const title = page.getByLabel("Title", { exact: true });
  const name = await title.inputValue();
  await title.fill(`${name} (signed off)`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`${url}(\\?.*)?$`), { timeout: 30_000 });

  const after = task("read", ids.milestone) as { actualEnd: string; title: string; fields: string[] };
  expect(after.title).toBe(`${name} (signed off)`);
  expect(after.actualEnd).toBe("2027-01-14T15:45:00.000Z");
  expect(after.fields).toEqual(["title"]);
});
