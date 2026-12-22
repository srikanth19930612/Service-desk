// Phase 402: the request list and an open request redraw themselves within about ten seconds of a
// change, such as a request raised by email or a reply that joined one. The page asks every ten
// seconds for a short mark of what it shows and redraws only when the mark is no longer the one it
// was drawn with. The marks are cheap: one count and one newest time over what the person may see.
import { db } from "@/lib/db";
import { seenMark } from "@/lib/edit-collisions";
import { requestWhereFor, type ScopedUser } from "./scope";

/**
 * What the request list stands on: how many requests the person may see and when the newest of
 * them last changed. A new request, a reply, a status change or one leaving their view changes it.
 */
export async function listMark(user: ScopedUser): Promise<string> {
  const where = requestWhereFor(user, "view");
  if (!where) return "";
  const a = await db.request.aggregate({ where, _count: { _all: true }, _max: { updatedAt: true } });
  return `${a._count._all}|${a._max.updatedAt?.toISOString() ?? ""}`;
}

/**
 * What an open request stands on: when the request last changed and its newest history entry
 * (which also notes what does not change the request itself, such as a task or a worklog).
 * Null when the person may not see it.
 */
export async function requestMark(user: ScopedUser, id: string): Promise<string | null> {
  const where = requestWhereFor(user, "view");
  if (!where) return null;
  const r = await db.request.findFirst({ where: { AND: [where, { id }] }, select: { updatedAt: true } });
  if (!r) return null;
  const seen = await seenMark("Request", id);
  return `${r.updatedAt.toISOString()}|${seen?.toISOString() ?? ""}`;
}
