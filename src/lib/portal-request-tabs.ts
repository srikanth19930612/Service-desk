// What the requester layout's Tasks, Announcements and History tabs read (see portal-tabs.tsx):
// only what a requester may see.
import { announcementVisibleWhere, liveWhere, type AnnouncementReader } from "@/lib/announcements";
import { db } from "@/lib/db";
import { portalStatus } from "@/lib/portal";
import { requesterHistory } from "@/lib/portal-history";
import type { PortalProperty } from "@/lib/portal-request-page";

/** The request's tasks: what is being done, by whom and when. No descriptions, costs or estimates. */
export const requesterTasks = (requestId: string) =>
  db.requestTask.findMany({
    where: { requestId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true, status: true, scheduledStart: true, scheduledEnd: true, percentComplete: true, owner: { select: { name: true } } },
  });

/** Announcements made from the request that the reader may read on the portal, running now. */
export const requesterAnnouncements = (requestId: string, reader: AnnouncementReader) =>
  db.announcement.findMany({
    where: { AND: [{ requestId }, liveWhere(), announcementVisibleWhere(reader, "portal")] },
    orderBy: { startsAt: "desc" },
    select: { id: true, title: true, startsAt: true, endsAt: true, type: { select: { name: true, color: true } } },
  });

/** The request's history as its requester sees it, newest first. */
export async function requesterHistoryOf(
  requestId: string,
  ctx: { viewerId: string; properties: readonly PortalProperty[]; showApprovals: boolean },
) {
  const [entries, statuses] = await Promise.all([
    db.auditLog.findMany({
      where: { entityType: "Request", entityId: requestId },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: { id: true, action: true, actorType: true, actorId: true, actor: { select: { name: true } }, createdAt: true, changes: true },
    }),
    db.status.findMany({ select: { name: true, systemKey: true, statusType: true, stopTimer: true } }),
  ]);
  const byName = new Map(statuses.map((s) => [s.name, s]));
  return requesterHistory(entries, {
    ...ctx,
    // As on the portal ("Waiting" for a paused status), but a past change to Resolved keeps its
    // name: the portal's "please confirm" is a prompt for now, not history.
    statusName: (name) => {
      const s = byName.get(name);
      return s && s.systemKey !== "resolved" ? portalStatus(s) : name;
    },
  });
}
