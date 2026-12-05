// Phase 343: Approve and Reject buttons in request approval emails, as the reference's approval mails
// offer. Each button opens My approvals with that request's approval first and the decision chosen;
// the approver signs in and confirms. The links carry no authority of their own.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { approvalDecisionUrl, focusApprovals, parseEmailFocus } from "@/lib/requests/approval-links";
import { htmlParagraphs } from "@/lib/requests/notify";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { createRequest } from "@/lib/requests/service";
import { submitForApproval } from "@/lib/requests/service-extras";

const MARK = "@p343.int.test";
const P = "INTP343 ";
let requester = { id: "", name: "P343 Requester" };
let approver = { id: "", name: "P343 Approver" };

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  requester = { id: (await db.user.create({ data: { email: `requester${MARK}`, name: requester.name, userType: "REQUESTER" } })).id, name: requester.name };
  approver = { id: (await db.user.create({ data: { email: `approver${MARK}`, name: approver.name, userType: "REQUESTER" } })).id, name: approver.name };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the approval email", () => {
  it("carries Approve and Reject buttons for that request, and the same links in plain text", async () => {
    const by = { ...requester, type: "user" as const };
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}new laptop`, description: "x", requesterId: requester.id }, by, { source: "portal" });
    await submitForApproval(r.id, [[approver.id]], by);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: r.id, toAddresses: { has: `approver${MARK}` } }, orderBy: { sendAfter: "desc" } });
    const approve = `${appUrl()}/approvals?request=${r.number}&decision=approve`;
    const reject = `${appUrl()}/approvals?request=${r.number}&decision=reject`;
    expect(mail.textBody).toContain(`Approve: ${approve}`);
    expect(mail.textBody).toContain(`Reject: ${reject}`);
    // The HTML mail shows them as two buttons (the & escaped), never the bare placeholder.
    expect(mail.htmlBody).toContain(`href="${approve.replace("&", "&amp;")}"`);
    expect(mail.htmlBody).toMatch(/>Approve<\/a>[\s\S]*>Reject<\/a>/);
    expect(mail.htmlBody).not.toContain("{{");
    // Sending it decided nothing.
    expect((await db.approval.findFirstOrThrow({ where: { approverId: approver.id, stage: { requestId: r.id } } })).status).toBe("PENDING");
  });

  it("builds the buttons from the request number only, whatever values the template is given", () => {
    const [html] = htmlParagraphs("{{approval.buttons}}", { "approval.buttons": '<script>alert(1)</script>' }, { "approval.buttons": '<a href="https://evil.example">Approve</a>' }, 7);
    expect(html).toEqual({ html: expect.stringContaining(approvalDecisionUrl(7, "approve").replace("&", "&amp;")) });
    expect(JSON.stringify(html)).not.toMatch(/evil|script/);
    // Inside a sentence the placeholder is plain text, as every other one.
    expect(htmlParagraphs("Decide: {{approval.buttons}}", { "approval.buttons": "Approve: x" }, {}, 7)).toEqual(["Decide: Approve: x"]);
  });

  it("is the default of the approval, reminder and answered mails", () => {
    for (const event of ["approval.requested.approver", "approval.reminder.approver", "approval.info_answered.approver"]) {
      expect(NOTIFICATION_EVENTS.find((e) => e.event === event)?.body).toMatch(/\n\n\{\{approval\.buttons\}\}\n\n/);
    }
  });
});

describe("the stored templates (migration)", () => {
  const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261222090000_phase343_approval_buttons/migration.sql"), "utf8");
  const statements = sql
    .split(/;\s*\n/)
    .map((s) => s.replace(/^--.*$/gm, "").trim())
    .filter(Boolean);
  const OLD = "Hello,\n\n{{actor.name}} asked for your approval on {{request.ref}} ({{request.subject}}) raised by {{requester.name}}.\n\n{{request.description}}\n\nApprove or reject it here:\n{{approvals.link}}";
  const event = "approval.requested.approver";

  it("upgrades a template still worded as the old default and leaves a changed one alone", async () => {
    const before = await db.notificationTemplate.findUnique({ where: { event } });
    const put = (body: string) => db.notificationTemplate.upsert({ where: { event }, update: { body }, create: { event, subject: "x", body } });
    const run = async () => {
      for (const s of statements) await db.$executeRawUnsafe(s);
    };
    try {
      await put(OLD);
      await run();
      expect((await db.notificationTemplate.findUniqueOrThrow({ where: { event } })).body).toBe(NOTIFICATION_EVENTS.find((e) => e.event === event)!.body);
      await put(`${OLD}\n\nThanks, IT`);
      await run();
      expect((await db.notificationTemplate.findUniqueOrThrow({ where: { event } })).body).toBe(`${OLD}\n\nThanks, IT`);
    } finally {
      if (before) await db.notificationTemplate.update({ where: { event }, data: { body: before.body, subject: before.subject, enabled: before.enabled } });
      else await db.notificationTemplate.delete({ where: { event } });
    }
  });
});

describe("opening My approvals from the email", () => {
  it("reads only a request number and a known decision from the address", () => {
    expect(parseEmailFocus({ request: "42", decision: "reject" })).toEqual({ number: 42, decision: "REJECTED" });
    expect(parseEmailFocus({ request: "42", decision: "approve" })).toEqual({ number: 42, decision: "APPROVED" });
    expect(parseEmailFocus({ request: "42", decision: "NEED_INFO" })).toEqual({ number: 42, decision: null });
    expect(parseEmailFocus({ request: "42", decision: "constructor" })).toEqual({ number: 42, decision: null });
    for (const request of ["", "4x", "-1", "1e3", "12345678901"]) expect(parseEmailFocus({ request })).toBeNull();
    expect(parseEmailFocus({ request: ["42"] })).toBeNull();
  });

  it("puts the request's approval first, and finds nothing that is not among the person's own", () => {
    const a = (number: number) => ({ id: `a${number}`, stage: { request: { number } } });
    const mine = [a(1), a(2), a(3)];
    const hit = focusApprovals(mine, { number: 3 });
    expect(hit.list.map((x) => x.id)).toEqual(["a3", "a1", "a2"]);
    expect([...hit.focused].map((x) => x.id)).toEqual(["a3"]);
    const miss = focusApprovals(mine, { number: 99 });
    expect(miss.list).toEqual(mine);
    expect(miss.focused.size).toBe(0);
    expect(focusApprovals(mine, null).focused.size).toBe(0);
  });
});
