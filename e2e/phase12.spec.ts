import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const asAdmin = (page: Page) => signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
const today = () => new Date().toISOString().slice(0, 10);

async function newAsset(page: Page, name: string, fill?: (p: Page) => Promise<void>) {
  await page.goto("/assets/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Product").selectOption({ label: "Standard business laptop 14-inch (Laptop)" });
  if (fill) await fill(page);
  await page.getByRole("button", { name: "Add asset" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("an admin adds an asset field and it is filled on the form and shown on the asset", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/record-fields?module=ASSET");
  await page.getByRole("link", { name: "New asset field" }).click();
  await page.getByLabel("Label").fill("E2E Cost code");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Cost code" })).toBeVisible();

  await newAsset(page, "E2E Laptop with cost code", (p) => p.getByLabel("E2E Cost code").fill("FIN-42"));
  const extra = page.getByRole("region", { name: "Additional fields" });
  await expect(extra.getByText("FIN-42")).toBeVisible();
});

test("assets are put in a group from the list, and the group's labels print", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/assets/groups");
  await page.getByLabel("Group name").fill("E2E Meeting room screens");
  await page.getByRole("button", { name: "Create group" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Meeting room screens" })).toBeVisible();

  await newAsset(page, "E2E Grouped laptop");
  await page.goto("/assets?q=E2E%20Grouped%20laptop");
  await page.getByRole("checkbox", { name: /^Select AST-/ }).first().check();
  await page.getByRole("combobox", { name: "Action", exact: true }).selectOption("group");
  await page.getByRole("combobox", { name: "Group", exact: true }).selectOption({ label: "E2E Meeting room screens" });
  await page.getByRole("button", { name: "Apply to selected" }).click();
  await expect(page.getByText("1 added to the group.")).toBeVisible();

  await page.getByRole("navigation", { name: "Asset types" }).getByRole("link", { name: /E2E Meeting room screens/ }).last().click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Meeting room screens" })).toBeVisible();
  await expect(page.getByRole("link", { name: "E2E Grouped laptop" })).toBeVisible();

  const asset = page.getByRole("link", { name: "E2E Grouped laptop" });
  await asset.click();
  const href = await page.getByRole("link", { name: "Print label" }).getAttribute("href");
  await page.goto(href!);
  await expect(page.getByRole("img", { name: /^Barcode AST-/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "QR code with the asset's link" })).toBeVisible();
});

test("a project template adds dated milestones and tasks", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/operations-templates/project-new");
  await page.getByLabel("Template name").fill("E2E Office refit");
  await page.getByLabel("Project title").fill("E2E Office refit project");
  await page.getByLabel("Milestones").fill("E2E Kick-off; 0\nE2E Handover; 20");
  await page.getByLabel("Tasks").fill("E2E Order furniture; E2E Handover; 2; 5\nE2E Nowhere task; Missing milestone");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/no milestone "Missing milestone"/)).toBeVisible();
  await page.getByLabel("Tasks").fill("E2E Order furniture; E2E Handover; 2; 5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Office refit" })).toBeVisible();

  await page.goto("/projects/new");
  await page.getByLabel("Start from a template").selectOption({ label: "E2E Office refit" });
  await page.getByRole("button", { name: "Use template" }).click();
  await expect(page.getByText(/2 milestone\(s\) and 1 task\(s\) are added/)).toBeVisible();
  await page.getByLabel("Starts", { exact: true }).fill(today());
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "E2E Office refit project" })).toBeVisible();
  await expect(page.getByText("E2E Handover", { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText("E2E Order furniture", { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test("purchase order and contract templates prefill their forms", async ({ page }) => {
  await asAdmin(page);
  await page.goto("/admin/operations-templates/purchase-new");
  await page.getByLabel("Template name").fill("E2E Starter kit");
  await page.getByLabel("Order title").fill("E2E Starter kit order");
  await page.getByLabel("Lines").fill("E2E Docking station; 2; 180\nE2E Headset; 2; 45");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Starter kit" })).toBeVisible();
  await page.goto("/purchases/new");
  await page.getByLabel("Start from a template").selectOption({ label: "E2E Starter kit" });
  await page.getByRole("button", { name: "Use template" }).click();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("E2E Starter kit order");
  await expect(page.getByLabel("Line 2 description")).toHaveValue("E2E Headset");
  await expect(page.getByLabel("Line 2 unit price")).toHaveValue("45");

  await page.goto("/admin/operations-templates/contract-new");
  await page.getByLabel("Template name").fill("E2E Yearly support");
  await page.getByLabel("Contract name").fill("E2E Yearly support contract");
  await page.getByLabel("Length (months)").fill("12");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("link", { name: "E2E Yearly support" })).toBeVisible();
  await page.goto("/contracts/new");
  await page.getByLabel("Start from a template").selectOption({ label: "E2E Yearly support" });
  await page.getByRole("button", { name: "Use template" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("E2E Yearly support contract");
  await expect(page.getByLabel("Ends", { exact: true })).not.toHaveValue("");
});
