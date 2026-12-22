import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { holdStill, signIn } from "./helpers";

// Phase 397: the Resolution form asks before replacing a resolution someone wrote after the page was
// drawn, also when another action on the page has drawn the rest of it again meanwhile. What was typed
// stays, "Save anyway" goes ahead, and a second save from the same form is not refused for the first.
// A form nobody touched shows the new resolution instead, and saves on top of it at once.
// Global setup removes "E2E " requests.

const editor = (p: Page) => p.getByLabel("Resolution", { exact: true });
const refusal = (p: Page) => p.getByRole("region", { name: "Changed since you opened this page" });
const panelSelect = (p: Page, name: string) => p.locator(`select[aria-label="${name}"]`);

async function newRequest(page: Page, what: string) {
  const subject = `E2E P397 ${Date.now().toString(36).slice(-5)} ${what}`;
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  return `${page.url().split("?")[0]}?tab=details`;
}

/** Saves a resolution alone (the status "as now"). */
async function saveResolution(page: Page, text: string) {
  await editor(page).fill(text);
  await apply(page);
  await expect(page.getByText("Resolution saved.")).toBeVisible({ timeout: 15_000 });
}
async function apply(page: Page) {
  const status = page.getByLabel("Request status", { exact: true });
  await status.selectOption({ label: (await status.locator("option", { hasText: "(as now)" }).textContent())! });
  await send(page);
}
/** Sends the form and waits for the server's answer (a message from an earlier save may still show). */
async function send(page: Page) {
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname.startsWith("/requests/"));
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await answered; // the button says "Saving…" until the answer is shown
  await expect(page.getByRole("button", { name: "Apply", exact: true })).toBeEnabled({ timeout: 15_000 });
}
/** Changes the priority in the side panel, which draws the page again. */
async function setPriority(page: Page, label: string) {
  await panelSelect(page, "Priority").selectOption({ label });
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(page.getByText("Updated.", { exact: true })).toBeVisible({ timeout: 15_000 });
}

test("the Resolution form asks before replacing what someone wrote since", async ({ page }) => {
  test.setTimeout(240_000);
  await holdStill(page); // Phase 402 would draw it again
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, "Dock");
  await page.goto(url);
  // Typing in the editor (keys, not a form control's change event).
  await editor(page).click();
  await page.keyboard.type("Mine: swapped the dock.");

  const other = await page.context().newPage();
  await other.goto(url);
  await saveResolution(other, "Theirs: replaced the power brick.");
  await other.close();

  // The side panel's Update draws this page again; what was typed stays, and is still from before.
  await setPriority(page, "High");
  await expect(editor(page)).toHaveText("Mine: swapped the dock.");
  await apply(page);
  await expect(refusal(page)).toContainText("Resolution: changed to Theirs: replaced the power brick.", { timeout: 15_000 });
  await expect(page.getByText("This request was changed after you opened this page.")).toBeVisible();
  await expect(editor(page)).toHaveText("Mine: swapped the dock.");

  // Save anyway.
  await refusal(page).getByLabel("Save anyway, replacing those changes with the values here").check();
  await send(page);
  await expect(page.getByText("Resolution saved.")).toBeVisible({ timeout: 15_000 });
  await expect(refusal(page)).toHaveCount(0);

  // Once more from the same form: not refused for the person's own first save.
  await saveResolution(page, "Mine: swapped the dock and the cable.");
  await expect(refusal(page)).toHaveCount(0);
  await page.reload();
  await expect(editor(page)).toHaveText("Mine: swapped the dock and the cable.");
});

test("a Resolution form nobody touched takes the new resolution, and saves on top of it", async ({ page }) => {
  test.setTimeout(240_000);
  await holdStill(page); // Phase 402 would draw it again
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const url = await newRequest(page, "Monitor");
  await page.goto(url);
  await expect(editor(page)).toBeVisible();

  const other = await page.context().newPage();
  await other.goto(url);
  await saveResolution(other, "Theirs: changed the cable.");
  await other.close();

  await setPriority(page, "High");
  await expect(editor(page)).toHaveText("Theirs: changed the cable.", { timeout: 15_000 });
  await editor(page).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Mine: and the port.");
  await apply(page);
  await expect(page.getByText("Resolution saved.")).toBeVisible({ timeout: 15_000 });
  await expect(refusal(page)).toHaveCount(0);
  await page.reload();
  await expect(editor(page)).toHaveText("Theirs: changed the cable. Mine: and the port.");
});
