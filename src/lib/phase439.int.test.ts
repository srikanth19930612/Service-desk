// Phase 439: a reply reopens a closed request within a window set in hours; a later one raises a new
// request linked to it. The same by email and on the portal, never for automatic answers.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { storeInbound } from "@/lib/mail/inbound";
import { replyTarget, takeReply } from "@/lib/requests/follow-up";
import { processInboundEmails } from "@/lib/requests/inbound";
import { formatRef } from "@/lib/requests/ref";
import { NOTIFICATION_EVENTS } from "@/lib/requests/notification-events";
import { PREVIOUS_TEXTS } from "@/lib/requests/notification-previous";
import { addComment, createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { mergeRequests } from "@/lib/requests/service-extras";
import { getSetting, saveSetting, upgraded } from "@/lib/settings";
import { saveBuffer } from "@/lib/storage";

const MARK = "@p439.int.test";
const P = "INTP439 ";
const HOUR = 3_600_000;
const DESK = "desk@p439desk.example";
type Requests = Awaited<ReturnType<typeof getSetting<"requests">>>;
let original: Requests;
let asha: Actor;
let ravi: Actor;
let tech: Actor;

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

const set = (over: Partial<Requests> = {}) => saveSetting("requests", { ...original, reopenMode: "WITHIN_DAYS", reopenWithinHours: 24, reopenFromStatusIds: [], reopenOtherMode: "CONVERSATION", createFromEmail: true, acceptUnknownSenders: true, ...over });

beforeAll(async () => {
  original = await getSetting("requests");
  await cleanup();
  const mk = async (key: string, userType: "REQUESTER" | "TECHNICIAN"): Promise<Actor> => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P439 ${key}`, userType } });
    return { id: u.id, name: u.name, type: "user" };
  };
  asha = await mk("asha", "REQUESTER");
  ravi = await mk("ravi", "REQUESTER");
  tech = await mk("tech", "TECHNICIAN");
  await set();
});

afterAll(async () => {
  await saveSetting("requests", original);
  await cleanup();
  await db.$disconnect();
});

const statusId = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const load = (id: string) => db.request.findUniqueOrThrow({ where: { id }, include: { status: true, attachments: true, followUps: true, comments: { orderBy: { createdAt: "asc" } } } });
const raise = (subject: string, over: object = {}) => createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId: asha.id!, technicianId: tech.id!, description: "First words.", ...over }, tech);

/** A request completed `hoursAgo` hours ago, as the desk does it. */
async function done(subject: string, hoursAgo: number, key: "closed" | "resolved" | "canceled" = "closed", over: object = {}) {
  const r = await raise(subject, over);
  await updateRequest(r.id, { statusId: await statusId(key), resolution: "Replaced the cable." }, tech, { freeMove: true, acknowledged: true });
  const at = new Date(Date.now() - hoursAgo * HOUR);
  await db.request.update({ where: { id: r.id }, data: { resolvedAt: at, closedAt: key === "resolved" ? null : at } });
  return db.request.findUniqueOrThrow({ where: { id: r.id } });
}

let n = 0;
type Mime = { from: string; subject: string; body?: string; headers?: Record<string, string>; cc?: string; type?: string };
/** A raw email arrives in the mailbox and is processed, as the worker does. */
async function arrives(m: Mime) {
  const messageId = `<p439-${++n}-${Date.now()}@mail.example>`;
  const head = {
    "Return-Path": `<${m.from}>`,
    From: m.from,
    To: DESK,
    ...(m.cc ? { Cc: m.cc } : {}),
    Subject: m.subject,
    "Message-ID": messageId,
    Date: new Date().toUTCString(),
    "MIME-Version": "1.0",
    "Content-Type": m.type ?? "text/plain; charset=utf-8",
    ...m.headers,
  };
  const mime = `${Object.entries(head).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\n\r\n${m.body ?? "It is broken again."}\r\n`;
  await storeInbound(Buffer.from(mime), `p439-${n}`);
  await processInboundEmails();
  return db.emailMessage.findUniqueOrThrow({ where: { messageId } });
}
const tag = async (r: { kind: "INCIDENT" | "SERVICE_REQUEST"; number: number; subject: string }) => `Re: [${formatRef(r, await getSetting("requests"))}] ${r.subject}`;
const madeFrom = (id: string) => db.request.findMany({ where: { followUpOfId: id }, include: { attachments: true, status: true }, orderBy: { number: "asc" } });

describe("the reopen window setting", () => {
  it("reads a window saved in days as hours, and never loses the other settings", async () => {
    const row = await db.setting.findUniqueOrThrow({ where: { key: "requests" } });
    const { reopenWithinHours: _hours, ...rest } = row.value as Record<string, unknown>;
    void _hours;
    await db.setting.update({ where: { key: "requests" }, data: { value: { ...rest, reopenWithinDays: 10, incidentPrefix: "INC-" } as object } });
    expect(await getSetting("requests")).toMatchObject({ reopenWithinHours: 240, reopenMode: "WITHIN_DAYS" });
    expect(upgraded("requests", { reopenWithinDays: 2, reopenWithinHours: 5 })).toEqual({ reopenWithinHours: 5 });
    expect(upgraded("requests", {})).toEqual({});
    await set();
  });

  it("starts at 24 hours on a new desk", async () => {
    await db.setting.delete({ where: { key: "requests" } });
    expect((await getSetting("requests")).reopenWithinHours).toBe(24);
    await set();
  });
});

describe("a reply by email", () => {
  it("just inside the window reopens the same request, keeps its history and tells the technician", async () => {
    const r = await done("inside", 23.9);
    const mail = await arrives({ from: `asha${MARK}`, subject: await tag(r), body: "Still not working." });
    expect(mail).toMatchObject({ status: "PROCESSED", entityId: r.id });
    const after = await load(r.id);
    expect(after).toMatchObject({ number: r.number, closedAt: null, technicianId: tech.id });
    expect(after.status.statusType).toBe("IN_PROGRESS");
    expect(after.comments.at(-1)).toMatchObject({ kind: "REQUESTER_MESSAGE", body: "Still not working." });
    expect(await madeFrom(r.id)).toHaveLength(0);
    expect(await db.notification.count({ where: { userId: tech.id!, title: { contains: P } } })).toBeGreaterThan(0);
  });

  it("just outside it raises a new request linked to the closed one, with the reply and its files", async () => {
    const category = await db.category.findFirstOrThrow({ where: { isActive: true } });
    const r = await done("outside", 24.1, "closed", { categoryId: category.id, emailsToNotify: [`ravi${MARK}`] });
    const boundary = "p439b";
    const mail = await arrives({
      from: `asha${MARK}`,
      subject: await tag(r),
      type: `multipart/mixed; boundary=${boundary}`,
      body: `--${boundary}\r\nContent-Type: text/plain\r\n\r\nIt came back today.\r\n\r\nOn Mon, 1 Jan 2027 at 10:00, Desk wrote:\r\n> closed\r\n--${boundary}\r\nContent-Type: text/plain; name=log.txt\r\nContent-Disposition: attachment; filename=log.txt\r\n\r\nerror 42\r\n--${boundary}--`,
    });
    const [made, ...more] = await madeFrom(r.id);
    expect(more).toHaveLength(0);
    expect(mail).toMatchObject({ status: "PROCESSED", entityId: made.id });
    expect(made).toMatchObject({ subject: r.subject, description: "It came back today.", requesterId: asha.id, categoryId: category.id, technicianId: tech.id, emailsToNotify: [`ravi${MARK}`] });
    expect(made.number).toBeGreaterThan(r.number);
    expect(made.attachments.map((a) => a.fileName)).toEqual(["log.txt"]);
    const old = await load(r.id);
    expect(old.status.systemKey).toBe("closed");
    expect(old.comments).toHaveLength(0);
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "request.follow_up_raised" } })).toBe(1);
  });

  it("follows the setting: 48 hours reopens what 24 would not", async () => {
    await set({ reopenWithinHours: 48 });
    const r = await done("two days", 30);
    await arrives({ from: `asha${MARK}`, subject: await tag(r) });
    expect((await load(r.id)).status.statusType).toBe("IN_PROGRESS");
    await set();
  });

  it("several late replies in a row make one new request", async () => {
    const r = await done("many", 100);
    for (const body of ["One.", "Two.", "Three."]) await arrives({ from: `asha${MARK}`, subject: await tag(r), body });
    const [made, ...more] = await madeFrom(r.id);
    expect(more).toHaveLength(0);
    const full = await load(made.id);
    expect(full.description).toBe("One.");
    expect(full.comments.filter((c) => c.kind === "REQUESTER_MESSAGE").map((c) => c.body)).toEqual(["Two.", "Three."]);
  });

  it("two late replies at the same moment make one new request too", async () => {
    const r = await done("together", 100);
    const reply = (body: string) => takeReply({ requestId: r.id, actor: asha, email: `asha${MARK}`, body, files: [], channel: "portal" });
    const results = await Promise.all([reply("Left."), reply("Right.")]);
    expect(await madeFrom(r.id)).toHaveLength(1);
    expect(results.map((x) => x.did).sort()).toEqual(["ADDED", "CREATED"]);
  });

  it("a late reply to a follow-up closed long ago goes on from that one", async () => {
    const r = await done("chain", 100);
    await arrives({ from: `asha${MARK}`, subject: await tag(r), body: "Again." });
    const [second] = await madeFrom(r.id);
    await db.request.update({ where: { id: second.id }, data: { statusId: await statusId("closed"), closedAt: new Date(Date.now() - 50 * HOUR) } });
    await arrives({ from: `asha${MARK}`, subject: await tag(r), body: "And again." });
    expect(await madeFrom(r.id)).toHaveLength(1);
    expect(await madeFrom(second.id)).toHaveLength(1);
  });

  it("reopens a request that is resolved and not closed, however late", async () => {
    const r = await done("resolved long ago", 500, "resolved");
    await arrives({ from: `asha${MARK}`, subject: await tag(r) });
    expect((await load(r.id)).status.statusType).toBe("IN_PROGRESS");
  });

  it("stays on a cancelled request, which stays cancelled", async () => {
    const r = await done("cancelled", 1, "canceled");
    await arrives({ from: `asha${MARK}`, subject: await tag(r), body: "Never mind." });
    const after = await load(r.id);
    expect(after.status.systemKey).toBe("canceled");
    expect(after.comments.at(-1)?.body).toBe("Never mind.");
    expect(await madeFrom(r.id)).toHaveLength(0);
  });

  it("from someone copied on it counts as the requester's, and the new request stays the requester's", async () => {
    const near = await done("copied near", 2, "closed", { emailsToNotify: [`ravi${MARK}`] });
    await arrives({ from: `ravi${MARK}`, subject: await tag(near) });
    expect((await load(near.id)).status.statusType).toBe("IN_PROGRESS");
    const far = await done("copied far", 100, "closed", { emailsToNotify: [`ravi${MARK}`] });
    await arrives({ from: `ravi${MARK}`, subject: await tag(far) });
    expect((await madeFrom(far.id))[0]).toMatchObject({ requesterId: asha.id, emailsToNotify: [`ravi${MARK}`] });
  });

  it("from a stranger who writes a request's number is a request of their own, with no link", async () => {
    const r = await done("stranger", 100);
    const mail = await arrives({ from: `nobody${MARK}`, subject: await tag(r), body: "Let me in." });
    expect(mail.entityId).not.toBe(r.id);
    expect(await madeFrom(r.id)).toHaveLength(0);
    expect(await db.request.findUniqueOrThrow({ where: { id: mail.entityId! } })).toMatchObject({ followUpOfId: null });
  });

  it("by a technician who raised the request reopens it as anyone's would", async () => {
    const r = await done("own desk", 2, "closed", { requesterId: tech.id!, technicianId: null });
    await arrives({ from: `tech${MARK}`, subject: await tag(r) });
    expect((await load(r.id)).status.statusType).toBe("IN_PROGRESS");
  });

  it("stays on the closed request when email may not raise requests", async () => {
    await set({ createFromEmail: false });
    const r = await done("not by email", 100);
    await arrives({ from: `asha${MARK}`, subject: await tag(r), body: "Kept." });
    expect(await madeFrom(r.id)).toHaveLength(0);
    expect((await load(r.id)).comments.at(-1)?.body).toBe("Kept.");
    await set();
  });
});

describe("a merged request", () => {
  it("sends its requester's replies to the one it was merged into", async () => {
    const [parent, child] = [await raise("merge into"), await raise("merge from")];
    await mergeRequests(parent.id, [child.id], tech);
    await arrives({ from: `asha${MARK}`, subject: await tag(child), body: "On the merged one." });
    expect((await load(parent.id)).comments.at(-1)).toMatchObject({ kind: "REQUESTER_MESSAGE", body: "On the merged one." });
    expect((await load(child.id)).status.systemKey).toBe("closed");
  });

  it("never shows another person's reply to that request's requester", async () => {
    const [parent, child] = [await raise("theirs"), await raise("ravi's", { requesterId: ravi.id })];
    await mergeRequests(parent.id, [child.id], tech);
    await arrives({ from: `ravi${MARK}`, subject: await tag(child), body: "Private to Ravi." });
    expect((await load(child.id)).comments.at(-1)).toMatchObject({ kind: "REQUESTER_MESSAGE", body: "Private to Ravi." });
    const notes = (await load(parent.id)).comments;
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ kind: "NOTE", isPublic: false });
    expect(notes[0].body).toContain("Private to Ravi.");
    // Once the other request is closed too, his reply is a new request of his own.
    await updateRequest(parent.id, { statusId: await statusId("closed"), resolution: "Done." }, tech, { freeMove: true, acknowledged: true });
    await arrives({ from: `ravi${MARK}`, subject: await tag(child), body: "Later." });
    expect((await madeFrom(child.id))[0]).toMatchObject({ requesterId: ravi.id });
    expect((await load(parent.id)).status.systemKey).toBe("closed");
  });

  it("does not run in circles", async () => {
    const [a, b] = [await done("circle a", 100), await done("circle b", 100)];
    await db.request.update({ where: { id: a.id }, data: { mergedIntoId: b.id } });
    await db.request.update({ where: { id: b.id }, data: { mergedIntoId: a.id } });
    expect((await replyTarget(a.id, `asha${MARK}`))?.target.id).toBe(b.id);
  });
});

describe("automatic answers and bounces", () => {
  const automatic: [string, Partial<Mime>][] = [
    ["an absence note", { headers: { "Auto-Submitted": "auto-replied" } }],
    ["an absence note that says so only in its subject", { subject: "Automatic reply: " }],
    ["an absence note with no return address", { headers: { "Return-Path": "<>" } }],
    ["a delivery report", { type: 'multipart/report; report-type=delivery-status; boundary="r"', body: "--r\r\nContent-Type: text/plain\r\n\r\nYour message could not be delivered.\r\n--r\r\nContent-Type: message/delivery-status\r\n\r\nStatus: 5.1.1\r\n--r--" }],
    ["a bounce by its subject", { subject: "Undeliverable: " }],
    ["bulk mail", { headers: { Precedence: "auto_reply" } }],
  ];
  it.each(automatic)("%s changes nothing", async (_, over) => {
    for (const hours of [1, 100]) {
      const r = await done(`auto ${hours}`, hours);
      const before = await db.request.count();
      const subject = over.subject ? `${over.subject}${(await tag(r)).replace(/^Re: /, "")}` : await tag(r);
      const sent = await db.emailMessage.count({ where: { direction: "OUTBOUND" } });
      const mail = await arrives({ from: `asha${MARK}`, ...over, subject });
      expect(mail.status).toBe("IGNORED");
      expect(await db.request.count()).toBe(before);
      expect(await db.emailMessage.count({ where: { direction: "OUTBOUND" } })).toBe(sent);
      const after = await load(r.id);
      expect(after.status.systemKey).toBe("closed");
      expect(after.comments).toHaveLength(0);
    }
  });

  it("another system's answer is kept as a message, and neither reopens nor raises a request", async () => {
    for (const hours of [1, 100]) {
      const r = await done(`program ${hours}`, hours);
      await arrives({ from: `asha${MARK}`, subject: await tag(r), body: "Our own ticket is 77.", headers: { "X-Auto-Response-Suppress": "All" } });
      const after = await load(r.id);
      expect(after.status.systemKey).toBe("closed");
      expect(after.comments.at(-1)?.body).toBe("Our own ticket is 77.");
      expect(await madeFrom(r.id)).toHaveLength(0);
    }
  });

  it("a person writing about bounces or absences still raises a request", async () => {
    const mail = await arrives({ from: `asha${MARK}`, subject: `Undeliverable mail when I write to a client ${P}` });
    expect(mail.status).toBe("PROCESSED");
  });
});

describe("a reply on the portal", () => {
  it("follows the same window, and a late one carries its files to the new request", async () => {
    const near = await done("portal near", 2);
    expect(await takeReply({ requestId: near.id, actor: asha, email: `asha${MARK}`, body: "Broken.", files: [], channel: "portal" })).toMatchObject({ requestId: near.id, did: "REOPENED" });
    const far = await done("portal far", 30);
    const file = await saveBuffer("photo.txt", "text/plain", Buffer.from("x"), { scan: false });
    const reply = await takeReply({ requestId: far.id, actor: asha, email: `asha${MARK}`, body: "Broken **again**.", bodyHtml: "<p>Broken **again**.</p>", files: [file], channel: "portal" });
    expect(reply.did).toBe("CREATED");
    const made = await load(reply.requestId);
    expect(made).toMatchObject({ followUpOfId: far.id, createdById: asha.id });
    expect(made.attachments).toHaveLength(1);
    expect((await load(far.id)).status.systemKey).toBe("closed");
  });
});

describe("the mails to the customer", () => {
  const RULES = ["created", "status", "in_progress", "on_hold", "resolved", "closed", "cancelled", "assigned", "updated", "reopened", "followup", "reply_receipt", "reopened_from_cancel"].map((k) => `request.${k}.requester`);
  let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
  const on = (...events: string[]) => Promise.all(RULES.map((event) => db.notificationTemplate.updateMany({ where: { event }, data: { enabled: events.includes(event) } })));
  /** What a person was sent about a request since `from`, by rule. */
  const sentTo = async (who: string, requestId: string, from: Date) =>
    db.emailMessage.findMany({ where: { direction: "OUTBOUND", entityId: requestId, notificationEvent: { not: "survey.requester" }, toAddresses: { has: `${who}${MARK}` }, createdAt: { gte: from } }, orderBy: { createdAt: "asc" } });
  const rulesOf = (mails: { notificationEvent: string | null }[]) => mails.map((m) => m.notificationEvent);
  const move = async (id: string, key: string, over: object = {}, actor = tech) => updateRequest(id, { statusId: await statusId(key), ...(["resolved", "closed"].includes(key) ? { resolution: "Replaced the cable." } : {}), ...over }, actor, { freeMove: true, acknowledged: true });

  beforeAll(async () => {
    saved = await db.notificationTemplate.findMany({ where: { event: { in: RULES } } });
    for (const event of RULES) {
      const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
      await db.notificationTemplate.upsert({ where: { event }, update: {}, create: { event, subject: def.subject, body: def.body, enabled: def.defaultEnabled !== false } });
    }
  });
  afterAll(async () => {
    await db.notificationTemplate.deleteMany({ where: { event: { in: RULES } } });
    for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  });

  it("start switched off for the new ones, on a desk that was seeded", async () => {
    for (const event of ["request.in_progress.requester", "request.on_hold.requester", "request.reopened.requester", "request.followup.requester", "request.assigned.requester"]) {
      expect(saved.find((r) => r.event === event)?.enabled ?? NOTIFICATION_EVENTS.find((e) => e.event === event)!.defaultEnabled, event).toBe(false);
    }
  });

  it("each go once, at their own moment, with the number in the subject and a way back in the thread", async () => {
    await on(...RULES);
    const t0 = new Date();
    const r = await raise("every mail", { technicianId: null });
    const steps: [string, () => Promise<unknown>][] = [
      ["request.created.requester", async () => null],
      ["request.assigned.requester", () => updateRequest(r.id, { technicianId: tech.id! }, tech)],
      ["request.in_progress.requester", () => move(r.id, "in_progress")],
      ["request.on_hold.requester", () => move(r.id, "on_hold")],
      ["request.status.requester", () => move(r.id, "open")],
      ["request.updated.requester", () => updateRequest(r.id, { subject: `${P}every mail, renamed` }, tech)],
      ["request.resolved.requester", () => move(r.id, "resolved")],
      ["request.closed.requester", () => move(r.id, "closed")],
      ["request.reopened.requester", () => move(r.id, "open")],
      ["request.cancelled.requester", () => move(r.id, "canceled")],
      ["request.reopened_from_cancel.requester", () => move(r.id, "open")],
    ];
    let from = t0;
    for (const [event, act] of steps) {
      await act();
      const mails = await sentTo("asha", r.id, from);
      expect(rulesOf(mails), event).toEqual([event]);
      const [mail] = mails;
      expect(mail.subject).toContain(`[${formatRef(r, await getSetting("requests"))}]`);
      expect(mail.references).toContain(`request.${r.id}@`);
      expect(mail.headers).toEqual({ "auto-submitted": "auto-generated" });
      for (const part of [mail.textBody!, mail.htmlBody!]) {
        expect(part, event).not.toMatch(/\{\{|undefined|null/);
        expect(part, event).toContain(`/portal/requests/${r.number}`);
      }
      from = new Date(mail.createdAt.getTime() + 1);
    }
  });

  it("are one, not three, when a save assigns, starts and changes a request at once", async () => {
    await on(...RULES);
    const r = await raise("one save", { technicianId: null });
    const from = new Date();
    await move(r.id, "in_progress", { technicianId: tech.id!, subject: `${P}one save, renamed` });
    const mails = await sentTo("asha", r.id, from);
    expect(rulesOf(mails)).toEqual(["request.in_progress.requester"]);
    // And that one names the technician.
    expect(mails[0].textBody).toContain("Handled by: P439 tech");
    // With the status mail off, the assignment is still told, once.
    await on("request.assigned.requester", "request.updated.requester");
    const other = await raise("one save b", { technicianId: null });
    const later = new Date();
    await move(other.id, "in_progress", { technicianId: tech.id! });
    expect(rulesOf(await sentTo("asha", other.id, later))).toEqual(["request.assigned.requester"]);
  });

  it("say who has it when a new request is assigned at once, and where a merged one went on", async () => {
    await on(...RULES);
    const r = await raise("assigned at once", { technicianId: tech.id! });
    const mails = await sentTo("asha", r.id, new Date(0));
    expect(rulesOf(mails)).toEqual(["request.created.requester"]);
    expect(mails[0].textBody).toContain("Handled by: P439 tech");

    // The desk's own choice of technician (Setup > Auto assign) counts as "at once" too.
    const auto = await getSetting("autoAssign");
    const group = await db.technicianGroup.create({ data: { name: `${P}Auto`, members: { create: { userId: tech.id! } } } });
    try {
      await saveSetting("autoAssign", { ...auto, enabled: true, onCreate: true, appliesTo: "BOTH", excludeTechnicianIds: [], excludeCriteria: { match: "all", conditions: [] } });
      const chosen = await createRequest({ kind: "INCIDENT", subject: `${P}auto assigned`, requesterId: asha.id!, groupId: group.id, description: "x" }, asha);
      expect(chosen.technicianId).toBe(tech.id);
      const told = await sentTo("asha", chosen.id, new Date(0));
      expect(rulesOf(told)).toEqual(["request.created.requester"]);
      expect(told[0].textBody).toContain("Handled by: P439 tech");
    } finally {
      await saveSetting("autoAssign", auto);
      await db.request.updateMany({ where: { groupId: group.id }, data: { groupId: null } });
      await db.technicianGroup.delete({ where: { id: group.id } });
    }

    const mine = await raise("merge target");
    const { incidentPrefix } = await getSetting("requests");
    for (const [parent, says] of [[mine, `with your request ${incidentPrefix}${mine.number} about`], [await raise("merge other", { requesterId: ravi.id! }), "with another request about"]] as const) {
      const child = await raise("merge child");
      const from = new Date();
      await mergeRequests(parent.id, [child.id], tech);
      const [closed, ...more] = await sentTo("asha", child.id, from);
      expect(more).toHaveLength(0);
      expect(closed.notificationEvent).toBe("request.closed.requester");
      expect(closed.textBody).toContain(says);
      if (parent !== mine) expect(`${closed.textBody}${closed.htmlBody}`).not.toContain(`${incidentPrefix}${parent.number}`);
    }
  });

  it("send nothing for a status whose own rule is off, not the general one instead", async () => {
    await on("request.status.requester");
    const r = await raise("own rule off");
    const from = new Date();
    await move(r.id, "in_progress");
    await move(r.id, "on_hold");
    expect(await sentTo("asha", r.id, from)).toHaveLength(0);
    await move(r.id, "open");
    expect(rulesOf(await sentTo("asha", r.id, from))).toEqual(["request.status.requester"]);
  });

  it("answer a reply with one mail: reopened, or the new number", async () => {
    await on(...RULES);
    const near = await done("mail near", 2);
    let from = new Date();
    await arrives({ from: `asha${MARK}`, subject: await tag(near) });
    expect(rulesOf(await sentTo("asha", near.id, from))).toEqual(["request.reopened.requester"]);

    // Without the "reopened" mail the reply is still answered.
    await on("request.reply_receipt.requester");
    const quiet = await done("mail near b", 2);
    from = new Date();
    await arrives({ from: `asha${MARK}`, subject: await tag(quiet) });
    expect(rulesOf(await sentTo("asha", quiet.id, from))).toEqual(["request.reply_receipt.requester"]);
    await on(...RULES);

    const far = await done("mail far", 100, "closed", { emailsToNotify: [`ravi${MARK}`] });
    from = new Date();
    await arrives({ from: `ravi${MARK}`, subject: await tag(far) });
    const [made] = await madeFrom(far.id);
    expect(await sentTo("asha", far.id, from)).toHaveLength(0);
    const own = await sentTo("asha", made.id, from);
    expect(rulesOf(own)).toEqual(["request.followup.requester"]);
    const { incidentPrefix } = await getSetting("requests");
    expect(own[0].textBody).toContain(`${incidentPrefix}${far.number} is closed`);
    expect(own[0].subject).toContain(`[${incidentPrefix}${made.number}]`);
    // Whoever wrote hears too, by name, and without a button they could not use.
    // One mail each, although the writer is among those kept informed of the new request.
    expect(own[0].textBody).toContain("logged a reply from P439 ravi as a new request");
    const theirs = await sentTo("ravi", made.id, from);
    expect(rulesOf(theirs)).toEqual(["request.followup.requester"]);
    expect(theirs[0].textBody).toContain("logged your reply as a new request");
    expect(theirs[0].textBody).toContain("Hello P439 ravi,");
    expect(theirs[0].textBody).not.toContain("/portal/");

    // Its own mail off: the usual one still gives the number.
    await on("request.created.requester");
    const again = await done("mail far b", 100);
    from = new Date();
    await arrives({ from: `asha${MARK}`, subject: await tag(again) });
    expect(rulesOf(await sentTo("asha", (await madeFrom(again.id))[0].id, from))).toEqual(["request.created.requester"]);
  });

  it("carry no note, reason or internal status name, and no button for someone who cannot sign in", async () => {
    await on(...RULES);
    const status = await db.status.create({ data: { name: `${P}Blamed on supplier Z`, statusType: "IN_PROGRESS", stopTimer: true, color: "#d97706" } });
    try {
      await arrives({ from: `new.person${MARK}`, subject: `${P}first mail` });
      const r = await db.request.findFirstOrThrow({ where: { subject: `${P}first mail` } });
      await addComment(r.id, { kind: "NOTE", isPublic: false, body: "SECRET note about the customer." }, tech);
      await updateRequest(r.id, { statusId: status.id }, tech, { freeMove: true, reason: "SECRET reason" });
      const mails = await sentTo("new.person", r.id, new Date(0));
      expect(rulesOf(mails)).toEqual(["request.created.requester", "request.on_hold.requester"]);
      for (const m of mails) {
        const all = `${m.subject} ${m.textBody} ${m.htmlBody}`;
        expect(all).not.toMatch(/SECRET|supplier Z|\/portal\//);
        expect(all).not.toContain("Priority");
      }
      expect(mails[1].textBody).toContain("Status: Waiting");
    } finally {
      await db.request.updateMany({ where: { statusId: status.id }, data: { statusId: await statusId("open") } });
      await db.status.delete({ where: { id: status.id } });
    }
  });

  it("wait behind the junk filter, and nothing old goes out when it is lifted", async () => {
    await on(...RULES);
    const kept = await getSetting("notifications");
    const all = () => db.emailMessage.count({ where: { direction: "OUTBOUND", OR: [{ toAddresses: { has: `asha${MARK}` } }, { toAddresses: { has: `tech${MARK}` } }] } });
    try {
      await saveSetting("notifications", { junkCriteria: { match: "all", conditions: [{ field: "requesterEmail", operator: "contains", value: "@" }] } });
      const before = await all();
      const r = await raise("silent", { technicianId: null });
      await move(r.id, "in_progress", { technicianId: tech.id! });
      await addComment(r.id, { kind: "REPLY", body: "Hello.", isPublic: true }, tech);
      for (const key of ["on_hold", "resolved", "closed"]) await move(r.id, key);
      await arrives({ from: `asha${MARK}`, subject: await tag(r) });
      expect((await load(r.id)).status.statusType).not.toBe("COMPLETED");
      const late = await done("silent late", 100);
      await arrives({ from: `asha${MARK}`, subject: await tag(late) });
      expect(await madeFrom(late.id)).toHaveLength(1);
      expect(await all()).toBe(before);

      await saveSetting("notifications", kept);
      expect(await all()).toBe(before);
      const from = new Date();
      await move(r.id, "on_hold");
      expect(rulesOf(await sentTo("asha", r.id, from))).toEqual(["request.on_hold.requester"]);
      expect(await sentTo("asha", r.id, new Date(0))).toHaveLength(1);
    } finally {
      await saveSetting("notifications", kept);
    }
  });

  it("say what the settings do, not what they used to", async () => {
    await on("request.closed.requester");
    await set({ reopenWithinHours: 48 });
    const r = await raise("window words");
    const from = new Date();
    await move(r.id, "closed");
    expect((await sentTo("asha", r.id, from))[0].textBody).toContain("within 2 days of closing");
    await set();
  });

  it("follow the new standard text where the old one was never edited, and an edited text as it is", async () => {
    const event = "request.closed.requester";
    const [old] = PREVIOUS_TEXTS[event];
    await on(event);
    const send = async (subject: string) => {
      const r = await raise(subject);
      const from = new Date();
      await move(r.id, "closed");
      return (await sentTo("asha", r.id, from))[0].textBody!;
    };
    await db.notificationTemplate.update({ where: { event }, data: old });
    expect(await send("old text")).toMatch(/^Your request is closed\n/);
    await db.notificationTemplate.update({ where: { event }, data: { ...old, body: "# Bye\r\n\r\nAll done, {{requester.name}}." } });
    expect(await send("edited text")).toBe("Bye\n\nAll done, P439 asha.");
  });
});
