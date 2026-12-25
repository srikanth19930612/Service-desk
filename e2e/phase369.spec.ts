// Phase 369: an administrator sets the Helpdesk dashboard's standard layout for everyone and for a
// technician group in Setup > Dashboards, with the arranger of Home. A technician in the group gets
// the group's, the editor (not in it) everyone's; Customise says which; removing the group's layout
// gives its members everyone's again, and a person's own layout still comes first.
import { execFileSync } from "node:child_process";
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL, E2E_EDITOR_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const task = (...args: string[]) => execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p369", ...args], { encoding: "utf8", shell: true });
const arranger = (page: Page) => page.getByRole("form", { name: /^Arrange the standard/ });
const widgetHeading = (page: Page, name: string) => page.getByRole("heading", { name, level: 2, exact: true });

test.afterAll(() => {
  task("off");
});

test("standard layouts set for everyone and for a group reach the right people", async ({ browser }) => {
  test.setTimeout(240_000);
  const out = task("on", Date.now().toString(36));
  const group = JSON.parse(out.slice(out.indexOf("P369 ") + 5).trim().split("\n")[0]) as { group: string; name: string };

  const adminPage = await (await browser.newContext()).newPage();
  adminPage.on("dialog", (d) => d.accept());
  await signIn(adminPage, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await adminPage.goto("/admin/dashboards");
  await expect(adminPage.getByRole("heading", { name: "Dashboards", level: 1 })).toBeVisible();
  await expect(adminPage.getByText("No standard layout is set for the Helpdesk dashboard")).toBeVisible();

  // Everyone: without "Requests approaching SLA violation".
  await adminPage.getByLabel("Set a standard layout for").selectOption({ label: "Everyone" });
  await adminPage.getByRole("button", { name: "Arrange its layout" }).click();
  await expect(adminPage.getByRole("heading", { name: "Helpdesk dashboard for everyone" })).toBeVisible();
  // Phase 384: the arranger draws more widgets now; wait until it is live before clicking.
  await expect(arranger(adminPage)).toHaveAttribute("data-ready", "true");
  await arranger(adminPage).getByRole("button", { name: "Remove Requests approaching SLA violation" }).click();
  await arranger(adminPage).getByRole("button", { name: "Save layout" }).click();
  await expect(adminPage.getByRole("status")).toHaveText("The standard layout is saved.");
  await expect(adminPage.getByRole("cell", { name: "Everyone", exact: true })).toBeVisible();

  // The group: starts from everyone's, adds "My reminders" and puts back the SLA widget.
  await adminPage.getByLabel("Set a standard layout for").selectOption({ label: group.name });
  await adminPage.getByRole("button", { name: "Arrange its layout" }).click();
  await expect(adminPage.getByRole("heading", { name: `Helpdesk dashboard for the ${group.name} group` })).toBeVisible();
  await expect(arranger(adminPage)).toHaveAttribute("data-ready", "true");
  await expect(arranger(adminPage).getByRole("button", { name: "Remove Requests approaching SLA violation" })).toHaveCount(0);
  for (const label of ["My reminders", "Requests approaching SLA violation"]) {
    await arranger(adminPage).getByLabel("Add a widget").selectOption({ label });
    await arranger(adminPage).getByRole("button", { name: "Add", exact: true }).click();
  }
  await arranger(adminPage).getByRole("button", { name: "Save layout" }).click();
  await expect(adminPage.getByRole("cell", { name: `Technician group: ${group.name}`, exact: true })).toBeVisible();

  // The technician is in the group; the editor is not.
  const techPage = await (await browser.newContext()).newPage();
  await signIn(techPage, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await techPage.goto("/dashboard");
  await expect(widgetHeading(techPage, "My reminders")).toBeVisible();
  await expect(widgetHeading(techPage, "Requests approaching SLA violation")).toBeVisible();
  await techPage.goto("/dashboard/customise");
  await expect(techPage.getByTestId("layout-source")).toContainText(`You see the standard layout set for the ${group.name} group.`);

  const editorPage = await (await browser.newContext()).newPage();
  editorPage.on("dialog", (d) => d.accept());
  await signIn(editorPage, E2E_EDITOR_EMAIL, process.env.E2E_EDITOR_PASSWORD!);
  await editorPage.goto("/dashboard");
  await expect(widgetHeading(editorPage, "My reminders")).toHaveCount(0);
  await expect(widgetHeading(editorPage, "Requests approaching SLA violation")).toHaveCount(0);
  await editorPage.goto("/dashboard/customise");
  await expect(editorPage.getByTestId("layout-source")).toContainText("You see the standard layout set for everyone.");
  // Their own layout comes first, and "Back to the standard layout" gives everyone's again.
  await editorPage.getByRole("checkbox", { name: /^My reminders/ }).check();
  await editorPage.getByRole("button", { name: "Save dashboard" }).click();
  await expect(widgetHeading(editorPage, "My reminders")).toBeVisible();
  await editorPage.goto("/dashboard/customise");
  await expect(editorPage.getByTestId("layout-source")).toContainText('You see your own layout. "Back to the standard layout" gives you the standard layout set for everyone.');
  await editorPage.getByRole("button", { name: "Back to the standard layout" }).click();
  await expect(widgetHeading(editorPage, "My reminders")).toHaveCount(0);

  // The group's layout removed: its members get everyone's.
  await adminPage.getByRole("button", { name: `Remove the layout for Technician group: ${group.name}` }).click();
  await expect(adminPage.getByRole("cell", { name: `Technician group: ${group.name}`, exact: true })).toHaveCount(0);
  await techPage.goto("/dashboard");
  await expect(widgetHeading(techPage, "Requests approaching SLA violation")).toHaveCount(0);
  await expect(widgetHeading(techPage, "My reminders")).toHaveCount(0);
});
