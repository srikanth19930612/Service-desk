// One issue from start to end: Meera reports it, Priya works and resolves it, Meera confirms the fix.
// Pictures and clips for req-03, req-05, req-06, req-07 and tech-02 to tech-06, tech-09 and tech-10.
import { expect, test } from "@playwright/test";
import { beat, clip, pageAs } from "../helpers";
import { assertClean, crop, G, snap, numberFrom, noError, routeToServiceDesk, textFile, TYPE_DELAY, typeRich, warm } from "./sops";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 30_000, navigationTimeout: 180_000 });

const SUBJECT = "Laptop battery drains in an hour";
const DESCRIPTION =
  "Since Monday my laptop goes from full to empty in about an hour, even with only email and the browser open. It used to last a full day. The charger light is normal.";
let number = "";

test("requester reports an issue", async ({ browser }) => {
  const { page, context } = await pageAs(browser, "requester");
  await warm(page, ["/portal"]);
  await page.getByRole("link", { name: /Report an issue/ }).first().click();
  await page.waitForURL(/\/portal\/new\//);
  const formUrl = page.url();
  await noError(page);
  await page.getByLabel("Subject").fill(SUBJECT);
  await typeRich(page, "Description", DESCRIPTION);
  await page.locator("input[type=file]").first().setInputFiles(textFile("battery-report.txt", ["Battery report", "Design capacity: 52,000 mWh", "Full charge capacity: 18,400 mWh"]));
  await page.setViewportSize({ width: 1440, height: 1180 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await snap(page, "req-03-issue-form");
  await context.close();

  await clip(browser, G, "requester", "req-raise-an-issue", async (p) => {
    await p.goto("/portal");
    await beat(p);
    await p.getByRole("link", { name: /Report an issue/ }).first().click();
    await p.waitForURL(/\/portal\/new\//);
    await beat(p);
    await p.getByLabel("Subject").pressSequentially(SUBJECT, { delay: TYPE_DELAY });
    await typeRich(p, "Description", DESCRIPTION, 10);
    await beat(p, 600);
    await p.locator("input[type=file]").first().setInputFiles(textFile("battery-report.txt", ["Battery report", "Design capacity: 52,000 mWh", "Full charge capacity: 18,400 mWh"]));
    await beat(p);
    await p.getByRole("button", { name: "Submit request" }).click();
    await p.waitForURL(/\/portal\/requests\/\d+/);
    number = numberFrom(p.url());
    await beat(p, 1500);
  });
  expect(number).not.toBe("");
  expect(formUrl).toContain("/portal/new/");

  const again = await pageAs(browser, "requester");
  await again.page.goto(`/portal/requests/${number}?created=1`);
  await noError(again.page);
  await snap(again.page, "req-03-issue-received");
  await again.context.close();
});

test("technician picks up the issue and replies", async ({ browser }) => {
  number ||= process.env.SOP_ISSUE ?? "";
  await routeToServiceDesk(browser, number);
  const { page, context } = await pageAs(browser, "tech");
  const list = `/requests?view=open&q=${encodeURIComponent("battery drains")}`;
  await warm(page, [list, `/requests/${number}`, `/requests/${number}?compose=reply#composer`]);
  await page.goto(list);
  await expect(page.getByRole("row", { name: new RegExp(SUBJECT) }).first()).toBeVisible();
  await snap(page, "tech-02-unassigned-in-list");
  await context.close();

  const t0 = Date.now();
  await clip(browser, G, "tech", "tech-pick-up-and-reply", async (p) => {
    await p.goto(list);
    await beat(p);
    const row = p.getByRole("row", { name: new RegExp(SUBJECT) }).first();
    await row.getByRole("checkbox").check();
    await beat(p, 700);
    await p.getByRole("button", { name: "Pick up" }).click();
    await expect(row).toContainText("Priya Nair");
    await beat(p);
    await row.getByRole("link", { name: SUBJECT }).click();
    await p.waitForURL(new RegExp(`/requests/${number}`));
    await beat(p);
    await p.getByRole("link", { name: "Reply all" }).first().click();
    await typeRich(
      p,
      "Message",
      "Hello Meera, thanks for the battery report. The battery holds about a third of its original charge, so it needs replacing. Could you bring the laptop to the IT desk tomorrow at 10 am?",
      12,
    );
    await beat(p, 600);
    await p.getByRole("button", { name: "Send", exact: true }).click();
    await expect(p.getByText("Reply sent.")).toBeVisible({ timeout: 30_000 });
    await assertClean(p);
    await beat(p, 2000);
  });
  console.log(`[clip] tech-pick-up-and-reply ${Math.round((Date.now() - t0) / 1000)} s`);

  const again = await pageAs(browser, "tech");
  const page2 = again.page;
  await page2.goto(`/requests/${number}`);
  await noError(page2);
  await snap(page2, "tech-03-reply-sent");
  await page2.goto(`/requests/${number}?compose=reply#composer`);
  await crop(page2, "tech-03-reply-composer", page2.locator("#composer"));
  await page2.goto(`/requests/${number}?compose=note#composer`);
  await typeRich(page2, "Message", "Battery is a 2023 model; a replacement is in the spares cupboard (shelf B). No need to order one.");
  await crop(page2, "tech-03-note-composer", page2.locator("#composer"));
  await Promise.all([
    page2.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/requests/${number}`)),
    page2.getByRole("button", { name: "Send", exact: true }).click(),
  ]);
  await page2.goto(`/requests/${number}`);
  const note = page2.getByRole("listitem").filter({ hasText: "spares cupboard (shelf B)" }).last();
  await crop(page2, "tech-03-note-in-conversation", note, 12);
  await again.context.close();
});

test("technician updates status and priority, logs time and adds a task", async ({ browser }) => {
  number ||= process.env.SOP_ISSUE ?? "";
  const { page, context } = await pageAs(browser, "tech");
  await page.goto(`/requests/${number}`);
  await noError(page);
  const panel = page.locator("form").filter({ has: page.getByRole("combobox", { name: "Status" }) }).first();
  await page.getByRole("combobox", { name: "Status" }).selectOption({ label: "In Progress" });
  await page.getByRole("combobox", { name: "Priority" }).first().selectOption({ label: "High" });
  await page.locator("#panel-reason").fill("Battery replacement booked for tomorrow 10 am.");
  await crop(page, "tech-04-properties-changed", panel);
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes(`/requests/${number}`), { timeout: 60_000 }),
    panel.getByRole("button", { name: "Update" }).click(),
  ]);
  // Post-condition: after a reload the side panel shows the new status.
  await expect
    .poll(
      async () => {
        await page.goto(`/requests/${number}`);
        return page.getByRole("combobox", { name: "Status" }).evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent ?? "");
      },
      { timeout: 60_000, intervals: [2_000] },
    )
    .toContain("In Progress");
  await crop(page, "tech-04-properties-updated", panel);

  // Worklog
  await page.goto(`/requests/${number}?tab=worklogs`);
  await noError(page);
  await page.getByLabel("Worklog type").selectOption({ label: "Troubleshooting" });
  await page.getByRole("spinbutton", { name: "Hours" }).fill("0");
  await page.getByRole("spinbutton", { name: "Minutes" }).fill("25");
  await page.getByLabel("Description").fill("Ran a battery report with the requester; full charge capacity is 35% of design.");
  const logForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Log time" }) }).last();
  await crop(page, "tech-05-log-time-form", logForm);
  await logForm.getByRole("button", { name: "Log time" }).click();
  await expect(page.getByText("full charge capacity is 35% of design").first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/requests/${number}?tab=worklogs`);
  await crop(page, "tech-05-worklog-listed", page.getByRole("table").filter({ hasText: "Troubleshooting" }).first());

  // Task
  await page.goto(`/requests/${number}?tab=tasks`);
  await noError(page);
  const taskForm = page.locator("form").filter({ has: page.getByRole("button", { name: "Add task" }) }).last();
  await taskForm.getByLabel("Title").fill("Replace the laptop battery and run a full charge test");
  await taskForm.getByLabel("Owner").selectOption({ label: "Priya Nair" });
  await taskForm.getByLabel("Type").selectOption({ label: "Implementation" });
  await crop(page, "tech-06-add-task-form", taskForm);
  await taskForm.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("cell", { name: /Replace the laptop battery/ }).first()).toBeVisible({ timeout: 30_000 });
  await page.goto(`/requests/${number}?tab=tasks`);
  await crop(page, "tech-06-task-listed", page.getByRole("table").filter({ hasText: "Replace the laptop battery" }).first());
  await context.close();
});

test("requester follows up, replies and attaches a file", async ({ browser }) => {
  number ||= process.env.SOP_ISSUE ?? "";
  const { page, context } = await pageAs(browser, "requester");
  await page.goto("/portal/requests?tab=open");
  await noError(page);
  await expect(page.getByText("Printer on 2nd floor")).toHaveCount(0);
  await expect(page.getByRole("link", { name: SUBJECT }).first()).toBeVisible();
  await snap(page, "req-05-my-open-requests");
  await page.goto(`/portal/requests/${number}`);
  await noError(page);
  await snap(page, "req-05-request-page");
  await typeRich(page, "Add a message", "Thanks Priya, 10 am tomorrow works. I have attached the latest battery report from this morning.");
  await page.locator("input[type=file]").first().setInputFiles(textFile("battery-report-thursday.txt", ["Battery report", "Full charge capacity: 18,100 mWh", "Cycle count: 612"]));
  const composer = page.locator("form").filter({ has: page.getByRole("button", { name: "Send message" }) }).first();
  await crop(page, "req-06-message-with-attachment", composer);
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Message sent.")).toBeVisible({ timeout: 30_000 });
  await page.goto(`/portal/requests/${number}`);
  const msg = page.getByRole("listitem").filter({ hasText: "10 am tomorrow works" }).last();
  await expect(msg).toContainText("battery-report-thursday.txt");
  await crop(page, "req-06-message-sent", msg, 12);
  await context.close();
});

test("technician resolves the request and starts a solution from it", async ({ browser }) => {
  number ||= process.env.SOP_ISSUE ?? "";
  const RESOLUTION = "Replaced the laptop battery with a new one from spares and ran a full charge test: the battery now lasts over 8 hours with normal use.";
  const { page, context } = await pageAs(browser, "tech");
  await warm(page, [`/requests/${number}?tab=details`, `/solutions/new?fromRequest=${number}`]);
  // A request with open tasks cannot be resolved: the battery task is done first.
  await page.goto(`/requests/${number}?tab=tasks`);
  const taskRow = page.getByRole("row").filter({ hasText: "Replace the laptop battery" }).first();
  if (await taskRow.getByRole("button", { name: "Complete" }).count()) {
    await taskRow.getByRole("button", { name: "Complete" }).click();
    await expect(taskRow.getByRole("button", { name: "Complete" })).toHaveCount(0, { timeout: 30_000 });
  }
  await page.goto(`/requests/${number}?tab=details`);
  await noError(page);
  const form = page.locator("form").filter({ has: page.locator('select[name="resolutionStatusId"]') }).first();
  await typeRich(page, "Resolution", RESOLUTION);
  await form.locator('select[name="resolutionStatusId"]').selectOption({ label: "Resolved" });
  await form.locator('select[name="closureCodeId"]').selectOption({ label: "Fixed" });
  await crop(page, "tech-09-resolution-form", form);
  await context.close();

  const t0 = Date.now();
  await clip(browser, G, "tech", "tech-resolve-with-solution", async (p) => {
    await p.goto(`/requests/${number}?tab=details`);
    await beat(p);
    const f = p.locator("form").filter({ has: p.locator('select[name="resolutionStatusId"]') }).first();
    await f.scrollIntoViewIfNeeded();
    await typeRich(p, "Resolution", RESOLUTION, 10);
    await beat(p, 500);
    await f.locator('select[name="resolutionStatusId"]').selectOption({ label: "Resolved" });
    await beat(p, 500);
    await f.locator('select[name="closureCodeId"]').selectOption({ label: "Fixed" });
    await beat(p, 800);
    await f.getByRole("button", { name: "Save and add to solutions" }).click();
    await p.waitForURL(/\/solutions\/new/, { timeout: 30_000 });
    await beat(p, 1500);
    await p.getByLabel("Topic").selectOption({ label: "Software" }).catch(() => undefined);
    await beat(p, 800);
    await p.getByRole("button", { name: "Save draft" }).click();
    await p.waitForURL((u) => !u.pathname.endsWith("/new"), { timeout: 30_000 });
    await assertClean(p);
    await beat(p, 2000);
  });
  console.log(`[clip] tech-resolve-with-solution ${Math.round((Date.now() - t0) / 1000)} s`);

  const again = await pageAs(browser, "tech");
  await again.page.goto(`/requests/${number}`);
  await noError(again.page);
  await snap(again.page, "tech-09-resolved");
  await again.page.goto(`/solutions/new?fromRequest=${number}`);
  await noError(again.page);
  await crop(again.page, "tech-10-solution-from-request", again.page.locator("form").filter({ has: again.page.getByRole("button", { name: "Save draft" }) }).first());
  await again.context.close();
});

test("requester confirms the fix", async ({ browser }) => {
  number ||= process.env.SOP_ISSUE ?? "";
  const { page, context } = await pageAs(browser, "requester");
  await page.goto(`/portal/requests/${number}`);
  await noError(page);
  const band = page.locator("div, section").filter({ hasText: "We think this is fixed." }).filter({ has: page.getByRole("button", { name: "Yes, it is fixed" }) }).last();
  await crop(page, "req-07-we-think-it-is-fixed", band, 12);
  await context.close();

  const t0 = Date.now();
  await clip(browser, G, "requester", "req-confirm-fix", async (p) => {
    await p.goto(`/portal/requests/${number}`);
    await beat(p, 1500);
    await p.getByRole("button", { name: "Yes, it is fixed" }).click();
    await expect(p.getByRole("button", { name: "Yes, it is fixed" })).toHaveCount(0, { timeout: 30_000 });
    await beat(p, 2000);
  });
  console.log(`[clip] req-confirm-fix ${Math.round((Date.now() - t0) / 1000)} s`);

  const again = await pageAs(browser, "requester");
  await again.page.goto(`/portal/requests/${number}`);
  await noError(again.page);
  await snap(again.page, "req-07-confirmed");
  await again.context.close();
});
