// Phase 347: live chat follow-ups. Files in a chat (sent by its requester or its agent while it is
// open, copied onto the request or note the chat becomes), canned replies for representatives (a
// third kind of reply template), and anonymizing a person: their chats go, with their files, and
// chat copies on requests show their new name.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import type { CurrentUser } from "@/lib/auth/session";
import { acceptChat, chatToExistingRequest, chatToRequest, chatTranscript, chatUpdate, endChat, postChatMessage, startChat } from "@/lib/chat/service";
import { db } from "@/lib/db";
import { anonymizeUser } from "@/lib/privacy/anonymize-data";
import { attachmentOwner } from "@/lib/record-attachments";
import { filledChatReplies } from "@/lib/requests/response-templates";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { readStoredFile, removeFiles } from "@/lib/storage";

const MARK = "@p347.int.test";
const P = "INTP347 ";
let savedChat: SettingValue<"chat">;
let savedPrivacy: SettingValue<"privacy">;
const u: Record<string, CurrentUser> = {};
let network = "";

const file = (name: string, text = `contents of ${name}`, type = "text/plain") => new File([Buffer.from(text)], name, { type });

async function cleanup() {
  const uids = (await db.user.findMany({ where: { OR: [{ email: { endsWith: MARK } }, { name: { startsWith: "P347 " } }, { name: { startsWith: P } }] }, select: { id: true } })).map((x) => x.id);
  const rids = (await db.request.findMany({ where: { requesterId: { in: uids } }, select: { id: true } })).map((r) => r.id);
  const files = await db.attachment.findMany({
    where: { OR: [{ requestId: { in: rids } }, { comment: { requestId: { in: rids } } }, { chatMessage: { session: { requesterId: { in: uids } } } }] },
    select: { storageKey: true, fileName: true, mimeType: true, size: true },
  });
  await removeFiles(files);
  await db.chatSession.deleteMany({ where: { requesterId: { in: uids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { entityId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.responseTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.piiLog.deleteMany({ where: { message: { contains: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

const online = (id: string) => db.user.update({ where: { id }, data: { chatOnline: true, chatSeenAt: new Date() } });
const chatSettings = () => saveSetting("chat", { enabled: true, placement: "docked", representativeIds: [u.rep.id, u.rep2.id, u.desk.id, u.agent.id], groupIds: [] });
const actor = () => ({ id: u.rep.id, name: "rep", type: "user" as const });
const chatFiles = (id: string) => db.attachment.findMany({ where: { chatMessage: { sessionId: id } }, select: { id: true, fileName: true, storageKey: true } });

/** A chat started by `who` and picked up by `agent`. */
async function openChat(who: CurrentUser, topic: string, agent = u.rep) {
  await chatSettings();
  await online(u.rep.id);
  const id = await startChat(who, { topic: `${P}${topic}` });
  await acceptChat(agent, id);
  return id;
}

beforeAll(async () => {
  savedChat = await getSetting("chat");
  savedPrivacy = await getSetting("privacy");
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const tech = (key: string) => db.user.create({ data: { email: `${key}${MARK}`, name: `P347 ${key}`, userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const [rep, rep2, desk, agent, plain] = await Promise.all([tech("rep"), tech("rep2"), tech("desk"), tech("agent"), tech("plain")]);
  const [alice, bob, carol] = await Promise.all(["alice", "bob", "carol"].map((k) => db.user.create({ data: { email: `${k}${MARK}`, name: `P347 ${k}`, userType: "REQUESTER" } })));
  network = (await db.technicianGroup.create({ data: { name: `${P}Network`, members: { create: [{ userId: rep.id }] } } })).id;
  for (const [k, row] of Object.entries({ rep, rep2, desk, agent, plain, alice, bob, carol })) u[k] = (await loadUserContext(row.id))!;
});

afterEach(async () => {
  await db.chatSession.updateMany({ where: { requester: { name: { startsWith: "P347 " } }, status: { not: "ENDED" } }, data: { status: "ENDED" } });
});

afterAll(async () => {
  await saveSetting("chat", savedChat);
  await saveSetting("privacy", savedPrivacy);
  await cleanup();
  await db.$disconnect();
});

describe("files in a chat", () => {
  it("a message carries files, or is files alone; the chat's update lists them and the transcript names them", async () => {
    const id = await openChat(u.alice, "screen flickers");
    await postChatMessage(u.alice, id, "Here is the log", [file("display.log")]);
    await postChatMessage(u.rep, id, "", [file("driver-notes.txt"), file("steps.txt")]);
    const update = await chatUpdate(u.alice, id, 0);
    const withFiles = update.messages.filter((m) => m.files.length);
    expect(withFiles.map((m) => [m.body, m.files.map((f) => f.name)])).toEqual([
      ["Here is the log", ["display.log"]],
      ["", ["driver-notes.txt", "steps.txt"]],
    ]);
    expect(withFiles[0].files[0].size).toBe(Buffer.byteLength("contents of display.log"));
    const stored = await chatFiles(id);
    expect(String(await readStoredFile(stored.find((f) => f.fileName === "display.log")!.storageKey))).toBe("contents of display.log");
    expect(await chatTranscript(id)).toContain("P347 rep: [Files: driver-notes.txt, steps.txt]");
    await endChat(u.rep, id);
  });

  it("refuses an empty message, a blocked file type, someone not writing in the chat, and any file once the chat ended", async () => {
    const id = await openChat(u.alice, "refusals");
    await expect(postChatMessage(u.alice, id, "  ", [file("empty.txt", "")])).rejects.toThrow("Write a message or add a file");
    await expect(postChatMessage(u.alice, id, "run this", [file("fix.exe", "MZ", "application/octet-stream")])).rejects.toThrow("not allowed");
    // Another requester, and a representative who did not pick the chat up.
    await expect(postChatMessage(u.bob, id, "", [file("bob.txt")])).rejects.toThrow("cannot");
    await expect(postChatMessage(u.rep2, id, "", [file("rep2.txt")])).rejects.toThrow("cannot");
    await endChat(u.alice, id);
    await expect(postChatMessage(u.alice, id, "", [file("late.txt")])).rejects.toThrow("cannot");
    await expect(postChatMessage(u.rep, id, "", [file("late-rep.txt")])).rejects.toThrow("cannot");
    expect(await chatFiles(id)).toEqual([]);
  });

  it("a chat file belongs to no record, so no record's permission covers it", () => {
    const none = { requestId: null, commentId: null, solutionId: null, problemId: null, changeId: null, releaseId: null, projectId: null, milestoneId: null, projectTaskId: null, requestTaskId: null, workTaskId: null };
    expect(attachmentOwner({ ...none, chatMessageId: "m1" })).toBeNull();
    expect(attachmentOwner({ ...none, chatMessageId: "m1", requestId: "r1" })).toBeNull();
    expect(attachmentOwner({ ...none, chatMessageId: "m1", projectId: "p1" })).toBeNull();
    expect(attachmentOwner({ ...none, chatMessageId: null, requestId: "r1" })).toBe("other");
  });
});

describe("the chat's files on a request", () => {
  it("raising a request copies the chat's files onto it; the chat keeps its own", async () => {
    const id = await openChat(u.alice, "printer jam");
    await postChatMessage(u.alice, id, "Photo of the tray", [file("tray.jpg", "jpeg bytes", "image/jpeg")]);
    const r = await chatToRequest(u.rep, id);
    const onRequest = await db.attachment.findMany({ where: { requestId: r.id }, select: { fileName: true, mimeType: true, storageKey: true, commentId: true, chatMessageId: true } });
    expect(onRequest).toHaveLength(1);
    expect(onRequest[0]).toMatchObject({ fileName: "tray.jpg", mimeType: "image/jpeg", commentId: null, chatMessageId: null });
    const [own] = await chatFiles(id);
    expect(onRequest[0].storageKey).not.toBe(own.storageKey);
    expect(String(await readStoredFile(onRequest[0].storageKey))).toBe("jpeg bytes");
    expect((await db.request.findUniqueOrThrow({ where: { id: r.id } })).description).toContain("Photo of the tray [Files: tray.jpg]");
    await endChat(u.rep, id);
  });

  it("adding the chat to a request copies its files onto the internal note", async () => {
    const hers = await createRequest({ kind: "INCIDENT", subject: `${P}alice older`, requesterId: u.alice.id }, actor());
    const id = await openChat(u.alice, "same again");
    await postChatMessage(u.rep, id, "Try this", [file("reset.txt")]);
    await chatToExistingRequest(u.rep, id, hers.number);
    const note = await db.requestComment.findFirstOrThrow({ where: { requestId: hers.id, kind: "NOTE" }, include: { attachments: { select: { fileName: true, requestId: true, storageKey: true } } } });
    expect(note.isPublic).toBe(false);
    expect(note.attachments.map((a) => [a.fileName, a.requestId])).toEqual([["reset.txt", hers.id]]);
    expect(String(await readStoredFile(note.attachments[0].storageKey))).toBe("contents of reset.txt");
    await endChat(u.rep, id);
  });
});

describe("canned replies", () => {
  it("offers a representative the live chat templates they may use, filled in for the chat, and no other kind", async () => {
    await db.responseTemplate.createMany({
      data: [
        { name: `${P}greeting`, kind: "CHAT", body: "Hi {{requester.name}}, {{me.name}} here about {{chat.topic}}.{{request.ref}}", sortOrder: 1 },
        { name: `${P}network only`, kind: "CHAT", body: "Network team says hi", groupIds: [network], sortOrder: 2 },
        { name: `${P}inactive`, kind: "CHAT", body: "Old", isActive: false },
        { name: `${P}reply`, kind: "REPLY", body: "A request reply" },
      ],
    });
    const mine = (await filledChatReplies(u.rep, { requesterName: "Alice", topic: "VPN" })).filter((t) => t.name.startsWith(P));
    expect(mine.map((t) => [t.name, t.text])).toEqual([
      [`${P}greeting`, "Hi Alice, P347 rep here about VPN."],
      [`${P}network only`, "Network team says hi"],
    ]);
    // A representative outside the Network group sees only the template open to everyone.
    const theirs = (await filledChatReplies(u.desk, { requesterName: "Alice", topic: "VPN" })).filter((t) => t.name.startsWith(P));
    expect(theirs.map((t) => t.name)).toEqual([`${P}greeting`]);
  });
});

describe("anonymizing a person", () => {
  it("deletes the chats they asked for with their files, and chat copies on requests show the new name", async () => {
    await saveSetting("privacy", { anonymize: true });
    const id = await openChat(u.carol, "carol's chat");
    await postChatMessage(u.carol, id, "My details", [file("carol-id.txt")]);
    const r = await chatToRequest(u.rep, id);
    const copy = (await db.attachment.findFirstOrThrow({ where: { requestId: r.id } })).storageKey;
    const chatKeys = (await chatFiles(id)).map((f) => f.storageKey);
    const raised = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(raised.description).toContain("] P347 carol: My details");
    // A technician later formatted the description: its HTML holds the name too.
    await db.request.update({ where: { id: r.id }, data: { description: raised.description, descriptionHtml: "<p>[time] P347 carol: My details</p>" } });

    await anonymizeUser(u.carol.id, { id: u.plain.id }, `${P}gone carol`);
    expect(await db.chatSession.count({ where: { requesterId: u.carol.id } })).toBe(0);
    expect(await db.chatMessage.count({ where: { sessionId: id } })).toBe(0);
    expect(await db.attachment.count({ where: { storageKey: { in: chatKeys } } })).toBe(0);
    await expect(readStoredFile(chatKeys[0])).rejects.toThrow();
    // The request keeps its copy of the file, and its description shows the new name.
    expect(String(await readStoredFile(copy))).toBe("contents of carol-id.txt");
    const after = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    const description = after.description ?? "";
    expect(description).toContain(`] ${P}gone carol: My details`);
    expect(description).not.toContain("] P347 carol:");
    expect(after.descriptionHtml).toBe(`<p>[time] ${P}gone carol: My details</p>`);
    expect(await db.piiLog.count({ where: { message: { contains: `1 live chat of "${P}gone carol" deleted` } } })).toBe(1);

    // Running it again changes nothing and logs no second deletion.
    await anonymizeUser(u.carol.id, { id: u.plain.id });
    expect(await db.piiLog.count({ where: { message: { contains: `live chat of "${P}gone carol" deleted` } } })).toBe(1);
  });

  it("keeps the chats a representative answered, and the chat note shows the representative's new name", async () => {
    await saveSetting("privacy", { anonymize: true });
    const his = await createRequest({ kind: "INCIDENT", subject: `${P}bob older`, requesterId: u.bob.id }, actor());
    const id = await openChat(u.bob, "bob's chat", u.agent);
    await postChatMessage(u.agent, id, "Restart the router");
    await chatToExistingRequest(u.agent, id, his.number);
    await endChat(u.agent, id);

    await anonymizeUser(u.agent.id, { id: u.plain.id }, `${P}gone agent`);
    expect(await db.chatSession.count({ where: { id } })).toBe(1);
    const note = await db.requestComment.findFirstOrThrow({ where: { requestId: his.id, kind: "NOTE" } });
    expect(note.body).toContain(`] ${P}gone agent: Restart the router`);
    expect(note.body).not.toContain("] P347 agent:");
    // Bob's own lines keep his name.
    expect(note.body).toContain("] P347 bob: ");
  });
});
