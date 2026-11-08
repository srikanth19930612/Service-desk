// Phase 90: Setup > Mail server settings and Mail addresses. Outgoing mail carries the reply-back
// name and Reply-To; the added addresses count as the desk's own; saving the incoming options
// changes only those two request settings.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { enqueueEmail } from "@/lib/mail/outbox";
import { addMailAddress, MailServerError, mailAddresses, ownAddresses, removeMailAddress, saveMailServer, supportAddress } from "@/lib/mail/server";
import { processInboundEmails } from "@/lib/requests/inbound";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p90.int.test";
const P = "INTP90 ";
const ALIAS = `helpdesk${MARK}`;
let adminId = "";
let mail: Awaited<ReturnType<typeof getSetting<"mail">>>;
let requests: Awaited<ReturnType<typeof getSetting<"requests">>>;

type Sent = { from?: unknown; replyTo?: unknown; subject?: string };
const stub = () => {
  const calls: Sent[] = [];
  return { calls, transport: { sendMail: async (m: Sent) => (calls.push(m), { messageId: `<stub-${calls.length}@test>` }) } as never };
};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  [mail, requests] = await Promise.all([getSetting("mail"), getSetting("requests")]);
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P90 Admin", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await saveSetting("mail", mail);
  await saveSetting("requests", requests);
  await cleanup();
  await db.$disconnect();
});

describe("mail addresses", () => {
  it("adds an address once, offers it for Reply-To, and keeps the Reply-To address until another is chosen", async () => {
    await addMailAddress(ALIAS.toUpperCase(), adminId);
    const now = await getSetting("mail");
    // Added after any addresses the instance already has.
    expect(mailAddresses(now, await supportAddress())).toEqual([...new Set([await supportAddress(), ...mail.addresses, ALIAS])]);
    await expect(addMailAddress(ALIAS, adminId)).rejects.toThrow(MailServerError);
    await expect(addMailAddress("not an address", adminId)).rejects.toThrow("Enter an email address.");
    expect(await ownAddresses()).toContain(ALIAS);

    await expect(saveMailServer({ replyBackName: "", replyTo: `other${MARK}`, acceptUnknownSenders: true, disableEmailRequests: false }, adminId)).rejects.toThrow("Choose one of the mail addresses.");
    await saveMailServer({ replyBackName: "", replyTo: ALIAS, acceptUnknownSenders: requests.acceptUnknownSenders, disableEmailRequests: !requests.createFromEmail }, adminId);
    await expect(removeMailAddress(ALIAS, adminId)).rejects.toThrow("Choose another Reply-To address first.");
  });
});

describe("mail server settings", () => {
  it("change only the two incoming request settings, the second one the reverse of createFromEmail", async () => {
    const before = await getSetting("requests");
    await saveMailServer({ replyBackName: "", replyTo: ALIAS, acceptUnknownSenders: false, disableEmailRequests: true }, adminId);
    const after = await getSetting("requests");
    expect(after).toEqual({ ...before, acceptUnknownSenders: false, createFromEmail: false });
    await expect(saveMailServer({ replyBackName: 'Desk "A"', replyTo: "", acceptUnknownSenders: true, disableEmailRequests: false }, adminId)).rejects.toThrow(MailServerError);
    await saveMailServer({ replyBackName: "", replyTo: ALIAS, acceptUnknownSenders: before.acceptUnknownSenders, disableEmailRequests: !before.createFromEmail }, adminId);
    expect(await getSetting("requests")).toEqual(before);
  });

  it("sends with the reply-back name and Reply-To, and exactly as before when they are empty", async () => {
    try {
      await saveMailServer({ replyBackName: "P90 Help Desk", replyTo: ALIAS, acceptUnknownSenders: true, disableEmailRequests: false }, adminId);
      const queued = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}named`, text: "Hi" });
      const { calls, transport } = stub();
      await deliverQueuedEmails(5000, transport);
      const named = calls.find((c) => c.subject === `${P}named`)!;
      expect(named.from).toEqual({ name: "P90 Help Desk", address: await supportAddress() });
      expect(named.replyTo).toBe(ALIAS);
      expect((await db.emailMessage.findUniqueOrThrow({ where: { id: queued!.id } })).status).toBe("SENT");

      await saveMailServer({ replyBackName: "", replyTo: "", acceptUnknownSenders: true, disableEmailRequests: false }, adminId);
      const plain = await enqueueEmail({ to: [`someone${MARK}`], subject: `${P}plain`, text: "Hi" });
      const second = stub();
      await deliverQueuedEmails(5000, second.transport);
      const sent = second.calls.find((c) => c.subject === `${P}plain`)!;
      expect(sent.from).toBe(plain!.fromAddress);
      expect(sent).not.toHaveProperty("replyTo");
    } finally {
      await saveSetting("requests", requests);
    }
  });
});

describe("incoming mail", () => {
  it("never turns mail from an added address into a request, and leaves it off the copied list", async () => {
    const ownSent = await db.emailMessage.create({
      data: { direction: "INBOUND", status: "RECEIVED", messageId: `<own-${Date.now()}@p90>`, fromAddress: ALIAS, toAddresses: [await supportAddress()], subject: `${P}Auto reply`, textBody: "Out of office", headers: {} },
    });
    const copied = await db.emailMessage.create({
      data: {
        direction: "INBOUND",
        status: "RECEIVED",
        messageId: `<cc-${Date.now()}@p90>`,
        fromAddress: `req${MARK}`,
        toAddresses: [await supportAddress()],
        ccAddresses: [ALIAS, `boss${MARK}`],
        subject: `${P}Printer`,
        textBody: "Broken",
        headers: { fromName: "P90 Requester" },
      },
    });
    await processInboundEmails();
    const own = await db.emailMessage.findUniqueOrThrow({ where: { id: ownSent.id } });
    expect(own.status).toBe("IGNORED");
    expect(own.note).toBe("Sent from the service desk's own address");
    const row = await db.emailMessage.findUniqueOrThrow({ where: { id: copied.id } });
    const request = await db.request.findUniqueOrThrow({ where: { id: row.entityId! } });
    expect(request.emailsToNotify).toEqual([`boss${MARK}`]);
  });
});
