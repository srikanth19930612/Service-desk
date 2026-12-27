// Phase 511: the staff mails leave in the organisation's colour and with its logo, and a mail written
// in plain words alone gets the desk's look too.
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p511.int.test";
let look: Awaited<ReturnType<typeof getSetting<"mailLook">>>;
let instance: Awaited<ReturnType<typeof getSetting<"instance">>>;

const cleanup = () => db.emailMessage.deleteMany({ where: { toAddresses: { has: `tech${MARK}` } } });
beforeAll(async () => {
  [look, instance] = [await getSetting("mailLook"), await getSetting("instance")];
  await cleanup();
});
afterAll(async () => {
  await saveSetting("mailLook", look);
  await saveSetting("instance", instance);
  await cleanup();
  await db.$disconnect();
});

/** The HTML a mail leaves with. */
async function sent(subject: string, html?: string) {
  await enqueueEmail({ to: [`tech${MARK}`], subject, text: "Please look at it.\n\nhttps://desk.example/requests/7", html });
  const wire: { to: string[]; subject: string; html?: string }[] = [];
  await deliverQueuedEmails(5000, { sendMail: async (m: never) => (wire.push(m), { messageId: "<x@y>" }) } as never);
  return wire.find((m) => m.subject === subject && m.to.includes(`tech${MARK}`))!.html!;
}

it("puts in the colour, the logo and the name of the day it is sent", async () => {
  await saveSetting("mailLook", { main: "#1f0a4d", mark: "#e1061a" });
  await saveSetting("instance", { ...instance, name: "Desk & Co", logo: { storageKey: "ab/p511.png", mimeType: "image/png" } });
  const html = await sent("P511 to approve", renderEmailHtml("P511 to approve", ["Please look at it."], { label: "Open", url: "https://desk.example/a" }));
  expect(html.match(/bgcolor="#1f0a4d"/g)).toHaveLength(2);
  expect(html).toMatch(/<img src="[^"]*\/instance-logo\?v=p511\.png"/);
  expect(html).toContain("Desk &amp; Co");
});

it("gives a mail of plain words the same look, with its address as a link; Outlook gets no WebP logo", async () => {
  await saveSetting("instance", { ...instance, logo: { storageKey: "ab/p511.webp", mimeType: "image/webp" } });
  const html = await sent("P511 <plain>");
  expect(html).toMatch(/<h1 class="head"[^>]*>P511 &lt;plain&gt;<\/h1>/);
  expect(html).toContain('<a href="https://desk.example/requests/7"');
  expect(html).not.toContain("<img");
});
