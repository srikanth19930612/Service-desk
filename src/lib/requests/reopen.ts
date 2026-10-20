// Whether a requester's message reopens a completed request. Pure, so the rule can be tested
// without a database.

/**
 * True when the request is completed, was completed no more than `reopenWithinDays` ago, and
 * its status may reopen: one of `reopenFromStatusIds` when that list is set, otherwise any
 * status but Canceled.
 */
export function reopensOnReply(
  request: { statusId: string; status: { statusType: string; systemKey: string | null }; closedAt: Date | null; resolvedAt: Date | null; updatedAt: Date },
  settings: { reopenWithinDays: number; reopenFromStatusIds: string[] },
  now = new Date(),
): boolean {
  if (request.status.statusType !== "COMPLETED") return false;
  const completedAt = request.closedAt ?? request.resolvedAt ?? request.updatedAt;
  const withinDays = (now.getTime() - completedAt.getTime()) / 86_400_000 <= settings.reopenWithinDays;
  const fromAllowed = settings.reopenFromStatusIds.length ? settings.reopenFromStatusIds.includes(request.statusId) : request.status.systemKey !== "canceled";
  return withinDays && fromAllowed;
}
