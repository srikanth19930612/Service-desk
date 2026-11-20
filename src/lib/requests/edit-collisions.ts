// Phase 273: the request's Edit page sends every field it shows, so a page opened before someone
// else's change would put the old values back. The page notes the request's newest history entry
// when it is drawn; a save that would change a field someone changed after that is refused, naming
// who changed it, when and to what, until the person chooses to save anyway.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";

type Tx = Prisma.TransactionClient | typeof db;

/** The hidden field carrying the page's mark. */
export const SEEN_FIELD = "seenHistory";

/** One field's latest change the page has not seen. */
export type UnseenChange = { field: string; label: string; by: string; at: Date; to: string | null };

type Change = { field?: unknown; label?: unknown; to?: unknown };

/** The time of the request's newest history entry: what a page drawn now has seen (epoch when none). */
export async function seenMark(requestId: string, tx: Tx = db): Promise<Date> {
  const newest = await tx.auditLog.findFirst({ where: { entityType: "Request", entityId: requestId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return newest?.createdAt ?? new Date(0);
}

/** Reads a posted mark back; null when it is missing or not a time. */
export function readSeenMark(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * The fields changed in the request's history after `after`, each with its latest change. Entries
 * that changed no field (a comment alone, a note) do not count.
 */
export async function unseenChanges(tx: Tx, requestId: string, after: Date): Promise<UnseenChange[]> {
  const entries = await tx.auditLog.findMany({
    where: { entityType: "Request", entityId: requestId, createdAt: { gt: after } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { createdAt: true, actorType: true, changes: true, actor: { select: { name: true } } },
  });
  const latest = new Map<string, UnseenChange>();
  for (const e of entries) {
    const list = (e.changes as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(list)) continue;
    const by = e.actor?.name ?? (e.actorType === "system" ? "The system" : "Someone");
    for (const c of list as Change[]) {
      if (typeof c?.field !== "string") continue;
      latest.set(c.field, { field: c.field, label: typeof c.label === "string" ? c.label : c.field, by, at: e.createdAt, to: c.to == null ? null : String(c.to) });
    }
  }
  return [...latest.values()];
}

/** The unseen changes this save would replace: those to the fields it changes. Pure. */
export function collisions(saving: { field: string }[], unseen: UnseenChange[]): UnseenChange[] {
  const fields = new Set(saving.map((c) => c.field));
  return unseen.filter((u) => fields.has(u.field));
}

/** "Technician: changed to Rahul by Meera, 19 Nov 2026, 10:42 pm." — one line per field. */
export function collisionLines(list: UnseenChange[], timeZone?: string): string[] {
  return list.map((u) => `${u.label}: changed ${u.to ? `to ${short(u.to)}` : "to none"} by ${u.by}, ${formatDateTime(u.at, timeZone)}.`);
}

const short = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);
