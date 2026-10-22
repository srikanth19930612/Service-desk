// Phase 73: mail with attachments and Bcc, reply files going to the requester, and forwarding
// a solution.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { enqueueEmail } from "@/lib/mail/outbox";
import { addComment, createRequest, type Actor } from "@/lib/requests/service";
import { ForwardError, forwardDraft, forwardSolution } from "@/lib/solutions/forward";
import { createSolution } from "@/lib/solutions/service";
import { MAX_MAIL_ATTACHMENT_BYTES, removeFiles, saveBuffer, storedFiles } from "@/lib/storage";

const MARK = "@p73.int.test";
const P = "INTP73 ";
let tech: Actor & { id: string };
let requesterId = "";

type Sent = { to?: unknown; cc?: unknown; bcc?: unknown; attachments?: { filename: string; path: string }[] };
const stub = () => {
  const calls: Sent[] = [];
  return { calls, transport: { sendMail: async (m: Sent) => (calls.push(m), { messageId: `<stub-${calls.length}@test>` }) } as never };
};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const sols = await db.solution.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const all = [...reqs, ...sols].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: all } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: all } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.solution.deleteMany({ where: { id: { in: sols.map((s) => s.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P73 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P73 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("outgoing mail", () => {
  it("sends files and blind copies, sends a plain mail exactly as before, and notes a file gone", async () => {
    const file = await saveBuffer("notes.txt", "text/plain", Buffer.from("hello"));
    const gone = await saveBuffer("gone.txt", "text/plain", Buffer.from("bye"));
    const withFiles = await enqueueEmail({ to: [`a${MARK}`], bcc: [`hidden${MARK}`], subject: `${P}files`, text: "x", attachments: [file, gone] });
    const plain = await enqueueEmail({ to: [`b${MARK}`], subject: `${P}plain`, text: "y" });
    await removeFiles([gone]);
    const { calls, transport } = stub();
    await deliverQueuedEmails(5000, transport);
    const sentFiles = calls.find((c) => JSON.stringify(c.to).includes(`a${MARK}`))!;
    expect(sentFiles.bcc).toEqual([`hidden${MARK}`]);
    expect(sentFiles.attachments?.map((a) => a.filename)).toEqual(["notes.txt"]);
    const sentPlain = calls.find((c) => JSON.stringify(c.to).includes(`b${MARK}`))!;
    expect(sentPlain.bcc).toBeUndefined();
    expect(sentPlain.attachments).toBeUndefined();
    const row = await db.emailMessage.findUniqueOrThrow({ where: { id: withFiles!.id } });
    expect(row.status).toBe("SENT");
    expect(row.lastError).toContain("gone.txt");
    expect((await db.emailMessage.findUniqueOrThrow({ where: { id: plain!.id } })).lastError).toBeNull();
  });

  it("names the files that would make a mail too large instead of attaching them", async () => {
    const small = { storageKey: "none/small", fileName: "small.pdf", mimeType: "application/pdf", size: 1000 };
    const big = { storageKey: "none/big", fileName: "huge.iso", mimeType: "application/octet-stream", size: MAX_MAIL_ATTACHMENT_BYTES };
    const m = await enqueueEmail({ to: [`c${MARK}`], subject: `${P}big`, text: "z", attachments: [small, big] });
    expect(storedFiles(m!.attachments).map((f) => f.fileName)).toEqual(["small.pdf"]);
    expect(m!.textBody).toContain("Not attached (too large for email): huge.iso");
  });
});

describe("request replies", () => {
  it("send the reply's files to the requester", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Printer`, requesterId }, tech, { source: "console" });
    const file = await saveBuffer("driver.zip", "application/zip", Buffer.from("zip"));
    await addComment(r.id, { kind: "REPLY", body: "Here is the driver." }, tech, [file]);
    const mails = await db.emailMessage.findMany({ where: { entityId: r.id, direction: "OUTBOUND", toAddresses: { has: `req${MARK}` } } });
    const withFile = mails.filter((m) => storedFiles(m.attachments).some((f) => f.storageKey === file.storageKey));
    expect(withFile).toHaveLength(1);
  });
});

describe("forwarding a solution", () => {
  it("fills the draft from the template, sends to To, Cc and Bcc with files, and keeps Bcc out of the history", async () => {
    const s = await createSolution({ title: `${P}Printer setup`, content: "Steps", isPublic: true }, tech, { submit: true, canApprove: true });
    const draft = await forwardDraft(s.id, tech.name);
    expect(draft.subject).toContain(`${P}Printer setup`);
    expect(draft.body).toContain(`/portal/solutions/${s.number}`);
    const file = await saveBuffer("photo.png", "image/png", Buffer.from("png"));
    await forwardSolution(s.id, { to: [`to${MARK}`], cc: [`cc${MARK}`], bcc: [`bcc${MARK}`], subject: `${P}Have a look`, body: draft.body }, [file], tech);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityId: s.id, subject: `${P}Have a look` } });
    expect(mail).toMatchObject({ toAddresses: [`to${MARK}`], ccAddresses: [`cc${MARK}`], bccAddresses: [`bcc${MARK}`] });
    expect(storedFiles(mail.attachments)).toHaveLength(1);
    const log = await db.auditLog.findFirstOrThrow({ where: { entityId: s.id, action: "solution.forwarded" } });
    expect(JSON.stringify(log.changes)).not.toContain("bcc");
  });

  it("links an internal or unpublished solution to the console, and refuses bad input", async () => {
    const s = await createSolution({ title: `${P}Internal steps`, content: "Steps", isPublic: false }, tech);
    expect((await forwardDraft(s.id, tech.name)).body).toContain(`/solutions/${s.number}`);
    expect((await forwardDraft(s.id, tech.name)).body).not.toContain("/portal/");
    await expect(forwardSolution(s.id, { to: [], subject: "x" }, [], tech)).rejects.toThrow(ForwardError);
    await expect(forwardSolution(s.id, { to: ["not-an-address"], subject: "x" }, [], tech)).rejects.toThrow(ForwardError);
    const many = Array.from({ length: 21 }, (_, i) => `p${i}${MARK}`);
    await expect(forwardSolution(s.id, { to: many, subject: "x" }, [], tech)).rejects.toThrow(ForwardError);
  });
});
