// Phase 236: the requester's requests for the "View Requests by" dialog, within what the viewer may
// see (the request list's own scope: no trash, no archive), newest first. Server only.
import type { ScopedUser } from "./scope";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { buildListWhere, parseListParams } from "./queries";
import { formatRef } from "./ref";
import { REQUESTER_PAGE_SIZE, requesterPage, requesterViewWhere, type RequesterRequestRow, type RequesterView } from "./requester-requests";

/** A page of the requester's requests in a view, or null when the viewer may not see the request list. */
export async function requesterRequests(user: ScopedUser, requesterId: string, view: RequesterView, rawPage: unknown): Promise<{ total: number; page: number; rows: RequesterRequestRow[] } | null> {
  const base = buildListWhere(user, parseListParams({ view: "all" }));
  if (!base) return null;
  const where = { AND: [base, { requesterId }, requesterViewWhere(view)] };
  const total = await db.request.count({ where });
  const page = requesterPage(rawPage, total);
  const [found, settings] = await Promise.all([
    db.request.findMany({
      where,
      orderBy: { number: "desc" },
      skip: (page - 1) * REQUESTER_PAGE_SIZE,
      take: REQUESTER_PAGE_SIZE,
      select: {
        number: true,
        kind: true,
        subject: true,
        createdAt: true,
        resolutionDueAt: true,
        requester: { select: { name: true } },
        technician: { select: { name: true } },
        status: { select: { name: true } },
        site: { select: { timeZone: true } },
      },
    }),
    getSetting("requests"),
  ]);
  return {
    total,
    page,
    rows: found.map((r) => ({
      number: r.number,
      ref: formatRef(r, settings),
      subject: r.subject,
      requester: r.requester.name,
      technician: r.technician?.name ?? null,
      dueBy: r.resolutionDueAt ? formatDateTime(r.resolutionDueAt, r.site?.timeZone ?? undefined) : null,
      status: r.status.name,
      created: formatDateTime(r.createdAt, r.site?.timeZone ?? undefined),
    })),
  };
}
