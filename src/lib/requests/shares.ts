// Sharing a request with someone outside its usual audience. They can read it (technicians in
// the console, requesters in the portal, public conversation only) but not act on it. Callers
// check that the person sharing may edit the request.
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { RequestError, type Actor } from "./service";

const MAX_SHARES = 50;

export async function shareRequest(requestId: string, userId: string, actor: Actor) {
  const [request, person, count] = await Promise.all([
    db.request.findUnique({ where: { id: requestId }, select: { id: true, number: true, kind: true, subject: true, requesterId: true, isDeleted: true } }),
    db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, isActive: true, userType: true } }),
    db.requestShare.count({ where: { requestId } }),
  ]);
  if (!request || request.isDeleted) throw new RequestError("That request no longer exists.");
  if (!person?.isActive) throw new RequestError("Choose an active person.", { shareUserId: ["Choose an active person."] });
  if (person.id === request.requesterId) throw new RequestError("The requester can already see this request.", { shareUserId: ["They are the requester."] });
  if (count >= MAX_SHARES) throw new RequestError(`A request can be shared with up to ${MAX_SHARES} people.`);
  const settings = await getSetting("requests");
  await db.$transaction(async (tx) => {
    const existing = await tx.requestShare.findUnique({ where: { requestId_userId: { requestId, userId } } });
    if (existing) return;
    await tx.requestShare.create({ data: { requestId, userId, sharedById: actor.id } });
    await recordHistory(tx, requestId, actor, "request.shared", { title: person.name });
    if (person.id === actor.id) return;
    const url = `${appUrl()}${person.userType === "TECHNICIAN" ? `/requests/${request.number}` : `/portal/requests/${request.number}`}`;
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    await notifyRequest(tx, "request.shared.user", full, [person.email], settings, { "actor.name": actor.name, "user.name": person.name, "request.link": url });
  });
}

export async function unshareRequest(requestId: string, userId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const share = await tx.requestShare.findUnique({ where: { requestId_userId: { requestId, userId } }, include: { user: { select: { name: true } } } });
    if (!share) return;
    await tx.requestShare.delete({ where: { id: share.id } });
    await recordHistory(tx, requestId, actor, "request.unshared", { title: share.user.name });
  });
}
