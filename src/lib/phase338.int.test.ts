// Phase 338: automatic senders listed in Setup > Mail server settings (a monitoring system's
// alerts from noreply@) raise requests, and the desk never emails them or any noreply@ address.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/mail/outbox";
import { saveMailServer } from "@/lib/mail/server";
import { processInboundEmails } from "@/lib/requests/inbound";
import { getSetting, saveSetting } from "@/lib/settings";

const DOMAIN = "p338.int.test";
const P = "P338 ";
const ALERTS = `noreply@${DOMAIN}`;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: `@${DOMAIN}` } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const requests = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  await db.emailMessage.deleteMany({ where: { OR: [{ fromAddress: { endsWith: `@${DOMAIN}` } }, { subject: { startsWith: P } }, { entityId: { in: requests.map((r) => r.id) } }] } });
  await db.request.deleteMany({ where: { id: { in: requests.map((r) => r.id) } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

let mailBefore: Awaited<ReturnType<typeof getSetting<"mail">>>;

beforeAll(async () => {
  await cleanup();
  mailBefore = await getSetting("mail");
});

afterAll(async () => {
  await saveSetting("mail", mailBefore);
  await cleanup();
  await db.$disconnect();
});

const alert = (n: string) =>
  db.emailMessage.create({
    data: {
      direction: "INBOUND",
      status: "RECEIVED",
      messageId: `<${n}-${Date.now()}@${DOMAIN}>`,
      fromAddress: ALERTS,
      toAddresses: ["support@servicedesk.test"],
      subject: `${P}Problem: Windows: High memory utilization ${n}`,
      textBody: "Host: SRV-01\nSeverity: Average",
      headers: { senderAuth: "pass", "auto-submitted": "auto-generated" },
    },
  });

describe("automatic senders that raise requests", () => {
  it("skip a monitoring alert until its sender is listed, then raise a request without writing back", async () => {
    await saveSetting("mail", { ...mailBefore, automatedSenders: [] });
    const skipped = await alert("before");
    await processInboundEmails();
    const s = await db.emailMessage.findUniqueOrThrow({ where: { id: skipped.id } });
    expect([s.status, s.entityId, s.note]).toEqual(["IGNORED", null, "Automated sender"]);

    await saveSetting("mail", { ...mailBefore, automatedSenders: [`@${DOMAIN}`] });
    const wanted = await alert("after");
    await processInboundEmails();
    const w = await db.emailMessage.findUniqueOrThrow({ where: { id: wanted.id } });
    expect(w.status).toBe("PROCESSED");
    const request = await db.request.findUniqueOrThrow({ where: { id: w.entityId! }, include: { requester: true } });
    expect(request.subject).toBe(`${P}Problem: Windows: High memory utilization after`);
    expect(request.requester.email).toBe(ALERTS);
    // No acknowledgement or any other mail goes to the alert sender.
    expect(await db.emailMessage.count({ where: { direction: "OUTBOUND", toAddresses: { has: ALERTS } } })).toBe(0);
  });

  it("never queue mail for noreply@ addresses or listed senders; the others still get it", async () => {
    await saveSetting("mail", { ...mailBefore, automatedSenders: [`alerts@${DOMAIN}`] });
    const none = await enqueueEmail({ to: [`no-reply@${DOMAIN}`, `ALERTS@${DOMAIN}`, `postmaster@${DOMAIN}`], subject: `${P}nobody`, text: "x" });
    expect(none).toBeNull();
    const some = await enqueueEmail({ to: [`person@${DOMAIN}`, `donotreply@${DOMAIN}`], cc: [`alerts@${DOMAIN}`, `boss@${DOMAIN}`], bcc: [`noreply@${DOMAIN}`], subject: `${P}some`, text: "x" });
    expect(some?.toAddresses).toEqual([`person@${DOMAIN}`]);
    expect(some?.ccAddresses).toEqual([`boss@${DOMAIN}`]);
    expect(some?.bccAddresses).toEqual([]);
  });

  it("save the list from Setup, one per line, and refuse what is not an address or @domain", async () => {
    const admin = await db.user.findFirstOrThrow({ where: { userType: "TECHNICIAN", isActive: true }, select: { id: true } });
    const requests = await getSetting("requests");
    const base = { replyBackName: mailBefore.replyBackName, replyTo: mailBefore.replyTo ?? "", acceptUnknownSenders: requests.acceptUnknownSenders, disableEmailRequests: !requests.createFromEmail, senderCheck: mailBefore.senderCheck, trustedAuthServer: mailBefore.trustedAuthServer };
    await saveMailServer({ ...base, automatedSenders: `Alerts@${DOMAIN}\n@Monitor.${DOMAIN}, alerts@${DOMAIN}\n\n` }, admin.id);
    expect((await getSetting("mail")).automatedSenders).toEqual([`alerts@${DOMAIN}`, `@monitor.${DOMAIN}`]);
    await expect(saveMailServer({ ...base, automatedSenders: "not an address" }, admin.id)).rejects.toThrow("Check the highlighted fields.");
  });
});
