// Data archive: closed requests older than the configured age leave the working lists and
// become read-only, in an "Archived requests" view. Restoring brings one back.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { criteriaWhere } from "./criteria-where";
import { recordHistory } from "./history";
import { RequestError, type Actor } from "./service";

/** Archives completed requests closed more than `archiveClosedAfterDays` ago (0 = never). */
export async function archiveClosedRequests(now = new Date()) {
  const closure = await getSetting("closure");
  if (!closure.archiveClosedAfterDays) return { archived: 0 };
  const cutoff = new Date(now.getTime() - closure.archiveClosedAfterDays * 86_400_000);
  const due = await db.request.findMany({
    where: {
      isDeleted: false,
      archivedAt: null,
      status: { statusType: "COMPLETED" },
      ...(closure.archiveStatusIds.length ? { statusId: { in: closure.archiveStatusIds } } : {}),
      ...(closure.archiveExcludeTemplateIds.length ? { OR: [{ templateId: null }, { templateId: { notIn: closure.archiveExcludeTemplateIds } }] } : {}),
      ...(closure.archiveBy === "created" ? { createdAt: { lt: cutoff } } : { closedAt: { lt: cutoff } }),
      ...(closure.archiveExcludeCriteria.conditions.length ? { NOT: criteriaWhere(closure.archiveExcludeCriteria) } : {}),
    },
    select: { id: true },
    take: 500,
  });
  for (const r of due) {
    await db.$transaction(async (tx) => {
      // Only if it is still closed and not archived (a reply may have reopened it meanwhile).
      const done = await tx.request.updateMany({ where: { id: r.id, archivedAt: null, status: { statusType: "COMPLETED" } }, data: { archivedAt: now } });
      if (done.count) await recordHistory(tx, r.id, { id: null, type: "system" }, "request.archived", { days: closure.archiveClosedAfterDays });
    });
  }
  return { archived: due.length };
}

/** Brings an archived request back to the working lists. */
export async function restoreArchived(requestId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const done = await tx.request.updateMany({ where: { id: requestId, archivedAt: { not: null } }, data: { archivedAt: null } });
    if (!done.count) throw new RequestError("This request is not archived.");
    await recordHistory(tx, requestId, actor, "request.unarchived", {});
  });
}
