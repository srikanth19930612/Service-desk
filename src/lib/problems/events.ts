// Problem notifications beyond assignment: the group on a new problem, the technician when a
// request is attached or detached, and the linked requests' people when the problem closes.
import type { Prisma } from "@/generated/prisma/client";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient;
type Actor = { id: string | null; name: string };

async function base(tx: Tx, problemId: string) {
  const p = await tx.problem.findUniqueOrThrow({
    where: { id: problemId },
    select: { id: true, number: true, title: true, groupId: true, technician: { select: { name: true, email: true, isActive: true } } },
  });
  const ref = `${(await getSetting("itsm", tx)).problemPrefix}${p.number}`;
  const url = `${appUrl()}/problems/${p.number}`;
  return { p, ref, url, entity: { entityType: "Problem", entityId: p.id, link: { label: "Open the problem", url } } };
}

/** Members of the problem's group hear about a new problem (not the person who raised it). */
export async function notifyProblemGroup(tx: Tx, problemId: string, actor: Actor) {
  const { p, ref, url, entity } = await base(tx, problemId);
  if (!p.groupId) return;
  const members = await tx.technicianGroupMember.findMany({ where: { groupId: p.groupId, user: { isActive: true } }, select: { user: { select: { id: true, email: true } } } });
  const group = await tx.technicianGroup.findUniqueOrThrow({ where: { id: p.groupId }, select: { name: true } });
  await notifyEvent(
    tx,
    "problem.created.group",
    { "problem.ref": ref, "problem.title": p.title, "problem.link": url, "group.name": group.name, "actor.name": actor.name },
    members.filter((m) => m.user.id !== actor.id).map((m) => m.user.email),
    entity,
  );
}

/** The problem's technician hears when a request is attached or detached. */
export async function notifyProblemRequestLink(tx: Tx, problemId: string, requestRef: string, attached: boolean, actor: Actor) {
  const { p, ref, url, entity } = await base(tx, problemId);
  if (!p.technician?.isActive) return;
  await notifyEvent(
    tx,
    attached ? "problem.request.attached" : "problem.request.detached",
    { "problem.ref": ref, "problem.title": p.title, "problem.link": url, "request.ref": requestRef, "technician.name": p.technician.name, "actor.name": actor.name },
    [p.technician.email],
    entity,
  );
}

/** When the problem closes, the technicians and the requesters of its requests are told. */
export async function notifyProblemClosed(tx: Tx, problemId: string, actor: Actor) {
  const { p, ref, url, entity } = await base(tx, problemId);
  const requests = await tx.request.findMany({
    where: { problemId, isDeleted: false },
    select: { technician: { select: { email: true, isActive: true } }, requester: { select: { email: true, isActive: true } } },
  });
  const values = { "problem.ref": ref, "problem.title": p.title, "problem.link": url, "actor.name": actor.name };
  const emails = (list: ({ email: string; isActive: boolean } | null)[]) => list.filter((u): u is { email: string; isActive: boolean } => Boolean(u?.isActive)).map((u) => u.email);
  await notifyEvent(tx, "problem.closed.technicians", values, emails(requests.map((r) => r.technician)), entity);
  // One email per requester (they must not see one another's addresses), with no console
  // link since they cannot open the problem.
  for (const to of new Set(emails(requests.map((r) => r.requester)).map((e) => e.toLowerCase()))) {
    await notifyEvent(tx, "problem.closed.requesters", values, [to], { ...entity, link: null });
  }
}
