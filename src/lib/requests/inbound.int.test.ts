import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { requestThreadId } from "@/lib/mail/outbox";
import { processInboundEmails } from "./inbound";
import { checkSlaBreaches } from "./jobs";

const MARK = "@inbound.int.test";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: users.map((u) => u.id) } }, select: { id: true } });
  const ids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { fromAddress: { endsWith: MARK } }] } });
  await db.request.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const inbound = (over: Partial<{ fromAddress: string; subject: string; textBody: string; inReplyTo: string | null; headers: object }>) =>
  db.emailMessage.create({
    data: {
      direction: "INBOUND",
      status: "RECEIVED",
      messageId: `<${Math.random().toString(36).slice(2)}@client.example>`,
      fromAddress: `alice${MARK}`,
      toAddresses: ["servicedesk@example.com"],
      subject: "VPN keeps dropping",
      textBody: "Every ten minutes.",
      headers: { fromName: "Alice Example" },
      ...over,
    },
  });

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("inbound email", () => {
  it("does not turn a reply to a change notification into a request", async () => {
    const outbound = await db.emailMessage.create({
      data: {
        direction: "OUTBOUND",
        status: "SENT",
        messageId: `<msg.change-${Math.random().toString(36).slice(2)}@example.com>`,
        fromAddress: "servicedesk@example.com",
        toAddresses: [`alice${MARK}`],
        subject: "[CH-1] Change status: Waiting for CAB",
        textBody: "x",
        entityType: "Change",
        entityId: "not-a-request",
      },
    });
    const reply = await inbound({ subject: "Re: [CH-1] Change status", inReplyTo: outbound.messageId });
    await processInboundEmails();
    const saved = await db.emailMessage.findUniqueOrThrow({ where: { id: reply.id } });
    expect(saved.status).toBe("IGNORED");
    expect(saved.note).toMatch(/change email/);
    await db.emailMessage.delete({ where: { id: outbound.id } });
  });

  it("creates a request and a login-disabled requester from an unknown sender", async () => {
    const msg = await inbound({});
    await processInboundEmails();
    const saved = await db.emailMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(saved.status).toBe("PROCESSED");
    const request = await db.request.findUniqueOrThrow({ where: { id: saved.entityId! }, include: { requester: true, mode: true } });
    expect(request.subject).toBe("VPN keeps dropping");
    expect(request.requester.name).toBe("Alice Example");
    expect(request.requester.loginEnabled).toBe(false);
    expect(request.mode?.systemKey).toBe("email");
  });

  it("threads a reply onto the request by its thread id", async () => {
    const request = await db.request.findFirstOrThrow({ where: { requester: { email: `alice${MARK}` } } });
    await inbound({ subject: "Re: something", textBody: "More detail.\n\nOn Mon, Service Desk wrote:\n> old", inReplyTo: requestThreadId(request.id) });
    await processInboundEmails();
    const comments = await db.requestComment.findMany({ where: { requestId: request.id } });
    expect(comments).toHaveLength(1);
    expect(comments[0].kind).toBe("REQUESTER_MESSAGE");
    expect(comments[0].body).toBe("More detail.");
  });

  it("threads a real client reply that references our outbound Message-ID", async () => {
    const request = await db.request.findFirstOrThrow({ where: { requester: { email: `alice${MARK}` } } });
    const outbound = await db.emailMessage.findFirstOrThrow({ where: { direction: "OUTBOUND", entityId: request.id } });
    expect(outbound.messageId).toMatch(/^<msg\./);
    const before = await db.request.count();
    await inbound({
      subject: "Re: We received your request",
      textBody: "Thanks, any update?",
      inReplyTo: outbound.messageId,
      headers: { fromName: "Alice Example" },
    });
    // References as a mail client sends them: thread root plus the message replied to.
    await db.emailMessage.updateMany({
      where: { direction: "INBOUND", status: "RECEIVED", fromAddress: `alice${MARK}` },
      data: { references: `${requestThreadId(request.id)} ${outbound.messageId}` },
    });
    await processInboundEmails();
    expect(await db.request.count()).toBe(before);
    const last = await db.requestComment.findFirstOrThrow({ where: { requestId: request.id }, orderBy: { createdAt: "desc" } });
    expect(last.body).toBe("Thanks, any update?");
  });

  it("falls back to the [INC-n] tag in the subject", async () => {
    const request = await db.request.findFirstOrThrow({ where: { requester: { email: `alice${MARK}` } } });
    const before = await db.request.count();
    await inbound({ subject: `Re: [INC-${request.number}] VPN keeps dropping`, textBody: "Subject tag reply", inReplyTo: "<unknown@elsewhere>" });
    await processInboundEmails();
    expect(await db.request.count()).toBe(before);
    expect(await db.requestComment.count({ where: { requestId: request.id, body: "Subject tag reply" } })).toBe(1);
  });

  it("ignores auto-replies", async () => {
    const msg = await inbound({ subject: "Out of office", headers: { "auto-submitted": "auto-replied" } });
    await processInboundEmails();
    const saved = await db.emailMessage.findUniqueOrThrow({ where: { id: msg.id } });
    expect(saved.status).toBe("IGNORED");
  });
});

describe("SLA breach job", () => {
  it("flags overdue requests and fires each escalation level once", async () => {
    const request = await db.request.findFirstOrThrow({ where: { requester: { email: `alice${MARK}` } }, include: { sla: { include: { escalations: true } } } });
    expect(request.sla?.escalations.length).toBeGreaterThan(0);
    // Move the due date into the past.
    await db.request.update({ where: { id: request.id }, data: { resolutionDueAt: new Date(Date.now() - 3 * 3600_000), isOverdue: false } });
    await checkSlaBreaches();
    const after = await db.request.findUniqueOrThrow({ where: { id: request.id } });
    expect(after.isOverdue).toBe(true);
    const levels = request.sla!.escalations.filter((e) => e.kind === "RESOLUTION").length;
    expect(after.resolutionEscalationLevel).toBe(levels);
    const before = await db.auditLog.count({ where: { entityId: request.id, action: "sla.escalated" } });
    await checkSlaBreaches();
    expect(await db.auditLog.count({ where: { entityId: request.id, action: "sla.escalated" } })).toBe(before);
  });
});
