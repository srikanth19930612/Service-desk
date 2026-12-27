// Phase 345: live chat. With nobody online the requester is told to raise a request; once the
// representative goes online at /chats the requester starts a chat, the representative accepts it
// from the queue, a message goes each way, the representative raises a request from the chat and
// the requester's chat shows its number; ending the chat closes it on both sides.
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { E2E_REQUESTER_EMAIL, E2E_TECH_EMAIL } from "./fixtures";
import { signIn } from "./helpers";

const TOPIC = "E2E P345 VPN keeps dropping";

function task(...args: string[]) {
  execFileSync("npx", ["tsx", "e2e/db-tasks.ts", "p345", ...args], { encoding: "utf8", shell: true });
}

test.afterAll(() => {
  task("off");
});

test("a requester chats with an online representative, who raises a request from the chat", async ({ browser }) => {
  test.setTimeout(240_000);
  task("on");

  const requester = await browser.newPage();
  requester.on("dialog", (d) => void d.accept());
  await signIn(requester, E2E_REQUESTER_EMAIL, process.env.E2E_REQUESTER_PASSWORD!);
  await requester.goto("/portal");
  await expect(requester.getByRole("link", { name: "Chat with us" })).toBeVisible();
  await requester.goto("/portal/chat");
  await expect(requester.getByText("Nobody is available to chat right now.")).toBeVisible();

  // The representative goes online.
  const tech = await browser.newPage();
  tech.on("dialog", (d) => void d.accept());
  await signIn(tech, E2E_TECH_EMAIL, process.env.E2E_TECH_PASSWORD!);
  await tech.goto("/chats");
  await tech.getByRole("button", { name: "Go online" }).click();
  await expect(tech.getByText("Online", { exact: true })).toBeVisible();

  // The requester starts a chat and waits.
  await requester.reload();
  await requester.getByLabel("What do you need?").fill(TOPIC);
  await requester.getByRole("button", { name: "Start chat" }).click();
  const mine = requester.getByRole("region", { name: "Chat" });
  await expect(mine).toHaveAttribute("data-chat-status", "WAITING");
  await expect(mine.getByRole("status")).toHaveText(/Waiting for someone to pick up your chat/);

  // The representative sees it in the queue (by the poll) and accepts it.
  const row = tech.locator(`li[data-chat="${TOPIC}"]`);
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole("button", { name: "Accept" }).click();
  await expect(tech).toHaveURL(/\/chats\/[^/]+$/);
  await expect(tech.getByRole("heading", { name: TOPIC })).toBeVisible();
  const theirs = tech.getByRole("region", { name: "Chat" });
  await expect(theirs).toHaveAttribute("data-chat-status", "ACTIVE");

  // The requester's chat is picked up; a message goes each way.
  await expect(mine).toHaveAttribute("data-chat-status", "ACTIVE", { timeout: 20_000 });
  await expect(mine.getByRole("status")).toHaveText(/Chatting with /);
  await theirs.getByLabel("Message").fill("Please restart the VPN client.");
  await theirs.getByRole("button", { name: "Send" }).click();
  await expect(mine.getByText("Please restart the VPN client.")).toBeVisible({ timeout: 20_000 });
  await mine.getByLabel("Message").fill("Done, still dropping.");
  await mine.getByLabel("Message").press("Enter");
  await expect(theirs.getByText("Done, still dropping.")).toBeVisible({ timeout: 20_000 });

  // The representative raises a request from the chat; the requester's chat shows it.
  await tech.getByRole("button", { name: "Raise a request from this chat" }).click();
  const link = tech.getByRole("link", { name: /^request [A-Z]+-\d+$/ });
  await expect(link).toBeVisible();
  const ref = (await link.textContent())!.replace("request ", "").trim();
  const number = ref.replace(/\D/g, "");
  await expect(mine.getByRole("status")).toContainText(`It is on request ${ref}.`, { timeout: 20_000 });

  // The request carries the chat.
  await link.click();
  await expect(tech).toHaveURL(new RegExp(`/requests/${number}$`), { timeout: 60_000 });
  await expect(tech.getByRole("heading", { level: 1, name: TOPIC })).toBeVisible();
  await expect(tech.getByText("via Chat")).toBeVisible();
  await expect(tech.getByText(/Raised from a live chat\./)).toBeVisible();

  // The representative ends the chat; the requester's side closes.
  await tech.goBack();
  await tech.getByRole("button", { name: "End chat" }).click();
  await expect(tech.getByRole("region", { name: "Chat" })).toHaveAttribute("data-chat-status", "ENDED");
  await expect(mine).toHaveAttribute("data-chat-status", "ENDED", { timeout: 20_000 });
  await expect(mine.getByLabel("Message")).toHaveCount(0);

  // Back on the chat page the requester can start again, and is pointed at the request.
  await requester.reload();
  await expect(requester.getByRole("link", { name: `request ${ref}` })).toBeVisible();
});
