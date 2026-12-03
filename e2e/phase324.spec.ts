import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_DOMAIN } from "./fixtures";
import { signIn } from "./helpers";

// Phase 324: "Still with this person" lists a person's project work: the project tasks and milestones
// they own and the projects they are a member of, linked to the Members tab where Hand over work
// (Phase 323) gives it to someone else. Global setup removes the "E2E " projects.

const email = `e2e-p324${E2E_DOMAIN}`;
const run = (...args: string[]) => {
  const out = execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "person-projects", ...args], { encoding: "utf8", shell: true });
  const m = /P324 (\{.*\})/.exec(out);
  return m ? JSON.parse(m[1]) : null;
};

test("a person's page lists their project task, milestone and membership", async ({ page }) => {
  test.setTimeout(120_000);
  const ids = run("make", email) as { tech: string; project: string; task: string; milestone: string };
  try {
    await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
    await page.goto(`/admin/users/${ids.tech}`);
    const panel = page.getByRole("region", { name: "Still with this person" });
    const tasks = panel.locator('[data-work="projectTasks"]');
    await expect(tasks).toContainText("Open project tasks owned: 1");
    await expect(tasks.getByRole("link", { name: /^E2E P324 fit racks \(/ })).toHaveAttribute("href", `/tasks/project/${ids.task}`);
    const milestones = panel.locator('[data-work="projectMilestones"]');
    await expect(milestones.getByRole("link", { name: /^E2E P324 racks \(/ })).toHaveAttribute("href", `/projects/${ids.project}/milestones/${ids.milestone}`);
    const member = panel.locator('[data-named="projectMembers"]').getByRole("link", { name: /E2E P324 project .* \(on the bench\)$/ });
    await expect(member).toHaveAttribute("href", `/projects/${ids.project}?tab=members`);

    // The membership's link opens the Members tab, where their work can be handed over.
    await member.click();
    await expect(page).toHaveURL(new RegExp(`/projects/${ids.project}\\?tab=members`));
    await expect(page.locator("summary").filter({ hasText: "Hand over work" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "E2E P324 Leaver" })).toContainText("Inactive");
  } finally {
    run("off", email);
  }
});
