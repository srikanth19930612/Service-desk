// Who is online (a signed-in session used in the last few minutes), and broadcast messages
// to technicians through the notification bell.
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";

/** Sessions refresh their last-seen time every 5 minutes, so "online" allows twice that. */
export const ONLINE_WINDOW_MS = 10 * 60_000;

export async function onlineTechnicians(now = new Date()) {
  const since = new Date(now.getTime() - ONLINE_WINDOW_MS);
  const users = await db.user.findMany({
    where: { userType: "TECHNICIAN", isActive: true, sessions: { some: { lastSeenAt: { gt: since }, expiresAt: { gt: now } } } },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      technicianGroups: { select: { group: { select: { name: true } } } },
      sessions: { where: { expiresAt: { gt: now } }, orderBy: { lastSeenAt: "desc" }, take: 1, select: { lastSeenAt: true } },
    },
  });
  return users.map((u) => ({ id: u.id, name: u.name, email: u.email, groups: u.technicianGroups.map((g) => g.group.name), lastSeenAt: u.sessions[0]?.lastSeenAt ?? null }));
}

/** Which of these people are online now (active, with a session used within the window), in one query. */
export async function onlineUserIds(ids: string[], now = new Date()): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const since = new Date(now.getTime() - ONLINE_WINDOW_MS);
  const users = await db.user.findMany({
    where: { id: { in: [...new Set(ids)] }, isActive: true, sessions: { some: { lastSeenAt: { gt: since }, expiresAt: { gt: now } } } },
    select: { id: true },
  });
  return new Set(users.map((u) => u.id));
}

export class BroadcastError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** Leaves a notice in the bell of every active technician, or of one group's members. */
export async function broadcast(sender: { id: string; name: string }, input: { message: string; groupId: string | null }) {
  const message = input.message.trim();
  if (!message) throw new BroadcastError("Write a message.", { message: ["Write a message."] });
  if (message.length > 1000) throw new BroadcastError("Keep it under 1,000 characters.", { message: ["Too long."] });
  const group = input.groupId ? await db.technicianGroup.findUnique({ where: { id: input.groupId }, select: { id: true, name: true } }) : null;
  if (input.groupId && !group) throw new BroadcastError("Choose a group.", { groupId: ["Choose a group."] });
  const recipients = await db.user.findMany({
    where: { userType: "TECHNICIAN", isActive: true, id: { not: sender.id }, ...(group ? { technicianGroups: { some: { groupId: group.id } } } : {}) },
    select: { id: true },
  });
  if (!recipients.length) throw new BroadcastError("Nobody else would receive it.");
  const title = `Broadcast from ${sender.name}${group ? ` to ${group.name}` : ""}`.slice(0, 300);
  await db.notification.createMany({ data: recipients.map((r) => ({ userId: r.id, title, body: message, link: "/team", entityType: "Broadcast" })) });
  await audit({ actorId: sender.id, action: "broadcast", entityType: "Broadcast", changes: { groupId: group?.id ?? null, recipients: recipients.length, message } });
  return recipients.length;
}

/** Recent broadcasts this technician received (newest first). */
export const recentBroadcasts = (userId: string, take = 10) =>
  db.notification.findMany({ where: { userId, entityType: "Broadcast" }, orderBy: { createdAt: "desc" }, take, select: { id: true, title: true, body: true, createdAt: true } });
