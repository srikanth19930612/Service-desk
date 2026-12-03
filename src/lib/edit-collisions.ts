// Phase 273: an edit page sends every field it shows, so a page opened before someone else's change
// would put the old values back. The page notes the record's newest history entry when it is drawn;
// a save that would change a field someone changed after that is refused, naming who changed it,
// when and to what, until the person chooses to save anyway. Phase 274: requests, problems, changes
// and releases alike (their edits all write field changes to the history the same way); Phase 275:
// assets, CMDB items, contracts and projects too; Phase 276: project milestones, purchase orders
// (which now record their field changes) and the requester's edit form in the portal.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { historyDateText, isDayField } from "@/lib/history-values";
import { canSealSecrets, openSecret, SEALED_PREFIX, sealSecret } from "@/lib/secret-box";
import { formatDateTime, zoneOf } from "@/lib/time";

type Tx = Prisma.TransactionClient | typeof db;

/** The records whose edit pages are checked, as their history names them. */
export type EditedRecord = "Request" | "Problem" | "Change" | "Release" | "Asset" | "Ci" | "Contract" | "Project" | "ProjectMilestone" | "PurchaseOrder";

/** What a save may be told about the page it came from (see `seenOptions`). */
export type SeenOptions = {
  /** The newest history entry the edit page had seen; a save replacing changes made after it is refused. */
  unseenSince?: Date;
  /** The zone the refusal's times are written in. */
  zone?: string;
};

/** The hidden field carrying the page's mark. */
export const SEEN_FIELD = "seenHistory";

/**
 * One field's latest change the page has not seen. `by` names the person as the console does; Phase
 * 336: `actorId`, `actorName` and `system` let the portal name them as its History does (`PortalVoice`).
 */
export type UnseenChange = { field: string; label: string; by: string; at: Date; to: string | null; actorId?: string | null; actorName?: string | null; system?: boolean };

/**
 * Phase 336: how the portal's refusal speaks to the requester, as the portal's History does: their own
 * change is "you", a change by the system (or by someone no longer known) "the service desk", and a
 * status the requester-facing name ("Waiting" for a paused one). Technicians keep their names, as there.
 */
export type PortalVoice = { viewerId: string; statusName: (name: string) => string };

type Change = { field?: unknown; label?: unknown; to?: unknown };

/** The time of the record's newest history entry: what a page drawn now has seen (epoch when none). */
export async function seenMark(entity: EditedRecord, id: string, tx: Tx = db): Promise<Date> {
  const newest = await tx.auditLog.findFirst({ where: { entityType: entity, entityId: id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  return newest?.createdAt ?? new Date(0);
}

/** What a sealed mark holds (`seen`: the time, in milliseconds). */
const SEALED_MARK = "seen";

/**
 * Phase 331: the portal's mark. The plain mark is the time of the request's newest history entry,
 * so a requester could read in the page source when the request last changed, even by a step they
 * do not see (a note, an assignment). Sealed with the server's key it tells them nothing. Without a
 * key, the page carries the time it was drawn instead: nothing they do not know, though a change
 * still being saved while the page is drawn is then taken as seen.
 */
export function portalSeenMark(seen: Date, now = new Date(), raw = process.env.SETTINGS_SECRET_KEY): string {
  return canSealSecrets(raw) ? sealSecret(JSON.stringify({ [SEALED_MARK]: seen.getTime() }), raw) : now.toISOString();
}

/** Reads a posted mark back, plain or sealed; null when it is missing, not a time, or sealed with another key. */
export function readSeenMark(value: unknown, raw = process.env.SETTINGS_SECRET_KEY): Date | null {
  if (typeof value !== "string" || !value) return null;
  if (value.startsWith(SEALED_PREFIX)) {
    try {
      const ms = (JSON.parse(openSecret(value, raw)) as Record<string, unknown>)[SEALED_MARK];
      return typeof ms === "number" && Number.isFinite(ms) ? new Date(ms) : null;
    } catch {
      return null;
    }
  }
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** Whether the person ticked "Save anyway" on the refusal (OverwriteBox). */
export function savingAnyway(formData: FormData): boolean {
  return formData.get("overwrite") === "on";
}

/** The mark an edit form posted, unless the person ticked "Save anyway" (then nothing is checked). */
export function postedSeenMark(formData: FormData): Date | null {
  return savingAnyway(formData) ? null : readSeenMark(formData.get(SEEN_FIELD));
}

/** The save's options for the check: the posted mark and the person's zone; none to save anyway. */
export function seenOptions(formData: FormData, person: { timeZone?: string | null }): SeenOptions {
  const seen = postedSeenMark(formData);
  return seen ? { unseenSince: seen, zone: zoneOf(person) } : {};
}

/**
 * The fields changed in the record's history after `after`, each with its latest change. Entries
 * that changed no field (a comment alone, a note, a file) do not count.
 */
export async function unseenChanges(tx: Tx, entity: EditedRecord, id: string, after: Date): Promise<UnseenChange[]> {
  const entries = await tx.auditLog.findMany({
    where: { entityType: entity, entityId: id, createdAt: { gt: after } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { createdAt: true, actorType: true, actorId: true, changes: true, actor: { select: { name: true } } },
  });
  const latest = new Map<string, UnseenChange>();
  for (const e of entries) {
    const list = (e.changes as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(list)) continue;
    const by = e.actor?.name ?? (e.actorType === "system" ? "The system" : "Someone");
    const who = { actorId: e.actorId, actorName: e.actor?.name ?? null, system: e.actorType === "system" };
    for (const c of list as Change[]) {
      if (typeof c?.field !== "string") continue;
      latest.set(c.field, { field: c.field, label: typeof c.label === "string" ? c.label : c.field, by, at: e.createdAt, to: c.to == null ? null : String(c.to), ...who });
    }
  }
  return [...latest.values()];
}

/** The unseen changes this save would replace: those to the fields it changes. Pure. */
export function collisions(saving: { field: string }[], unseen: UnseenChange[]): UnseenChange[] {
  const fields = new Set(saving.map((c) => c.field));
  return unseen.filter((u) => fields.has(u.field));
}

/**
 * "Technician: changed to Rahul by Meera, 19 Nov 2026, 10:42 pm." — one line per field. Phase 332:
 * a date changed to reads as the History shows it ("Required by: changed to 14 Jan 2027 by …"), not
 * as the stored text; `entity` says which of the record's fields hold a day. Phase 336: with `voice`
 * (the portal), people and statuses are named as the portal's History names them.
 */
export function collisionLines(list: UnseenChange[], timeZone?: string, entity?: EditedRecord, voice?: PortalVoice): string[] {
  const value = (u: UnseenChange) =>
    voice && u.field === "statusId" ? voice.statusName(u.to!) : (historyDateText(u.to, isDayField(entity, u.field), timeZone) ?? short(u.to!));
  const by = (u: UnseenChange) => (voice ? portalBy(u, voice) : u.by);
  return list.map((u) => `${u.label}: changed ${u.to ? `to ${value(u)}` : "to none"} by ${by(u)}, ${formatDateTime(u.at, timeZone)}.`);
}

/** Who made a change, as the portal's History says it (see `requesterHistory`), in the middle of a sentence. */
function portalBy(u: UnseenChange, voice: PortalVoice): string {
  if (u.system) return "the service desk";
  if (u.actorId && u.actorId === voice.viewerId) return "you";
  return u.actorName ?? "the service desk";
}

/** The refusal's message, naming the kind of record ("problem", "purchase order"). */
export function collisionMessage(noun: string): string {
  return `This ${noun} was changed after you opened this page. Saving would replace those changes with the values here.`;
}

/**
 * The lines naming the changes made after `after` that this save (`saving`: the field changes it
 * would make from what the page sent) would replace; null when there are none.
 */
export async function collidingLines(
  tx: Tx,
  entity: EditedRecord,
  id: string,
  after: Date,
  saving: { field: string }[],
  timeZone?: string,
  voice?: PortalVoice,
): Promise<string[] | null> {
  if (!saving.length) return null;
  const clash = collisions(saving, await unseenChanges(tx, entity, id, after));
  return clash.length ? collisionLines(clash, timeZone, entity, voice) : null;
}

/**
 * Phase 334: the mark an edit form posted, read even when "Save anyway" is ticked. Saving anyway
 * replaces what others changed with what the page shows; it does not give the person rights they
 * lack, so their page's old assignment is still told apart from a choice of theirs (`skipStale`).
 */
export function pageMark(formData: FormData): Date | null {
  return readSeenMark(formData.get(SEEN_FIELD));
}

/**
 * Phase 334: the fields among `keys` that the page sent unchanged from what it showed, though someone
 * changed them after it was drawn: those posted differ from the record now, and the record's history
 * changed them after `mark`. A person who may not assign gets the assignment fields on their edit page
 * as they were; such a stale value is their page, not a choice, so these are taken out of `patch`
 * (left as they are now) and their names returned. A posted value differing for any other reason stays
 * in `patch` for the caller's refusal. No mark (a page from before marks, or a form without one): none.
 */
export async function skipStale(
  entity: EditedRecord,
  id: string,
  mark: Date | null,
  patch: Record<string, unknown>,
  current: Record<string, unknown>,
  keys: readonly string[],
  tx: Tx = db,
): Promise<string[]> {
  if (!mark) return [];
  const differing = keys.filter((k) => k in patch && (patch[k] ?? null) !== (current[k] ?? null));
  if (!differing.length) return [];
  const since = new Set((await unseenChanges(tx, entity, id, mark)).map((u) => u.field));
  const stale = differing.filter((k) => since.has(k));
  for (const k of stale) delete patch[k];
  return stale;
}

const short = (text: string) => (text.length > 80 ? `${text.slice(0, 79)}…` : text);
