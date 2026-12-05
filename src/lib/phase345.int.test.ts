// Phase 345: live chat. A requester starts a chat while a representative is online; only the
// chat's requester and the representatives who may see it read it; one representative picks it
// up; the pages poll for messages after a sequence number; the agent raises it as a request or
// adds it to one of the requester's own.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import type { CurrentUser } from "@/lib/auth/session";
import { acceptChat, chatToExistingRequest, chatToRequest, chatUpdate, endChat, postChatMessage, startChat } from "@/lib/chat/service";
import { db } from "@/lib/db";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";

const MARK = "@p345.int.test";
const P = "INTP345 ";
let saved: SettingValue<"chat">;
const u: Record<string, CurrentUser> = {};
let network = "";
let desktop = "";

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((x) => x.id);
  const rids = (await db.request.findMany({ where: { requesterId: { in: uids } }, select: { id: true } })).map((r) => r.id);
  await db.chatSession.deleteMany({ where: { requesterId: { in: uids } } });
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const online = (id: string, seenMsAgo = 0) => db.user.update({ where: { id }, data: { chatOnline: true, chatSeenAt: new Date(Date.now() - seenMsAgo) } });
const chatSettings = (over: Partial<SettingValue<"chat">> = {}) =>
  saveSetting("chat", { enabled: true, placement: "docked", representativeIds: [u.rep.id, u.rep2.id, u.desk.id], groupIds: [], ...over });

beforeAll(async () => {
  saved = await getSetting("chat");
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const tech = (key: string) => db.user.create({ data: { email: `${key}${MARK}`, name: `P345 ${key}`, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const [rep, rep2, desk, plain] = await Promise.all([tech("rep"), tech("rep2"), tech("desk"), tech("plain")]);
  const [alice, bob] = await Promise.all(["alice", "bob"].map((k) => db.user.create({ data: { email: `${k}${MARK}`, name: `P345 ${k}`, userType: "REQUESTER" } })));
  network = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: rep.id }, { userId: rep2.id }] } } })).id;
  desktop = (await db.technicianGroup.create({ data: { name: `${P}Desktop`, members: { create: { userId: desk.id } } } })).id;
  for (const [k, row] of Object.entries({ rep, rep2, desk, plain, alice, bob })) u[k] = (await loadUserContext(row.id))!;
});

// A test that fails half-way leaves its chat open, and the next start would return it: end them.
afterEach(async () => {
  await db.chatSession.updateMany({ where: { requester: { email: { endsWith: MARK } }, status: { not: "ENDED" } }, data: { status: "ENDED" } });
});

afterAll(async () => {
  await saveSetting("chat", saved);
  await cleanup();
  await db.$disconnect();
});

describe("starting a chat", () => {
  it("is refused while chat is off, while nobody is online, or when the only one online went quiet", async () => {
    await chatSettings({ enabled: false });
    await expect(startChat(u.alice, { topic: `${P}printer` })).rejects.toThrow("switched off");
    await chatSettings();
    await expect(startChat(u.alice, { topic: `${P}printer` })).rejects.toThrow("Nobody is available");
    // Switched to Online, but the page stopped checking in two minutes ago.
    await online(u.rep.id, 120_000);
    await expect(startChat(u.alice, { topic: `${P}printer` })).rejects.toThrow("Nobody is available");
    // A technician online who is not a representative does not count.
    await online(u.plain.id);
    await expect(startChat(u.alice, { topic: `${P}printer` })).rejects.toThrow("Nobody is available");
  });

  it("starts once a representative is online; a second start returns the same chat; a follow-up must be the requester's own request", async () => {
    await chatSettings();
    await online(u.rep.id);
    const bobs = await createRequest({ kind: "INCIDENT", subject: `${P}bob's`, requesterId: u.bob.id }, { id: u.rep.id, name: "rep", type: "user" });
    await expect(startChat(u.alice, { topic: `${P}about bob`, requestNumber: bobs.number })).rejects.toThrow("Choose one of your requests");
    const id = await startChat(u.alice, { topic: `${P}VPN drops` });
    expect(await startChat(u.alice, { topic: `${P}again` })).toBe(id);
    const first = await chatUpdate(u.alice, id, 0);
    expect(first).toMatchObject({ status: "WAITING", messages: [{ body: `${P}VPN drops`, mine: true }] });
    await endChat(u.alice, id);
  });
});

describe("who may read and write", () => {
  it("only the requester and representatives who may see the chat read it; only its agent writes once picked up", async () => {
    await chatSettings({ groupIds: [network, desktop] });
    await online(u.rep.id);
    const id = await startChat(u.alice, { topic: `${P}network down`, groupId: network });
    // Another requester, a technician who is not a representative, a representative of another team.
    await expect(chatUpdate(u.bob, id, 0)).rejects.toThrow("not yours");
    await expect(chatUpdate(u.plain, id, 0)).rejects.toThrow("not yours");
    await expect(chatUpdate(u.desk, id, 0)).rejects.toThrow("not yours");
    await expect(postChatMessage(u.bob, id, "hi")).rejects.toThrow("cannot");
    await expect(acceptChat(u.desk, id)).rejects.toThrow("cannot");
    expect((await chatUpdate(u.rep2, id, 0)).status).toBe("WAITING");

    await acceptChat(u.rep, id);
    await postChatMessage(u.rep, id, "Looking now");
    // A representative who did not pick it up reads but does not write.
    await expect(postChatMessage(u.rep2, id, "me too")).rejects.toThrow("cannot");
    await endChat(u.rep, id);
    await expect(postChatMessage(u.alice, id, "one more")).rejects.toThrow("cannot");
  });

  it("lets exactly one of two representatives pick up a chat they press Accept on together", async () => {
    await chatSettings();
    await online(u.rep.id);
    const id = await startChat(u.alice, { topic: `${P}race` });
    const results = await Promise.allSettled([acceptChat(u.rep, id), acceptChat(u.rep2, id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const chat = await db.chatSession.findUniqueOrThrow({ where: { id } });
    expect(chat.status).toBe("ACTIVE");
    expect([u.rep.id, u.rep2.id]).toContain(chat.agentId);
    await db.chatSession.update({ where: { id }, data: { status: "ENDED" } });
  });

  it("returns only the messages after the sequence number asked for", async () => {
    await chatSettings();
    await online(u.rep.id);
    const id = await startChat(u.alice, { topic: `${P}cursor` });
    // A chat for no team: still not for a technician who is not a representative.
    await expect(chatUpdate(u.plain, id, 0)).rejects.toThrow("not yours");
    await expect(acceptChat(u.plain, id)).rejects.toThrow("cannot");
    await acceptChat(u.rep, id);
    await postChatMessage(u.rep, id, "one");
    const seen = await chatUpdate(u.alice, id, 0);
    await postChatMessage(u.alice, id, "two");
    await postChatMessage(u.rep, id, "three");
    const next = await chatUpdate(u.alice, id, seen.messages.at(-1)!.seq);
    expect(next.messages.map((m) => [m.body, m.mine])).toEqual([
      ["two", true],
      ["three", false],
    ]);
    expect(next.agentName).toBe("P345 rep");
    await endChat(u.alice, id);
  });
});

describe("a chat onto a request", () => {
  it("raises an incident for the requester with the chat as its description, once, by the chat's agent only", async () => {
    await chatSettings();
    await online(u.rep.id);
    const id = await startChat(u.alice, { topic: `${P}laptop will not boot` });
    await acceptChat(u.rep, id);
    await postChatMessage(u.rep, id, "Hold the power button for 30 seconds");
    await expect(chatToRequest(u.rep2, id)).rejects.toThrow("Only the technician");
    const r = await chatToRequest(u.rep, id);
    const req = await db.request.findUniqueOrThrow({ where: { id: r.id }, select: { subject: true, requesterId: true, technicianId: true, description: true, mode: { select: { systemKey: true } } } });
    expect(req).toMatchObject({ subject: `${P}laptop will not boot`, requesterId: u.alice.id, technicianId: u.rep.id, mode: { systemKey: "chat" } });
    expect(req.description).toContain("P345 rep: Hold the power button for 30 seconds");
    expect(req.description).toContain(`P345 alice: ${P}laptop will not boot`);
    expect((await chatUpdate(u.alice, id, 0)).requestNumber).toBe(r.number);
    // Only the usual new-request notifications (the chat itself mails nobody).
    const events = (await db.emailMessage.findMany({ where: { entityId: r.id }, select: { notificationEvent: true } })).map((m) => m.notificationEvent ?? "");
    expect(events.every((e) => /^request\.(created|assigned)\./.test(e))).toBe(true);
    await expect(chatToRequest(u.rep, id)).rejects.toThrow("already on a request");
    await endChat(u.rep, id);
  });

  it("adds the chat to one of the requester's own requests as an internal note, never to someone else's", async () => {
    await chatSettings();
    await online(u.rep.id);
    const actor = { id: u.rep.id, name: "rep", type: "user" as const };
    const [hers, his] = await Promise.all([
      createRequest({ kind: "INCIDENT", subject: `${P}alice old`, requesterId: u.alice.id }, actor),
      createRequest({ kind: "INCIDENT", subject: `${P}bob old`, requesterId: u.bob.id }, actor),
    ]);
    const id = await startChat(u.alice, { topic: `${P}follow up` });
    await acceptChat(u.rep, id);
    await expect(chatToExistingRequest(u.rep, id, his.number)).rejects.toThrow("this requester's requests");
    const mailsBefore = await db.emailMessage.count({ where: { entityId: hers.id } });
    await chatToExistingRequest(u.rep, id, hers.number);
    // The internal note mails nobody: the requester was in the chat.
    expect(await db.emailMessage.count({ where: { entityId: hers.id } })).toBe(mailsBefore);
    const note = await db.requestComment.findFirstOrThrow({ where: { requestId: hers.id, kind: "NOTE" }, orderBy: { createdAt: "desc" } });
    expect(note).toMatchObject({ isPublic: false });
    expect(note.body).toContain(`${P}follow up`);
    expect(await db.requestComment.count({ where: { requestId: his.id, kind: "NOTE" } })).toBe(0);
    await endChat(u.rep, id);
  });
});
