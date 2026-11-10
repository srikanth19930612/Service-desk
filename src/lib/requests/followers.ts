import type { Prisma } from "@/generated/prisma/client";
// Followers added by someone else, and a direct email to the assigned technician. Callers
// check that the person acting may edit the request.
import { db } from "@/lib/db";
import { appUrl, enqueueEmail, renderEmailHtml } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { formatRef } from "./ref";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { RequestError, type Actor } from "./service";

const MAX_FOLLOWERS = 50;

/** Adds a technician as a follower (they get the request's technician notifications). */
export async function addFollower(requestId: string, userId: string, actor: Actor) {
  const [person, count] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, isActive: true, userType: true } }),
    db.requestFollower.count({ where: { requestId } }),
  ]);
  if (!person?.isActive || person.userType !== "TECHNICIAN") throw new RequestError("Choose an active technician.", { followerId: ["Choose an active technician."] });
  if (count >= MAX_FOLLOWERS) throw new RequestError(`A request can have up to ${MAX_FOLLOWERS} followers.`);
  await db.$transaction(async (tx) => {
    const existing = await tx.requestFollower.findUnique({ where: { requestId_userId: { requestId, userId } } });
    if (existing) return;
    await tx.requestFollower.create({ data: { requestId, userId } });
    await recordHistory(tx, requestId, actor, "follower.added", { title: person.name });
    await notifyFollowerChange(tx, requestId, person.id, person.name, "added", actor);
    if (person.id === actor.id) return;
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    await notifyRequest(tx, "request.follower.added.user", full, [person.email], await getSetting("requests", tx), { "actor.name": actor.name });
  });
}

export async function removeFollower(requestId: string, userId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const row = await tx.requestFollower.findUnique({ where: { requestId_userId: { requestId, userId } }, include: { user: { select: { name: true } } } });
    if (!row) return;
    await tx.requestFollower.delete({ where: { requestId_userId: { requestId, userId } } });
    await recordHistory(tx, requestId, actor, "follower.removed", { title: row.user.name });
    await notifyFollowerChange(tx, requestId, userId, row.user.name, "removed", actor);
    if (userId !== actor.id) {
      const [person, full] = await Promise.all([tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } }), tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE })]);
      await notifyRequest(tx, "request.follower.removed.user", full, [person.email], await getSetting("requests", tx), { "actor.name": actor.name });
    }
  });
}

/** Emails the assigned technician a message about the request. */
export async function emailTechnician(requestId: string, message: string, actor: Actor) {
  const text = message.trim();
  if (!text) throw new RequestError("Write a message.", { message: ["Write a message."] });
  if (text.length > 5000) throw new RequestError("Keep the message under 5,000 characters.", { message: ["Too long."] });
  const request = await db.request.findUnique({
    where: { id: requestId },
    select: { id: true, number: true, kind: true, subject: true, technician: { select: { id: true, name: true, email: true, isActive: true } } },
  });
  if (!request) throw new RequestError("That request no longer exists.");
  const tech = request.technician;
  if (!tech?.isActive) throw new RequestError("Assign a technician first.");
  if (tech.id === actor.id) throw new RequestError("You are the assigned technician.");
  const ref = formatRef(request, await getSetting("requests"));
  const url = `${appUrl()}/requests/${request.number}`;
  const lines = [`Hello ${tech.name},`, `${actor.name} wrote about ${ref} (${request.subject}):`, text];
  await db.$transaction(async (tx) => {
    await enqueueEmail(
      { to: [tech.email], subject: `[${ref}] Message from ${actor.name}`, text: `${lines.join("\n\n")}\n\n${url}`, html: renderEmailHtml("A message about a request", lines, { label: "Open the request", url }), entityType: "Request", entityId: request.id },
      tx,
    );
    await recordHistory(tx, requestId, actor, "technician.emailed", { title: tech.name });
  });
}

/** The request's technician hears that a follower was added or removed (unless it is them, or they did it). */
export async function notifyFollowerChange(tx: Prisma.TransactionClient, requestId: string, followerId: string, followerName: string, change: "added" | "removed", actor: Actor) {
  const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  if (!full.technician || full.technicianId === followerId || full.technicianId === actor.id) return;
  await notifyRequest(tx, "request.follower.changed.technician", full, [full.technician.email], await getSetting("requests", tx), { "actor.name": actor.name, "follower.name": followerName, "follower.change": change });
}
