// Phase 445: a technician speaks a reply and the words are typed into the message. The browser's
// speech recognition is a stand-in that says what the test tells it to.
import { expect, test, type Page } from "@playwright/test";
import { E2E_ADMIN_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

type Mic = { lang: string; starts: number; say(...results: string[]): void; fail(error: string): void; quiet(): void };
const mic = (page: Page, run: (m: Mic, arg: string[]) => unknown, arg: string[] = []) => page.evaluate(`(${run.toString()})(window.mic, ${JSON.stringify(arg)})`);

async function stubSpeech(page: Page) {
  await page.addInitScript(() => {
    type R = { lang: string; onresult?: (e: object) => void; onerror?: (e: object) => void; onend?: () => void };
    let now: R | null = null;
    const m = {
      lang: "",
      starts: 0,
      say: (...said: string[]) => now?.onresult?.({ results: said.map((transcript) => ({ 0: { transcript } })) }),
      fail: (error: string) => {
        now?.onerror?.({ error });
        now?.onend?.();
      },
      quiet: () => now?.onend?.(),
    };
    class Fake {
      lang = "";
      onresult = undefined;
      onerror = undefined;
      onend: (() => void) | undefined = undefined;
      start() {
        now = this as R;
        m.lang = this.lang;
        m.starts++;
      }
      stop() {
        setTimeout(() => this.onend?.(), 50);
      }
      abort() {
        this.onend?.();
      }
    }
    Object.assign(window, { mic: m, SpeechRecognition: Fake, webkitSpeechRecognition: Fake });
  });
}

test("a reply is spoken, read and sent", async ({ page }) => {
  test.setTimeout(240_000);
  await stubSpeech(page);
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  const subject = `E2E P445 ${Date.now().toString(36).slice(-6)}`;
  await page.goto("/requests/new");
  await page.getByRole("combobox", { name: "Requester" }).fill("E2E Requester");
  await page.getByRole("option").filter({ hasText: "@" }).first().getByRole("button").click();
  await page.getByLabel("Subject *").fill(subject);
  await page.getByRole("button", { name: "Create request" }).click();
  await expect(page.getByRole("heading", { level: 1, name: subject })).toBeVisible({ timeout: 30_000 });
  const request = page.url().split("?")[0];

  const answer = await page.goto(`${request}?tab=conversations&compose=reply`);
  expect(answer!.headers()["permissions-policy"]).toContain("microphone=(self)");
  const panel = page.locator("[data-voice-typing]");
  const message = page.getByLabel("Message", { exact: true });
  const send = page.locator("#composer").getByRole("button", { name: "Send", exact: true });

  // The words show while they are heard, and go into the message with a greeting.
  await panel.getByRole("button", { name: "Speak" }).click();
  await mic(page, (m, a) => m.say(...a), ["the engineer comes tomorrow at eleven", "please keep the laptop on"]);
  await expect(panel.locator("[data-heard]")).toHaveText("the engineer comes tomorrow at eleven please keep the laptop on");
  await expect(message).toHaveText("");
  if (process.env.P445_SHOTS) await page.locator("#composer").screenshot({ path: `${process.env.P445_SHOTS}/p445-1-speaking.png` });
  await panel.getByRole("button", { name: "Stop" }).click();
  await expect(message).toContainText("Hello E2E Requester,");
  await expect(message).toContainText("The engineer comes tomorrow at eleven please keep the laptop on.");
  if (process.env.P445_SHOTS) await page.locator("#composer").screenshot({ path: `${process.env.P445_SHOTS}/p445-2-typed.png` });

  // More words go below, without a second greeting, in the language chosen; a browser that stops by itself loses none.
  await panel.getByLabel("Spoken language").selectOption("Telugu");
  await panel.getByRole("button", { name: "Speak" }).click();
  await mic(page, (m, a) => m.say(...a), ["రేపు వస్తాం"]);
  await mic(page, (m) => m.quiet());
  await expect(message).toContainText("రేపు వస్తాం");
  await expect(message.getByText("Hello E2E Requester,")).toHaveCount(1);
  expect(await mic(page, (m) => m.lang)).toBe("te-IN");

  // A refused microphone says what to do.
  await panel.getByRole("button", { name: "Speak" }).click();
  await mic(page, (m) => m.fail("not-allowed"));
  await expect(panel.getByRole("alert")).toContainText("The browser may not use the microphone.");

  // Send while it listens: nothing goes out until the last words have been read.
  await panel.getByRole("button", { name: "Speak" }).click();
  await mic(page, (m, a) => m.say(...a), ["last words"]);
  await send.click();
  await expect(panel.getByRole("alert")).toContainText("nothing was sent");
  await expect(message).toContainText("last words");
  await expect(page.getByText("Reply sent.")).toHaveCount(0);
  await send.click();
  await expect(page.getByText("Reply sent.")).toBeVisible({ timeout: 30_000 });
  await page.goto(`${request}?tab=conversations`);
  await expect(page.getByText("The engineer comes tomorrow at eleven please keep the laptop on.")).toHaveCount(1, { timeout: 30_000 });

  // A note is spoken without a greeting.
  await page.goto(`${request}?tab=conversations&compose=note`);
  await panel.getByLabel("Spoken language").selectOption("English");
  await panel.getByRole("button", { name: "Speak" }).click();
  await mic(page, (m, a) => m.say(...a), ["checked the cable"]);
  await panel.getByRole("button", { name: "Stop" }).click();
  await expect(message).toHaveText("Checked the cable.");

  // Switched off in Setup, the button is gone.
  const box = page.getByLabel(/^Technicians may speak replies and notes/);
  const save = async (on: boolean) => {
    await page.goto("/admin/request-settings");
    await box.setChecked(on);
    await page.locator("form", { has: box }).getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Settings saved.")).toBeVisible({ timeout: 30_000 });
  };
  try {
    await save(false);
    await page.goto(`${request}?tab=conversations&compose=reply`);
    await expect(message).toBeVisible({ timeout: 30_000 });
    await expect(panel).toHaveCount(0);
  } finally {
    await save(true);
  }
});

test("a browser that cannot listen shows no button", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined }));
  await signIn(page, E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD!);
  await page.goto("/requests");
  const href = await page.locator('a[href^="/requests/"]').filter({ hasText: /E2E/ }).first().getAttribute("href");
  await page.goto(`${href!.split("?")[0]}?tab=conversations&compose=reply`);
  await expect(page.getByLabel("Message", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-voice-typing]")).toHaveCount(0);
});
