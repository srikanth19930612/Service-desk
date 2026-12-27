// Phase 345: live chat between requesters and the desk, after the reference's Live Chat add-on
// (Setup › Apps & Add-ons › Chat Settings: chat representatives and the technician groups chats
// are routed to). A requester starts a chat from the portal; a representative who is online picks
// it up from the chat queue; the two write to each other (the pages poll for new messages); the
// representative can turn the chat into a request or add it to one of the requester's own.
//
// Chat itself sends no email. Turning a chat into a request goes through createRequest, so the
// request's own mail settings apply as for any new request.
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { requestRef } from "@/lib/requests/refs";
import { addComment, createRequest, RequestError } from "@/lib/requests/service";
import { oneRequestWhere } from "@/lib/requests/scope";
import { getSetting, type SettingValue } from "@/lib/settings";
import { readStoredFile, removeFiles, saveBuffer, saveFiles, checkFiles, type StoredFile } from "@/lib/storage";
import { formatDateTime } from "@/lib/time";

/** A representative counts as online while their chat page has checked in within this window. */
export const CHAT_HEARTBEAT_MS = 90_000;
/** How often the chat pages ask for new messages. */
export const CHAT_POLL_MS = 3_000;
export const CHAT_MESSAGE_MAX = 2_000;
export const CHAT_TOPIC_MAX = 200;

export class ChatError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

type ChatSettings = SettingValue<"chat">;
type Person = Pick<CurrentUser, "id" | "name" | "userType" | "groupIds">;

/** Whether this person answers chats: a technician the admin named a representative. Pure. */
export const isRepresentative = (user: Pick<Person, "id" | "userType">, s: ChatSettings) => user.userType === "TECHNICIAN" && s.representativeIds.includes(user.id);

/**
 * The chats a representative may see: those not routed to a group, and those routed to one of
 * their technician groups. Pure.
 */
export const representativeWhere = (user: Pick<Person, "groupIds">) => ({ OR: [{ groupId: null }, { groupId: { in: user.groupIds } }] });

/** The groups a requester may pick: the configured groups that still exist. */
export async function chatGroups(s: ChatSettings) {
  if (!s.groupIds.length) return [];
  return db.technicianGroup.findMany({ where: { id: { in: s.groupIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** Representatives online now (their chat page checked in recently and they are switched to Online), for a group or any. */
export async function onlineRepresentatives(s: ChatSettings, groupId: string | null, now = new Date()) {
  if (!s.representativeIds.length) return 0;
  return db.user.count({
    where: {
      id: { in: s.representativeIds },
      userType: "TECHNICIAN",
      isActive: true,
      chatOnline: true,
      chatSeenAt: { gt: new Date(now.getTime() - CHAT_HEARTBEAT_MS) },
      ...(groupId ? { technicianGroups: { some: { groupId } } } : {}),
    },
  });
}

/** The requester's chat still going (waiting or active), if any. */
export const openChatOf = (userId: string) => db.chatSession.findFirst({ where: { requesterId: userId, status: { in: ["WAITING", "ACTIVE"] } }, orderBy: { createdAt: "desc" }, select: { id: true } });

/** How long a chat that ended stays on the requester's chat page. */
export const RECENT_CHAT_MS = 30 * 60_000;

/** The requester's chat that ended in the last half hour, if any (the representative may have closed it). */
export const recentChatOf = (userId: string) =>
  db.chatSession.findFirst({ where: { requesterId: userId, status: "ENDED", endedAt: { gt: new Date(Date.now() - RECENT_CHAT_MS) } }, orderBy: { endedAt: "desc" }, select: { id: true } });

/**
 * Starts a chat for a requester: the chat must be on, a representative online (for the chosen
 * group, when groups are offered), and the requester must have no other chat going. A follow-up is
 * about one of the requester's own requests. The topic is the first message.
 */
export async function startChat(requester: Person, input: { topic: string; groupId?: string | null; requestNumber?: number | null }) {
  const s = await getSetting("chat");
  if (!s.enabled) throw new ChatError("Live chat is switched off.");
  const topic = input.topic.trim();
  if (!topic) throw new ChatError("Tell us what you need.", { topic: ["Tell us what you need."] });
  if (topic.length > CHAT_TOPIC_MAX) throw new ChatError("Keep it short.", { topic: [`At most ${CHAT_TOPIC_MAX} characters.`] });
  const groups = await chatGroups(s);
  const groupId = input.groupId || null;
  if (groupId && !groups.some((g) => g.id === groupId)) throw new ChatError("Choose a team.", { groupId: ["Choose a team."] });
  if (groups.length && !groupId) throw new ChatError("Choose a team.", { groupId: ["Choose a team."] });
  const open = await openChatOf(requester.id);
  if (open) return open.id;
  if (!(await onlineRepresentatives(s, groupId))) throw new ChatError("Nobody is available to chat right now. Raise a request instead and we will get back to you.");
  let requestId: string | null = null;
  if (input.requestNumber) {
    const own = await db.request.findFirst({ where: { number: input.requestNumber, requesterId: requester.id, isDeleted: false }, select: { id: true } });
    if (!own) throw new ChatError("Choose one of your requests.", { requestNumber: ["Choose one of your requests."] });
    requestId = own.id;
  }
  const chat = await db.chatSession.create({
    data: { requesterId: requester.id, groupId, topic, requestId, messages: { create: { authorId: requester.id, body: topic } } },
  });
  return chat.id;
}

type ChatRow = { id: string; requesterId: string; agentId: string | null; groupId: string | null; status: "WAITING" | "ACTIVE" | "ENDED" };

/** What this person may do with the chat: read it (and write, while it is open, as its requester or agent). Pure. */
export function chatAccess(user: Person, chat: ChatRow, s: ChatSettings): { read: boolean; write: boolean; accept: boolean } {
  if (chat.requesterId === user.id) return { read: true, write: chat.status !== "ENDED", accept: false };
  if (!isRepresentative(user, s)) return { read: false, write: false, accept: false };
  const inScope = chat.groupId === null || user.groupIds.includes(chat.groupId);
  if (!inScope) return { read: false, write: false, accept: false };
  return { read: true, write: chat.status === "ACTIVE" && chat.agentId === user.id, accept: chat.status === "WAITING" };
}

async function loadChat(id: string) {
  return db.chatSession.findUnique({ where: { id }, select: { id: true, requesterId: true, agentId: true, groupId: true, status: true } });
}

async function chatFor(user: Person, id: string, need: "read" | "write" | "accept") {
  const [chat, s] = await Promise.all([loadChat(id), getSetting("chat")]);
  if (!chat || !chatAccess(user, chat, s)[need]) throw new ChatError(need === "read" ? "This chat is not yours to see." : "You cannot do that in this chat.");
  return { chat, s };
}

/** Messages after a sequence number, with the chat's state: what the pages poll for. */
export async function chatUpdate(user: Person, id: string, after: number) {
  const { chat: row } = await chatFor(user, id, "read");
  // A representative in a chat stays counted as online while its page polls.
  if (row.requesterId !== user.id) await db.user.updateMany({ where: { id: user.id, chatOnline: true }, data: { chatSeenAt: new Date() } });
  const chat = await db.chatSession.findUniqueOrThrow({
    where: { id },
    select: {
      status: true,
      agent: { select: { name: true } },
      request: { select: { number: true } },
      messages: {
        where: { seq: { gt: after } },
        orderBy: { seq: "asc" },
        take: 200,
        select: { seq: true, body: true, createdAt: true, authorId: true, author: { select: { name: true } }, attachments: { orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, size: true } } },
      },
    },
  });
  return {
    status: chat.status,
    agentName: chat.agent?.name ?? null,
    requestNumber: chat.request?.number ?? null,
    /** Phase 509: as people read it ("SR-35"). */
    requestRef: chat.request ? await requestRef(chat.request.number) : null,
    messages: chat.messages.map((m) => ({
      seq: m.seq,
      body: m.body,
      at: m.createdAt.toISOString(),
      mine: m.authorId === user.id,
      author: m.author?.name ?? "Former user",
      files: m.attachments.map((a) => ({ id: a.id, name: a.fileName, size: a.size })),
    })),
  };
}
export type ChatUpdate = Awaited<ReturnType<typeof chatUpdate>>;

/**
 * Phase 347: a message, with files or without (a message may be files alone). Only the chat's
 * requester and its agent, while it is open; the files keep the usual limits and blocked types.
 */
export async function postChatMessage(user: Person, id: string, text: string, files: File[] = []) {
  const body = text.trim();
  const real = files.filter((f) => f.size > 0);
  if (!body && !real.length) throw new ChatError("Write a message or add a file.");
  if (body.length > CHAT_MESSAGE_MAX) throw new ChatError(`At most ${CHAT_MESSAGE_MAX} characters.`);
  const problem = await checkFiles(real);
  if (problem) throw new ChatError(problem);
  await chatFor(user, id, "write");
  const stored = await saveFiles(real);
  try {
    return await db.chatMessage.create({
      data: { sessionId: id, authorId: user.id, body, attachments: stored.length ? { create: stored.map((f) => ({ ...f, uploadedById: user.id })) } : undefined },
    });
  } catch (err) {
    await removeFiles(stored);
    throw err;
  }
}

/** Copies of the chat's files, for a request or a note: a file gone from storage is left out. */
async function copyChatFiles(id: string) {
  const files = await db.attachment.findMany({ where: { chatMessage: { sessionId: id } }, orderBy: { createdAt: "asc" }, select: { storageKey: true, fileName: true, mimeType: true } });
  const copies: StoredFile[] = [];
  try {
    for (const f of files) {
      let data: Buffer;
      try {
        data = await readStoredFile(f.storageKey);
      } catch {
        continue;
      }
      const copy = await saveBuffer(f.fileName, f.mimeType, data, { scan: false });
      if (copy) copies.push(copy);
    }
  } catch (err) {
    await removeFiles(copies);
    throw err;
  }
  return copies;
}

/** Picks up a waiting chat. Two representatives may press Accept at once: only one gets it. */
export async function acceptChat(user: Person, id: string) {
  await chatFor(user, id, "accept");
  const { count } = await db.chatSession.updateMany({ where: { id, status: "WAITING" }, data: { status: "ACTIVE", agentId: user.id, acceptedAt: new Date() } });
  if (!count) throw new ChatError("Someone else picked up this chat.");
}

/** Ends the chat: its requester, its agent, or (while it waits) any representative who may see it. */
export async function endChat(user: Person, id: string) {
  const [chat, s] = await Promise.all([loadChat(id), getSetting("chat")]);
  if (!chat) throw new ChatError("This chat no longer exists.");
  const a = chatAccess(user, chat, s);
  if (!(a.write || a.accept)) throw new ChatError("You cannot end this chat.");
  await db.chatSession.updateMany({ where: { id, status: { not: "ENDED" } }, data: { status: "ENDED", endedAt: new Date(), endedById: user.id } });
}

/** The chat as text, oldest message first; a message's files are named after it. */
export async function chatTranscript(id: string) {
  const messages = await db.chatMessage.findMany({
    where: { sessionId: id },
    orderBy: { seq: "asc" },
    select: { body: true, createdAt: true, author: { select: { name: true } }, attachments: { orderBy: { createdAt: "asc" }, select: { fileName: true } } },
  });
  return messages
    .map((m) => {
      const files = m.attachments.length ? `[Files: ${m.attachments.map((a) => a.fileName).join(", ")}]` : "";
      return `[${formatDateTime(m.createdAt)}] ${m.author?.name ?? "Former user"}: ${[m.body, files].filter(Boolean).join(" ")}`;
    })
    .join("\n");
}

/**
 * Turns the chat into an incident for its requester, raised by the agent with the chat as its
 * description, the Chat mode and the agent as technician. Only the chat's agent, once.
 */
export async function chatToRequest(user: Person, id: string) {
  const { chat } = await chatFor(user, id, "read");
  if (chat.agentId !== user.id) throw new ChatError("Only the technician in the chat can do that.");
  const full = await db.chatSession.findUniqueOrThrow({ where: { id }, select: { topic: true, requestId: true } });
  if (full.requestId) throw new ChatError("This chat is already on a request.");
  const [template, mode] = await Promise.all([
    db.requestTemplate.findFirst({ where: { isActive: true, kind: "INCIDENT" }, orderBy: [{ isDefault: "desc" }, { name: "asc" }], select: { id: true } }),
    db.mode.findFirst({ where: { systemKey: "chat" }, select: { id: true } }),
  ]);
  const description = `Raised from a live chat.\n\n${await chatTranscript(id)}`;
  // Phase 347: the chat's files go onto the request as copies (the chat keeps its own).
  const files = await copyChatFiles(id);
  const created = await createRequest(
    { kind: "INCIDENT", templateId: template?.id ?? null, requesterId: chat.requesterId, subject: full.topic.slice(0, 250), description, technicianId: user.id, modeId: mode?.id ?? null },
    { id: user.id, name: user.name, type: "user" },
    { source: "console", files },
  );
  // Only the first conversion links the chat; a second one in a race keeps its request but not the link.
  await db.chatSession.updateMany({ where: { id, requestId: null }, data: { requestId: created.id } });
  return created;
}

/**
 * Adds the chat to one of its requester's own requests as an internal note (the requester saw the
 * chat; the note mails nobody). The agent must be allowed to edit that request.
 */
export async function chatToExistingRequest(user: CurrentUser, id: string, number: number) {
  const { chat } = await chatFor(user, id, "read");
  if (chat.agentId !== user.id) throw new ChatError("Only the technician in the chat can do that.");
  const target = await db.request.findFirst({ where: { number, requesterId: chat.requesterId, isDeleted: false }, select: { id: true } });
  if (!target) throw new ChatError("Choose one of this requester's requests.", { number: ["Not one of this requester's requests."] });
  const where = oneRequestWhere(user, "edit", target.id);
  if (!where || !(await db.request.findFirst({ where, select: { id: true } }))) throw new ChatError("You cannot edit that request.");
  try {
    // Phase 347: the chat's files go with the note as copies (addComment removes them if it fails).
    const files = await copyChatFiles(id);
    await addComment(target.id, { kind: "NOTE", isPublic: false, emailTechnician: false, body: `Live chat:\n\n${await chatTranscript(id)}` }, { id: user.id, name: user.name, type: "user" }, files);
  } catch (err) {
    if (err instanceof RequestError) throw new ChatError(err.message);
    throw err;
  }
  await db.chatSession.update({ where: { id }, data: { requestId: target.id } });
}

/** A representative switches themself to Online or Offline; the chat page's polling keeps them seen. */
export async function setChatOnline(user: Person, online: boolean) {
  const s = await getSetting("chat");
  if (!isRepresentative(user, s)) throw new ChatError("You are not a chat representative.");
  await db.user.update({ where: { id: user.id }, data: { chatOnline: online, chatSeenAt: online ? new Date() : null } });
}

/** The queue a representative's page polls: waiting chats they may take and their own open ones. Keeps them seen. */
export async function chatQueue(user: Person) {
  const s = await getSetting("chat");
  if (!isRepresentative(user, s)) throw new ChatError("You are not a chat representative.");
  const me = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { chatOnline: true } });
  if (me.chatOnline) await db.user.update({ where: { id: user.id }, data: { chatSeenAt: new Date() } });
  const select = { id: true, topic: true, createdAt: true, status: true, requester: { select: { name: true } }, group: { select: { name: true } } } as const;
  const [waiting, mine] = await Promise.all([
    db.chatSession.findMany({ where: { status: "WAITING", ...representativeWhere(user) }, orderBy: { createdAt: "asc" }, take: 50, select }),
    db.chatSession.findMany({ where: { status: "ACTIVE", agentId: user.id }, orderBy: { acceptedAt: "asc" }, take: 50, select }),
  ]);
  const row = (c: (typeof waiting)[number]) => ({ id: c.id, topic: c.topic, requester: c.requester.name, group: c.group?.name ?? null, since: c.createdAt.toISOString() });
  return { online: me.chatOnline, waiting: waiting.map(row), mine: mine.map(row) };
}
export type ChatQueue = Awaited<ReturnType<typeof chatQueue>>;
