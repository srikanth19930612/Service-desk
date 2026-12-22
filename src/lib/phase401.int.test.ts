// Phase 401: a reply sent from a mail program to an email the desk received (not one it sent) joins
// the request that email made or joined, instead of making another. Live, 180 requests in 60 days
// were such replies: someone answered the requester's first email with Reply all, or the requester
// wrote again in the same thread. The thread is told by the email's In-Reply-To and References
// only, never by its subject. Whoever was on the To or Cc of the request, or of the email replied
// to, counts as part of the conversation; anyone else still makes a request of their own.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { processInboundEmails } from "@/lib/requests/inbound";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p401.int.test";
const P = "INTP401 ";
let n = 0;
let createFromEmail: boolean | undefined;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: ids } }, { subject: { contains: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: ids } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { subject: { contains: P } }, { fromAddress: { endsWith: MARK } }] } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  createFromEmail = (await getSetting("requests")).createFromEmail;
  if (!createFromEmail) await saveSetting("requests", { ...(await getSetting("requests")), createFromEmail: true });
  await db.user.create({ data: { email: `asha${MARK}`, name: "P401 Asha" } });
  await db.user.create({ data: { email: `tech${MARK}`, name: "P401 Tech", userType: "TECHNICIAN" } });
});

afterAll(async () => {
  await cleanup();
  if (createFromEmail === false) await saveSetting("requests", { ...(await getSetting("requests")), createFromEmail: false });
  await db.$disconnect();
});

type Mail = { from: string; subject: string; to?: string[]; cc?: string[]; inReplyTo?: string; references?: string[] };

/** An email arrives; returns its Message-ID and the request it made or joined. */
async function arrives(m: Mail) {
  const messageId = `<p401-${++n}-${Date.now()}@mail.example>`;
  const row = await db.emailMessage.create({
    data: {
      direction: "INBOUND",
      status: "RECEIVED",
      messageId,
      inReplyTo: m.inReplyTo ?? null,
      references: m.references?.join(" ") ?? null,
      fromAddress: m.from,
      toAddresses: m.to ?? ["desk@example.com"],
      ccAddresses: m.cc ?? [],
      subject: m.subject,
      textBody: `Message ${n}`,
      headers: {},
    },
  });
  await processInboundEmails();
  const done = await db.emailMessage.findUniqueOrThrow({ where: { id: row.id } });
  return { messageId, requestId: done.entityId };
}

const messagesOn = (requestId: string | null) => db.requestComment.count({ where: { requestId: requestId ?? "" } });

describe("a reply to an email the desk received", () => {
  it("from the requester joins the request it made", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Camera 6 offline` });
    expect(first.requestId).toBeTruthy();
    const again = await arrives({ from: `asha${MARK}`, subject: `RE: ${P}Camera 6 offline`, inReplyTo: first.messageId, references: [first.messageId] });
    expect(again.requestId).toBe(first.requestId);
    expect(await messagesOn(first.requestId)).toBe(1);
  });

  it("from a technician answering in Outlook joins it too, as a note", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Printer jam` });
    const answer = await arrives({ from: `tech${MARK}`, subject: `RE: ${P}Printer jam`, inReplyTo: first.messageId, references: [first.messageId] });
    expect(answer.requestId).toBe(first.requestId);
    expect(await db.requestComment.findFirstOrThrow({ where: { requestId: first.requestId! } })).toMatchObject({ kind: "NOTE" });
  });

  it("from someone the first email was also addressed to joins it", async () => {
    // People on the Cc are kept to be told of the request; those on the To beside the desk are not.
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Gate camera`, to: ["desk@example.com", `ravi${MARK}`] });
    const ravi = await arrives({ from: `ravi${MARK}`, subject: `RE: ${P}Gate camera`, cc: [`asha${MARK}`], inReplyTo: first.messageId, references: [first.messageId] });
    expect(ravi.requestId).toBe(first.requestId);
  });

  it("further down the thread still finds it, through the replies it joined", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Lift camera` });
    const second = await arrives({ from: `tech${MARK}`, subject: `RE: ${P}Lift camera`, inReplyTo: first.messageId, references: [first.messageId] });
    // A mail program that keeps only the last message in In-Reply-To and References.
    const third = await arrives({ from: `asha${MARK}`, subject: `RE: RE: ${P}Lift camera`, inReplyTo: second.messageId, references: [second.messageId] });
    expect(third.requestId).toBe(first.requestId);
  });

  it("goes to the first request of a thread that was already split in two", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Parking camera` });
    // Made before this phase: a reply that became a request of its own.
    const split = await db.request.create({ data: { number: (await db.request.aggregate({ _max: { number: true } }))._max.number! + 1, subject: `RE: ${P}Parking camera`, kind: "INCIDENT", requesterId: (await db.user.findUniqueOrThrow({ where: { email: `asha${MARK}` } })).id, statusId: (await db.request.findUniqueOrThrow({ where: { id: first.requestId! } })).statusId } });
    const splitMail = `<p401-split-${Date.now()}@mail.example>`;
    await db.emailMessage.create({ data: { direction: "INBOUND", status: "PROCESSED", messageId: splitMail, fromAddress: `asha${MARK}`, toAddresses: ["desk@example.com"], subject: `RE: ${P}Parking camera`, entityType: "Request", entityId: split.id, headers: {} } });
    const next = await arrives({ from: `asha${MARK}`, subject: `RE: ${P}Parking camera`, inReplyTo: splitMail, references: [first.messageId, splitMail] });
    expect(next.requestId).toBe(first.requestId);
  });

  it("from someone who was on none of it still makes a request of their own", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Door camera` });
    const stranger = await arrives({ from: `someone${MARK}`, subject: `RE: ${P}Door camera`, inReplyTo: first.messageId, references: [first.messageId] });
    expect(stranger.requestId).toBeTruthy();
    expect(stranger.requestId).not.toBe(first.requestId);
  });

  it("is never found by its subject alone", async () => {
    const first = await arrives({ from: `asha${MARK}`, subject: `${P}Lobby camera` });
    const unrelated = await arrives({ from: `asha${MARK}`, subject: `RE: ${P}Lobby camera` });
    expect(unrelated.requestId).not.toBe(first.requestId);
  });
});
