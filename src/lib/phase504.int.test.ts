// Phase 504: four faults a full self-test found: an approval could be handed to a person of another
// company; a request in no group was gone for the group once one of them had it; a file an email
// lost was told to nobody.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { addDelegation, mayCover, NOBODY_TO_COVER } from "@/lib/delegation";
import { storeInbound } from "@/lib/mail/inbound";
import { delegateApproval } from "@/lib/requests/approval-delegation";
import { processInboundEmails } from "@/lib/requests/inbound";
import { oneRequestWhere } from "@/lib/requests/scope";
import { createRequest } from "@/lib/requests/service";
import { submitForApproval } from "@/lib/requests/service-extras";
import { getSetting, saveSetting } from "@/lib/settings";
import { removeFiles, type StoredFile } from "@/lib/storage";

const NAME = "INTP504 ";
const DOMAIN = "p504.int.test";
const at = (key: string, host = DOMAIN) => `${key}@${host}`;
type Who = "approver" | "colleague" | "bySite" | "byMail" | "stranger" | "loose" | "looseSame" | "looseOther" | "tech" | "giver" | "taker" | "outsider";
const id = {} as Record<Who, string>;
const stored: StoredFile[] = [];
const RECEIPT = "request.reply_receipt.requester";
let receipt: { enabled: boolean } | null;
let before: { delegation: Awaited<ReturnType<typeof getSetting<"delegation">>>; requests: Awaited<ReturnType<typeof getSetting<"requests">>> };

async function cleanup() {
  const people = (await db.user.findMany({ where: { email: { contains: DOMAIN } }, select: { id: true } })).map((u) => u.id);
  const requests = (await db.request.findMany({ where: { OR: [{ subject: { startsWith: NAME } }, { requesterId: { in: people } }] }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: requests } }, { actorId: { in: people } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: requests } }, { messageId: { contains: DOMAIN } }] } });
  await db.notification.deleteMany({ where: { userId: { in: people } } });
  await db.request.deleteMany({ where: { id: { in: requests } } });
  await db.user.deleteMany({ where: { id: { in: people } } });
  await db.site.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.customer.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: NAME } } });
  await db.role.deleteMany({ where: { name: { startsWith: NAME } } });
}

beforeAll(async () => {
  await cleanup();
  before = { delegation: await getSetting("delegation"), requests: await getSetting("requests") };
  await saveSetting("delegation", { ...before.delegation, enabled: true, adHoc: true, requesters: true, technicians: true });
  await saveSetting("requests", { ...before.requests, createFromEmail: true });
  // The mail back to a reply is off until an administrator switches it on.
  receipt = await db.notificationTemplate.findUnique({ where: { event: RECEIPT }, select: { enabled: true } });
  await db.notificationTemplate.upsert({ where: { event: RECEIPT }, update: { enabled: true }, create: { event: RECEIPT, enabled: true, subject: "Reply to {{request.ref}}", body: "We have it." } });
  const own = await db.customer.create({ data: { name: `${NAME}Own`, domains: { create: { domain: `own.${DOMAIN}` } } } });
  const other = await db.customer.create({ data: { name: `${NAME}Other` } });
  const site = await db.site.create({ data: { name: `${NAME}Site`, customerId: own.id } });
  const role = await db.role.create({ data: { name: `${NAME}Technician`, permissions: { create: ["view", "edit", "assign", "delete"].map((action) => ({ module: "requests", action, scope: "GROUP" as const })) } } });
  const person = async (key: Who, email: string, data: object = {}) => {
    id[key] = (await db.user.create({ data: { email, name: `P504 ${key}`, userType: "REQUESTER", ...data } })).id;
  };
  await person("approver", at("approver"), { customerId: own.id });
  await person("colleague", at("colleague"), { customerId: own.id });
  await person("bySite", at("site"), { siteId: site.id });
  await person("byMail", at("mail", `own.${DOMAIN}`));
  await person("stranger", at("stranger"), { customerId: other.id });
  await person("loose", at("loose", `loose.${DOMAIN}`));
  await person("looseSame", at("same", `loose.${DOMAIN}`));
  await person("looseOther", at("other", `else.${DOMAIN}`));
  const group = await db.technicianGroup.create({ data: { name: `${NAME}Group` } });
  const technician = { userType: "TECHNICIAN", roles: { create: { roleId: role.id } } };
  await person("tech", at("tech"), technician);
  for (const key of ["giver", "taker"] as const) await person(key, at(key), { ...technician, technicianGroups: { create: { groupId: group.id } } });
  await person("outsider", at("outsider"), technician);
});
afterAll(async () => {
  await saveSetting("delegation", before.delegation);
  await saveSetting("requests", before.requests);
  if (receipt) await db.notificationTemplate.update({ where: { event: RECEIPT }, data: receipt });
  else await db.notificationTemplate.deleteMany({ where: { event: RECEIPT } });
  await removeFiles(stored);
  await cleanup();
  await db.$disconnect();
});

describe("handing an approval on", () => {
  it("goes to the own company or a technician, never to another company", async () => {
    const answers: Record<string, boolean> = {};
    for (const [from, to] of [["approver", "colleague"], ["approver", "bySite"], ["approver", "byMail"], ["bySite", "approver"], ["approver", "tech"], ["loose", "looseSame"], ["approver", "stranger"], ["stranger", "approver"], ["approver", "loose"], ["loose", "approver"], ["loose", "looseOther"], ["tech", "stranger"]] as [Who, Who][])
      answers[`${from} > ${to}`] = await mayCover(db, id[from], id[to]);
    expect(answers).toEqual({
      "approver > colleague": true, "approver > bySite": true, "approver > byMail": true, "bySite > approver": true, "approver > tech": true, "loose > looseSame": true,
      "approver > stranger": false, "stranger > approver": false, "approver > loose": false, "loose > approver": false, "loose > looseOther": false, "tech > stranger": false,
    });
  });

  it("is refused for a period and for one approval, in words that do not say the person exists", async () => {
    const period = { startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000), reason: null };
    await expect(addDelegation(id.approver, { delegateId: id.stranger, ...period })).rejects.toMatchObject({ fieldErrors: { delegateId: [NOBODY_TO_COVER] } });
    expect(await db.approvalDelegation.count({ where: { delegatorId: id.approver } })).toBe(0);

    const me = { id: id.approver, name: "P504 approver", type: "user" as const };
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${NAME}Approval`, requesterId: id.colleague }, me);
    await submitForApproval(r.id, [[id.approver]], me);
    const approval = await db.approval.findFirstOrThrow({ where: { stage: { requestId: r.id } } });
    await expect(delegateApproval(approval.id, id.stranger, me)).rejects.toMatchObject({ fieldErrors: { delegateEmail: [NOBODY_TO_COVER] } });
    expect((await db.approval.findUniqueOrThrow({ where: { id: approval.id } })).delegatedToId).toBeNull();
    expect(await db.emailMessage.count({ where: { toAddresses: { has: at("stranger") } } })).toBe(0);

    expect((await delegateApproval(approval.id, id.colleague, me)).email).toBe(at("colleague"));
    await addDelegation(id.approver, { delegateId: id.colleague, ...period });
  });
});

describe("a request in no group", () => {
  it("stays open to the group when one of them gets it, and to nobody else", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${NAME}Handed on`, requesterId: id.colleague }, { id: id.colleague, name: "P504 colleague", type: "user" });
    await db.request.update({ where: { id: r.id }, data: { groupId: null, technicianId: id.taker } });
    const opens = async (who: Who, action: string) => {
      const where = oneRequestWhere((await loadUserContext(id[who]))!, action, r.id);
      return Boolean(where && (await db.request.findFirst({ where, select: { id: true } })));
    };
    expect([await opens("giver", "view"), await opens("giver", "edit"), await opens("giver", "assign"), await opens("giver", "delete")]).toEqual([true, true, true, false]);
    expect(await opens("taker", "view")).toBe(true);
    // A technician of no group in common, and a request that has a group of its own, are as before.
    expect(await opens("outsider", "view")).toBe(false);
    const elsewhere = await db.technicianGroup.create({ data: { name: `${NAME}Elsewhere` } });
    await db.request.update({ where: { id: r.id }, data: { groupId: elsewhere.id } });
    expect([await opens("giver", "view"), await opens("taker", "view")]).toEqual([false, true]);
  });
});

describe("a file an email lost", () => {
  const mail = (key: string, files: { name: string; data: Buffer }[], reply?: string) => {
    const b = `p504-${key}`;
    const parts = files.flatMap((f) => [`--${b}`, "Content-Type: application/octet-stream", `Content-Disposition: attachment; filename="${f.name}"`, "Content-Transfer-Encoding: base64", "", f.data.toString("base64").replace(/.{76}/g, "$&\r\n")]);
    const head = [`From: Colleague <${at("colleague")}>`, "To: desk@servicedesk.test", `Subject: ${NAME}${key}`, `Message-ID: <${key}@${DOMAIN}>`, ...(reply ? [`In-Reply-To: ${reply}`, `References: ${reply}`] : []), "Date: Sun, 27 Dec 2026 02:00:00 +0000", "MIME-Version: 1.0", `Content-Type: multipart/mixed; boundary="${b}"`];
    return Buffer.from([...head, "", `--${b}`, "Content-Type: text/plain", "", `Please see the files of ${key}.`, ...parts, `--${b}--`, ""].join("\r\n"));
  };
  const take = async (key: string, files: { name: string; data: Buffer }[], reply?: string) => {
    expect(await storeInbound(mail(key, files, reply), key)).toBe(true);
    await processInboundEmails(500);
    const row = await db.emailMessage.findUniqueOrThrow({ where: { messageId: `<${key}@${DOMAIN}>` } });
    stored.push(...((row.headers as { attachments?: StoredFile[] }).attachments ?? []));
    expect([row.status, row.entityType]).toEqual(["PROCESSED", "Request"]);
    return row.entityId!;
  };
  const notes = async (requestId: string) => (await db.requestComment.findMany({ where: { requestId, kind: "NOTE", isPublic: false }, select: { body: true } })).map((c) => c.body);
  const told = (requestId: string, event: string) => db.emailMessage.findMany({ where: { direction: "OUTBOUND", entityId: requestId, notificationEvent: event }, orderBy: { createdAt: "asc" } });

  it("is told to the technician on the request and to the sender in the first mail back", async () => {
    const requestId = await take("lost", [{ name: "notes.txt", data: Buffer.from("fine") }, { name: "setup.exe", data: Buffer.from("MZ") }, { name: "photos.zip", data: Buffer.alloc(10 * 1024 * 1024 + 1) }]);
    expect(await notes(requestId)).toEqual(["Files in the email were not kept:\n- setup.exe: this type of file is not allowed\n- photos.zip: larger than 10 MB"]);
    const [first, ...more] = await told(requestId, "request.created.requester");
    expect(more).toEqual([]);
    expect(first.toAddresses).toEqual([at("colleague")]);
    const line = "We could not take these files from your email: setup.exe (this type of file is not allowed), photos.zip (larger than 10 MB). Please send them in another form, or ask us how.";
    expect(first.textBody).toContain(line);
    expect(first.htmlBody).toContain(line);
    // The internal note is for the technicians alone.
    expect(await db.requestComment.count({ where: { requestId, isPublic: true } })).toBe(0);
  });

  it("is told on a reply too, once an hour, where replies are answered", async () => {
    const requestId = await take("plain", [{ name: "notes.txt", data: Buffer.from("fine") }]);
    expect(await notes(requestId)).toEqual([]);
    expect((await told(requestId, "request.created.requester"))[0].textBody).not.toContain("We could not take");
    const thread = `<${"plain"}@${DOMAIN}>`;
    expect(await take("reply1", [], thread)).toBe(requestId);
    expect(await take("reply2", [{ name: "run.bat", data: Buffer.from("x") }], thread)).toBe(requestId);
    expect(await take("reply3", [{ name: "again.bat", data: Buffer.from("x") }], thread)).toBe(requestId);
    const receipts = (await told(requestId, RECEIPT)).map((m) => /We could not take[^.]*\.bat/.exec(m.textBody ?? "")?.[0] ?? "plain");
    expect(receipts).toEqual(["plain", "We could not take this file from your email: run.bat"]);
    expect(await notes(requestId)).toEqual(["A file in the email was not kept:\n- run.bat: this type of file is not allowed", "A file in the email was not kept:\n- again.bat: this type of file is not allowed"]);
  });
});